// SPDX-License-Identifier: MPL-2.0
//
// The two language model back ends. Both implement the same small LLMProvider interface,
// so the rest of Tend does not know or care which one is in use.

import type { LLMCompleteOptions, LLMProvider } from '../types';

export class LLMError extends Error {}

interface HttpOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

async function postJson(
  url: string,
  headers: Record<string, string>,
  body: unknown,
  { timeoutMs = 120_000, fetchImpl = fetch }: HttpOptions,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    const reason = controller.signal.aborted
      ? `no answer within ${timeoutMs} ms`
      : (err as Error).message;
    throw new LLMError(`Could not reach the language model at ${url}: ${reason}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await response.text();
  if (!response.ok) {
    throw new LLMError(
      `The language model returned HTTP ${response.status}: ${text.slice(0, 300)}`,
    );
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new LLMError('The language model returned a response that is not JSON.');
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
    };
    // JSON mode is widely supported (Ollama, vLLM, llama.cpp). The schema itself is in the
    // system prompt, because not every server supports `json_schema` response formats.
    if (opts.jsonSchema) body.response_format = { type: 'json_object' };
    const data = (await postJson(url, headers, body, this.config)) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const content = data.choices?.[0]?.message?.content;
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
    const data = (await postJson(
      `${base}/v1/messages`,
      { 'x-api-key': this.config.apiKey, 'anthropic-version': '2023-06-01' },
      {
        model: this.config.model,
        max_tokens: opts.maxTokens ?? 2000,
        system: systemWithSchema(opts),
        messages: opts.messages,
      },
      this.config,
    )) as { content?: { type: string; text?: string }[] };
    const text = (data.content ?? [])
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join('');
    if (text.trim() === '') throw new LLMError('The language model returned an empty answer.');
    return text;
  }
}

/** Build the provider chosen by the TEND_LLM_* environment variables. */
export function createProviderFromEnv(env: NodeJS.ProcessEnv = process.env): LLMProvider {
  const kind = env.TEND_LLM_PROVIDER || 'openai-compatible';
  const model = env.TEND_LLM_MODEL;
  const timeoutMs = Number(env.TEND_LLM_TIMEOUT_MS) || 180_000;
  if (!model) throw new LLMError('TEND_LLM_MODEL is not set.');
  if (kind === 'anthropic') {
    if (!env.TEND_LLM_API_KEY) throw new LLMError('TEND_LLM_API_KEY is needed for Anthropic.');
    return new AnthropicProvider({
      apiKey: env.TEND_LLM_API_KEY,
      model,
      baseUrl: env.TEND_LLM_BASE_URL || undefined,
      timeoutMs,
    });
  }
  if (kind === 'openai-compatible') {
    return new OpenAICompatibleProvider({
      baseUrl: env.TEND_LLM_BASE_URL || 'http://localhost:11434/v1',
      model,
      apiKey: env.TEND_LLM_API_KEY || undefined,
      timeoutMs,
    });
  }
  throw new LLMError(
    `Unknown TEND_LLM_PROVIDER "${kind}". Use "openai-compatible" or "anthropic".`,
  );
}
