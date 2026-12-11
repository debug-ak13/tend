// SPDX-License-Identifier: MPL-2.0
//
// The two language model back ends. Both implement the same small LLMProvider interface,
// so the rest of Tend does not know or care which one is in use.

import type { LLMCompleteOptions, LLMProvider } from '../types';

/** What kind of failure an LLMError is. Only some kinds are worth trying again. */
export type LLMErrorKind = 'config' | 'network' | 'timeout' | 'http' | 'answer';

export class LLMError extends Error {
  constructor(
    message: string,
    readonly details: {
      kind?: LLMErrorKind;
      status?: number;
      /** True when the same request may well work if sent again a little later. */
      retryable?: boolean;
      /** How long the server asked us to wait, from its Retry-After header. */
      retryAfterMs?: number;
    } = {},
  ) {
    super(message);
  }

  get kind(): LLMErrorKind {
    return this.details.kind ?? 'answer';
  }

  get retryable(): boolean {
    return this.details.retryable ?? false;
  }
}

/**
 * HTTP statuses that say "try again later" rather than "this request is wrong":
 * request timeout, conflict, too early, rate limit, server errors, and Anthropic's 529
 * (overloaded). 501 (not implemented) and 505 are permanent and are left out.
 */
const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504, 529]);

/** Longest wait Tend accepts from a Retry-After header; a longer wait fails instead. */
export const MAX_RETRY_WAIT_MS = 60_000;

/** Read a Retry-After header (seconds or an HTTP date) as milliseconds. Exported for tests. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  if (/^\d+(\.\d+)?$/.test(value.trim())) return Math.round(Number(value) * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

export interface HttpOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  /** Extra attempts after the first one, for failures that are worth retrying. Default 2. */
  maxRetries?: number;
  /** First back-off delay; it doubles after each failed attempt. Default 1000 ms. */
  retryBaseMs?: number;
  /** Replaced in tests so they do not wait. */
  sleep?: (ms: number) => Promise<void>;
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * POST a JSON body and hand the response to `read`. The timeout covers the whole exchange,
 * including reading a streamed body, and every failure becomes an LLMError.
 */
async function postOnce<T>(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  { timeoutMs = 120_000, fetchImpl = fetch }: HttpOptions,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const unreachable = (err: unknown) =>
    controller.signal.aborted
      ? new LLMError(
          `Could not reach the language model at ${url}: no answer within ${timeoutMs} ms`,
          // A whole timeout has already passed; trying again would double the wait.
          { kind: 'timeout', retryable: false },
        )
      : new LLMError(`Could not reach the language model at ${url}: ${(err as Error).message}`, {
          kind: 'network',
          retryable: true,
        });
  try {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      throw unreachable(err);
    }
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new LLMError(
        `The language model returned HTTP ${response.status}: ${text.slice(0, 300)}`,
        {
          kind: 'http',
          status: response.status,
          retryable: RETRYABLE_STATUS.has(response.status),
          retryAfterMs: parseRetryAfter(response.headers.get('retry-after')),
        },
      );
    }
    try {
      return await read(response);
    } catch (err) {
      if (err instanceof LLMError) throw err;
      throw unreachable(err);
    }
  } finally {
    clearTimeout(timer);
  }
}

/** Run `attempt`, trying again with exponential back-off while the failure is retryable. */
export async function withRetries<T>(
  attempt: () => Promise<T>,
  { maxRetries = 2, retryBaseMs = 1000, sleep = realSleep }: HttpOptions = {},
): Promise<T> {
  for (let tries = 0; ; tries++) {
    try {
      return await attempt();
    } catch (err) {
      if (!(err instanceof LLMError) || !err.retryable || tries >= maxRetries) throw err;
      const asked = err.details.retryAfterMs;
      if (asked !== undefined && asked > MAX_RETRY_WAIT_MS) {
        throw new LLMError(
          `${err.message} (the server asked to wait ${Math.round(asked / 1000)} s, longer than Tend waits)`,
          { ...err.details, retryable: false },
        );
      }
      await sleep(asked ?? Math.min(retryBaseMs * 2 ** tries, MAX_RETRY_WAIT_MS));
    }
  }
}

async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new LLMError('The language model returned a response that is not JSON.');
  }
}

const cutOff = () =>
  new LLMError(
    'The language model stopped at its token limit, so the answer is incomplete. ' +
      'A larger model context or a shorter report may help.',
  );

/**
 * Collect the text of an OpenAI-style server-sent event stream. Streaming matters for slow
 * local models: Node's fetch gives up if no response headers arrive within 300 seconds,
 * and a model running on a CPU can take longer than that to finish an answer.
 */
async function readChatStream(response: Response): Promise<string> {
  if (!response.body) throw new LLMError('The language model returned an empty stream.');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let finish: string | null | undefined;
  for (;;) {
    const { done, value } = await reader.read();
    buffer += decoder.decode(value, { stream: !done });
    const lines = buffer.split('\n');
    buffer = done ? '' : (lines.pop() ?? '');
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') {
        if (finish === 'length') throw cutOff();
        return content;
      }
      let event: {
        choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
        error?: unknown;
      };
      try {
        event = JSON.parse(data);
      } catch {
        throw new LLMError('The language model sent a stream event that is not JSON.');
      }
      if (event.error) {
        throw new LLMError(`The language model reported an error: ${JSON.stringify(event.error)}`);
      }
      content += event.choices?.[0]?.delta?.content ?? '';
      finish = event.choices?.[0]?.finish_reason ?? finish;
    }
    if (done) {
      if (finish === 'length') throw cutOff();
      return content;
    }
  }
}

/** Tell the model the exact shape we want. Used by both providers. */
function systemWithSchema(opts: LLMCompleteOptions): string {
  if (!opts.jsonSchema) return opts.system;
  return `${opts.system}

Reply with a single JSON object and nothing else. It must match this JSON Schema:
${JSON.stringify(opts.jsonSchema)}`;
}

/**
 * Any server that speaks the OpenAI chat completions API: Ollama, llama.cpp server, vLLM,
 * LM Studio, and hosted services.
 */
export class OpenAICompatibleProvider implements LLMProvider {
  constructor(
    private readonly config: {
      baseUrl: string;
      model: string;
      apiKey?: string;
    } & HttpOptions,
  ) {}

  async complete(opts: LLMCompleteOptions): Promise<string> {
    const url = `${this.config.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    const headers: Record<string, string> = {};
    if (this.config.apiKey) headers.authorization = `Bearer ${this.config.apiKey}`;
    const body: Record<string, unknown> = {
      model: this.config.model,
      messages: [{ role: 'system', content: systemWithSchema(opts) }, ...opts.messages],
      max_tokens: opts.maxTokens ?? 2000,
      temperature: 0.2,
      stream: true,
    };
    // JSON mode is widely supported (Ollama, vLLM, llama.cpp). The schema itself is in the
    // system prompt, because not every server supports `json_schema` response formats.
    if (opts.jsonSchema) body.response_format = { type: 'json_object' };
    // Ask for a stream; servers that ignore `stream` answer with plain JSON, which is fine too.
    const content = await withRetries(
      () =>
        postOnce(url, headers, body, this.config, async (response) => {
          if ((response.headers.get('content-type') ?? '').includes('text/event-stream')) {
            return readChatStream(response);
          }
          const data = (await readJson(response)) as {
            choices?: { message?: { content?: string | null }; finish_reason?: string | null }[];
          };
          if (data.choices?.[0]?.finish_reason === 'length') throw cutOff();
          return data.choices?.[0]?.message?.content;
        }),
      this.config,
    );
    if (typeof content !== 'string' || content.trim() === '') {
      throw new LLMError('The language model returned an empty answer.');
    }
    return content;
  }
}

/** Anthropic's Messages API. */
export class AnthropicProvider implements LLMProvider {
  constructor(
    private readonly config: {
      apiKey: string;
      model: string;
      baseUrl?: string;
    } & HttpOptions,
  ) {}

  async complete(opts: LLMCompleteOptions): Promise<string> {
    const base = (this.config.baseUrl || 'https://api.anthropic.com').replace(/\/+$/, '');
    const data = (await withRetries(
      () =>
        postOnce(
          `${base}/v1/messages`,
          { 'x-api-key': this.config.apiKey, 'anthropic-version': '2023-06-01' },
          {
            model: this.config.model,
            max_tokens: opts.maxTokens ?? 2000,
            system: systemWithSchema(opts),
            messages: opts.messages,
          },
          this.config,
          readJson,
        ),
      this.config,
    )) as { content?: { type: string; text?: string }[]; stop_reason?: string };
    if (data.stop_reason === 'max_tokens') throw cutOff();
    const text = (data.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    if (text.trim() === '') throw new LLMError('The language model returned an empty answer.');
    return text;
  }
}

/**
 * Try the main provider; if it fails, try the fallback once. Both providers do their own
 * retries first. Each failure message is kept, so the maintainer sees why both failed.
 */
export class FallbackProvider implements LLMProvider {
  constructor(
    readonly primary: LLMProvider,
    readonly fallback: LLMProvider,
    private readonly onFallback: (error: Error) => void = () => {},
  ) {}

  async complete(opts: LLMCompleteOptions): Promise<string> {
    try {
      return await this.primary.complete(opts);
    } catch (first) {
      this.onFallback(first as Error);
      try {
        return await this.fallback.complete(opts);
      } catch (second) {
        throw new LLMError(
          `Main model failed: ${(first as Error).message} Fallback model failed too: ${
            (second as Error).message
          }`,
          (second instanceof LLMError ? second.details : {}) as LLMError['details'],
        );
      }
    }
  }
}

/** Build one provider from variables that start with `prefix` (TEND_LLM_ or TEND_LLM_FALLBACK_). */
function providerFromVariables(
  env: NodeJS.ProcessEnv,
  prefix: string,
  shared: HttpOptions,
): LLMProvider {
  const kind = env[`${prefix}PROVIDER`] || 'openai-compatible';
  const model = env[`${prefix}MODEL`];
  const apiKey = env[`${prefix}API_KEY`] || undefined;
  const baseUrl = env[`${prefix}BASE_URL`] || undefined;
  if (!model) throw new LLMError(`${prefix}MODEL is not set.`, { kind: 'config' });
  if (kind === 'anthropic') {
    if (!apiKey) {
      throw new LLMError(`${prefix}API_KEY is needed for Anthropic.`, { kind: 'config' });
    }
    return new AnthropicProvider({ apiKey, model, baseUrl, ...shared });
  }
  if (kind === 'openai-compatible') {
    return new OpenAICompatibleProvider({
      baseUrl: baseUrl || 'http://localhost:11434/v1',
      model,
      apiKey,
      ...shared,
    });
  }
  throw new LLMError(
    `Unknown ${prefix}PROVIDER "${kind}". Use "openai-compatible" or "anthropic".`,
    { kind: 'config' },
  );
}

/** Build the provider chosen by the TEND_LLM_* environment variables. */
export function createProviderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
  log: (line: string) => void = () => {},
): LLMProvider {
  const retries = env.TEND_LLM_MAX_RETRIES?.trim() ? Number(env.TEND_LLM_MAX_RETRIES) : NaN;
  const shared: HttpOptions = {
    timeoutMs: Number(env.TEND_LLM_TIMEOUT_MS) || 600_000,
    // Unset, empty or out of range (0–10) means the default of 2.
    maxRetries: Number.isInteger(retries) && retries >= 0 && retries <= 10 ? retries : 2,
  };
  const primary = providerFromVariables(env, 'TEND_LLM_', shared);
  if (!env.TEND_LLM_FALLBACK_MODEL) return primary;
  const fallback = providerFromVariables(env, 'TEND_LLM_FALLBACK_', shared);
  return new FallbackProvider(primary, fallback, (err) =>
    log(`main model failed, trying the fallback: ${err.message}`),
  );
}
