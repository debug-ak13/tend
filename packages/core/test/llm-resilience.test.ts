// SPDX-License-Identifier: MPL-2.0
//
// Retries, back-off, cut-off answers and the fallback provider. No network: every test
// passes its own fetch and a sleep that only records how long it would have waited.

import { describe, expect, it } from 'vitest';
import {
  AnthropicProvider,
  createProviderFromEnv,
  FallbackProvider,
  LLMError,
  MAX_RETRY_WAIT_MS,
  OpenAICompatibleProvider,
  parseRetryAfter,
  withRetries,
} from '../src/llm/providers';
import type { LLMProvider } from '../src/types';

type Step = { status: number; body?: unknown; headers?: Record<string, string> } | 'network';

/** A fetch that answers with each step in turn, then repeats the last one. */
function scriptedFetch(steps: Step[]) {
  let calls = 0;
  const impl = (async () => {
    const step = steps[Math.min(calls++, steps.length - 1)]!;
    if (step === 'network') throw new TypeError('fetch failed');
    return new Response(JSON.stringify(step.body ?? {}), {
      status: step.status,
      headers: step.headers,
    });
  }) as unknown as typeof fetch;
  return { impl, count: () => calls };
}

function recordingSleep() {
  const waits: number[] = [];
  return { waits, sleep: async (ms: number) => void waits.push(ms) };
}

const ok = { status: 200, body: { choices: [{ message: { content: 'hello' } }] } };
const ask = { system: 's', messages: [{ role: 'user' as const, content: 'x' }] };

function openai(steps: Step[], extra: { maxRetries?: number } = {}) {
  const fetch = scriptedFetch(steps);
  const timing = recordingSleep();
  const provider = new OpenAICompatibleProvider({
    baseUrl: 'http://llm.test/v1',
    model: 'm',
    fetchImpl: fetch.impl,
    sleep: timing.sleep,
    ...extra,
  });
  return { provider, fetch, timing };
}

describe('retries', () => {
  it('retries 429, 5xx and 529 with doubling back-off, then succeeds', async () => {
    const { provider, fetch, timing } = openai([{ status: 503 }, { status: 529 }, ok]);
    expect(await provider.complete(ask)).toBe('hello');
    expect(fetch.count()).toBe(3);
    expect(timing.waits).toEqual([1000, 2000]);
  });

  it('retries a dropped connection', async () => {
    const { provider, fetch } = openai(['network', ok]);
    expect(await provider.complete(ask)).toBe('hello');
    expect(fetch.count()).toBe(2);
  });

  it('waits as long as Retry-After says', async () => {
    const { provider, timing } = openai([{ status: 429, headers: { 'retry-after': '7' } }, ok]);
    await provider.complete(ask);
    expect(timing.waits).toEqual([7000]);
  });

  it('gives up when Retry-After is longer than Tend waits, without sleeping', async () => {
    const { provider, fetch, timing } = openai([
      { status: 429, headers: { 'retry-after': String(MAX_RETRY_WAIT_MS / 1000 + 1) } },
    ]);
    await expect(provider.complete(ask)).rejects.toThrow(/longer than Tend waits/);
    expect(fetch.count()).toBe(1);
    expect(timing.waits).toEqual([]);
  });

  it('stops after maxRetries and reports the last error', async () => {
    const { provider, fetch } = openai([{ status: 502, body: { error: 'bad gateway' } }], {
      maxRetries: 1,
    });
    const err = await provider.complete(ask).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LLMError);
    expect((err as LLMError).details.status).toBe(502);
    expect(fetch.count()).toBe(2);
  });

  it('does not retry requests that are wrong (400, 401, 404)', async () => {
    for (const status of [400, 401, 404]) {
      const { provider, fetch } = openai([{ status }]);
      await expect(provider.complete(ask)).rejects.toThrow(`HTTP ${status}`);
      expect(fetch.count()).toBe(1);
    }
  });

  it('does not retry a timeout, which has already used the whole time budget', async () => {
    let calls = 0;
    const hang = ((_url: string, init: RequestInit) => {
      calls++;
      return new Promise((_resolve, reject) =>
        init.signal!.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    }) as unknown as typeof fetch;
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://llm.test/v1',
      model: 'm',
      fetchImpl: hang,
      timeoutMs: 20,
      sleep: async () => {},
    });
    const err = (await provider.complete(ask).catch((e: unknown) => e)) as LLMError;
    expect(err.message).toMatch(/no answer within 20 ms/);
    expect(err.kind).toBe('timeout');
    expect(calls).toBe(1);
  });

  it('only retries LLMErrors marked retryable', async () => {
    let calls = 0;
    await expect(
      withRetries(
        async () => {
          calls++;
          throw new Error('a bug, not a network problem');
        },
        { sleep: async () => {} },
      ),
    ).rejects.toThrow(/a bug/);
    expect(calls).toBe(1);
  });

  it('reads Retry-After in seconds and as a date', () => {
    expect(parseRetryAfter('3')).toBe(3000);
    expect(parseRetryAfter('0.5')).toBe(500);
    const now = Date.parse('2026-12-11T10:00:00Z');
    expect(parseRetryAfter('Fri, 11 Dec 2026 10:00:30 GMT', now)).toBe(30_000);
    expect(parseRetryAfter('soon')).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});

describe('answers cut off at the token limit', () => {
  it('OpenAI-compatible, plain JSON', async () => {
    const { provider } = openai([
      {
        status: 200,
        body: { choices: [{ message: { content: '{"a":' }, finish_reason: 'length' }] },
      },
    ]);
    await expect(provider.complete(ask)).rejects.toThrow(/token limit/);
  });

  it('OpenAI-compatible, streamed', async () => {
    const events = [
      { choices: [{ delta: { content: '{"a":' }, finish_reason: null }] },
      { choices: [{ delta: {}, finish_reason: 'length' }] },
    ];
    const sse = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
    const impl = (async () =>
      new Response(sse, {
        headers: { 'content-type': 'text/event-stream' },
      })) as unknown as typeof fetch;
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x',
      model: 'm',
      fetchImpl: impl,
    });
    await expect(provider.complete(ask)).rejects.toThrow(/token limit/);
  });

  it('Anthropic', async () => {
    const impl = (async () =>
      new Response(
        JSON.stringify({ content: [{ type: 'text', text: '{"a":' }], stop_reason: 'max_tokens' }),
      )) as unknown as typeof fetch;
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'm', fetchImpl: impl });
    await expect(provider.complete(ask)).rejects.toThrow(/token limit/);
  });
});

describe('FallbackProvider', () => {
  const failing = (message: string): LLMProvider => ({
    complete: async () => {
      throw new LLMError(message, { kind: 'http', status: 503, retryable: true });
    },
  });
  const answering = (text: string): LLMProvider => ({ complete: async () => text });

  it('uses the main provider when it works', async () => {
    const used: Error[] = [];
    const provider = new FallbackProvider(answering('main'), answering('backup'), (e) =>
      used.push(e),
    );
    expect(await provider.complete(ask)).toBe('main');
    expect(used).toEqual([]);
  });

  it('falls back, and says so, when the main provider fails', async () => {
    const used: Error[] = [];
    const provider = new FallbackProvider(failing('main down'), answering('backup'), (e) =>
      used.push(e),
    );
    expect(await provider.complete(ask)).toBe('backup');
    expect(used.map((e) => e.message)).toEqual(['main down']);
  });

  it('reports both failures when both fail', async () => {
    const provider = new FallbackProvider(failing('main down'), failing('backup down'));
    await expect(provider.complete(ask)).rejects.toThrow(/main down.*backup down/);
  });
});

describe('createProviderFromEnv, resilience settings', () => {
  it('builds a fallback provider only when TEND_LLM_FALLBACK_MODEL is set', () => {
    expect(createProviderFromEnv({ TEND_LLM_MODEL: 'm' })).toBeInstanceOf(OpenAICompatibleProvider);
    const both = createProviderFromEnv({
      TEND_LLM_MODEL: 'small',
      TEND_LLM_FALLBACK_PROVIDER: 'anthropic',
      TEND_LLM_FALLBACK_MODEL: 'big',
      TEND_LLM_FALLBACK_API_KEY: 'k',
    }) as FallbackProvider;
    expect(both).toBeInstanceOf(FallbackProvider);
    expect(both.primary).toBeInstanceOf(OpenAICompatibleProvider);
    expect(both.fallback).toBeInstanceOf(AnthropicProvider);
  });

  it('does not hide a wrong fallback setting', () => {
    expect(() =>
      createProviderFromEnv({
        TEND_LLM_MODEL: 'm',
        TEND_LLM_FALLBACK_PROVIDER: 'anthropic',
        TEND_LLM_FALLBACK_MODEL: 'big',
      }),
    ).toThrow(/TEND_LLM_FALLBACK_API_KEY/);
  });

  it('reads TEND_LLM_MAX_RETRIES, and treats an empty value as unset', async () => {
    for (const [value, expected] of [
      ['0', 1],
      ['', 3],
      ['abc', 3],
      ['99', 3],
    ] as const) {
      const fetch = scriptedFetch([{ status: 503 }]);
      const provider = createProviderFromEnv({
        TEND_LLM_MODEL: 'm',
        TEND_LLM_MAX_RETRIES: value,
      }) as OpenAICompatibleProvider;
      // Swap in the fake fetch and a no-wait sleep on the built provider.
      Object.assign((provider as unknown as { config: object }).config, {
        fetchImpl: fetch.impl,
        sleep: async () => {},
      });
      await expect(provider.complete(ask)).rejects.toThrow(/HTTP 503/);
      expect(fetch.count(), `TEND_LLM_MAX_RETRIES=${JSON.stringify(value)}`).toBe(expected);
    }
  });
});
