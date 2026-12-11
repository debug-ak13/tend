// SPDX-License-Identifier: MPL-2.0
//
// Contract tests: the requests Tend sends and the responses it reads, checked against the
// published shapes of the two APIs:
// - Anthropic Messages API (POST /v1/messages, anthropic-version 2023-06-01);
// - OpenAI chat completions (POST /chat/completions), as served by Ollama, vLLM and others.
//
// The responses below are written in each API's documented format. They are fixtures, not
// recordings: passing these tests says Tend speaks the documented format, not that a real
// server was called. The real call is scripts/validate-llm.ts (see docs/completion).

import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AnthropicProvider, OpenAICompatibleProvider } from '../src/llm/providers';

interface Captured {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function serve(responses: Response[]) {
  const captured: Captured[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    captured.push({
      url,
      method: init.method ?? 'GET',
      headers: init.headers as Record<string, string>,
      body: JSON.parse(init.body as string),
    });
    return responses.shift()!;
  }) as unknown as typeof fetch;
  return { impl, captured };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const message = z.object({ role: z.enum(['user', 'assistant']), content: z.string() }).strict();

// The request fields Tend is allowed to send. `.strict()` fails on anything else, so an
// accidental extra or renamed field breaks this test instead of a real API call.
const anthropicRequest = z
  .object({
    model: z.string().min(1),
    max_tokens: z.number().int().positive(),
    system: z.string(),
    messages: z.array(message).min(1),
  })
  .strict();

const openaiRequest = z
  .object({
    model: z.string().min(1),
    messages: z
      .array(
        z.object({ role: z.enum(['system', 'user', 'assistant']), content: z.string() }).strict(),
      )
      .min(2),
    max_tokens: z.number().int().positive(),
    temperature: z.number().min(0).max(2),
    stream: z.boolean(),
    response_format: z
      .object({ type: z.literal('json_object') })
      .strict()
      .optional(),
  })
  .strict();

const ask = {
  system: 'Classify the report.',
  messages: [{ role: 'user' as const, content: '<report>Η σελίδα δεν φορτώνει</report>' }],
  jsonSchema: { type: 'object', properties: { category: { type: 'string' } } },
  maxTokens: 400,
};

describe('Anthropic Messages API contract', () => {
  const success = {
    id: 'msg_01XFDUDYJgAACzvnptvVoYEL',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-5',
    content: [{ type: 'text', text: '{"category":"bug"}' }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 120, output_tokens: 9 },
  };

  it('sends a request in the documented shape', async () => {
    const { impl, captured } = serve([json(success)]);
    const provider = new AnthropicProvider({
      apiKey: 'test-key',
      model: 'claude-sonnet-5-5',
      fetchImpl: impl,
    });
    expect(await provider.complete(ask)).toBe('{"category":"bug"}');

    const [request] = captured;
    expect(request!.method).toBe('POST');
    expect(request!.url).toBe('https://api.anthropic.com/v1/messages');
    expect(request!.headers).toMatchObject({
      'x-api-key': 'test-key',
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    });
    // The key goes only in x-api-key, never as a bearer token.
    expect(request!.headers.authorization).toBeUndefined();
    const body = anthropicRequest.parse(request!.body);
    expect(body.system).toContain('JSON Schema');
    expect(body.messages).toEqual(ask.messages);
  });

  it('reads only text blocks and ignores other block types', async () => {
    const { impl } = serve([
      json({
        ...success,
        content: [
          { type: 'thinking', thinking: 'internal', signature: 'sig' },
          { type: 'text', text: '{"category":' },
          { type: 'text', text: '"question"}' },
        ],
      }),
    ]);
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'm', fetchImpl: impl });
    expect(await provider.complete(ask)).toBe('{"category":"question"}');
  });

  it('retries a documented overloaded_error (529) and rate_limit_error (429)', async () => {
    const { impl, captured } = serve([
      json({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }, 529),
      json({ type: 'error', error: { type: 'rate_limit_error', message: 'Rate limited' } }, 429, {
        'retry-after': '1',
      }),
      json(success),
    ]);
    const waits: number[] = [];
    const provider = new AnthropicProvider({
      apiKey: 'k',
      model: 'm',
      fetchImpl: impl,
      sleep: async (ms) => void waits.push(ms),
    });
    expect(await provider.complete(ask)).toBe('{"category":"bug"}');
    expect(captured).toHaveLength(3);
    expect(waits).toEqual([1000, 1000]);
  });

  it('does not retry invalid_request_error or authentication_error, and shows the reason', async () => {
    for (const [status, type] of [
      [400, 'invalid_request_error'],
      [401, 'authentication_error'],
    ] as const) {
      const { impl, captured } = serve([
        json({ type: 'error', error: { type, message: `${type} details` } }, status),
      ]);
      const provider = new AnthropicProvider({ apiKey: 'k', model: 'm', fetchImpl: impl });
      await expect(provider.complete(ask)).rejects.toThrow(`${type} details`);
      expect(captured).toHaveLength(1);
    }
  });

  it('uses a custom base URL, for a proxy or a test server', async () => {
    const { impl, captured } = serve([json(success)]);
    const provider = new AnthropicProvider({
      apiKey: 'k',
      model: 'm',
      baseUrl: 'http://proxy.test/anthropic/',
      fetchImpl: impl,
    });
    await provider.complete(ask);
    expect(captured[0]!.url).toBe('http://proxy.test/anthropic/v1/messages');
  });
});

describe('OpenAI chat completions contract', () => {
  it('sends a request in the documented shape', async () => {
    const { impl, captured } = serve([
      json({
        id: 'chatcmpl-1',
        object: 'chat.completion',
        created: 1765440000,
        model: 'qwen2.5:7b-instruct',
        choices: [
          {
            index: 0,
            message: { role: 'assistant', content: '{"category":"bug"}' },
            finish_reason: 'stop',
          },
        ],
        usage: { prompt_tokens: 120, completion_tokens: 9, total_tokens: 129 },
      }),
    ]);
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://localhost:11434/v1',
      model: 'qwen2.5:7b-instruct',
      apiKey: 'local-key',
      fetchImpl: impl,
    });
    expect(await provider.complete(ask)).toBe('{"category":"bug"}');
    const [request] = captured;
    expect(request!.method).toBe('POST');
    expect(request!.url).toBe('http://localhost:11434/v1/chat/completions');
    expect(request!.headers.authorization).toBe('Bearer local-key');
    const body = openaiRequest.parse(request!.body);
    expect(body.messages[0]!.role).toBe('system');
    expect(body.stream).toBe(true);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });

  it('leaves out response_format when no schema is asked for', async () => {
    const { impl, captured } = serve([
      json({
        choices: [
          { index: 0, message: { role: 'assistant', content: 'hi' }, finish_reason: 'stop' },
        ],
      }),
    ]);
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x/v1',
      model: 'm',
      fetchImpl: impl,
    });
    await provider.complete({ system: 's', messages: [{ role: 'user', content: 'u' }] });
    expect(openaiRequest.parse(captured[0]!.body).response_format).toBeUndefined();
  });

  it('reads a documented chat.completion.chunk stream, starting with a role-only delta', async () => {
    const chunks = [
      {
        id: 'c',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }],
      },
      {
        id: 'c',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { content: '{"category":' }, finish_reason: null }],
      },
      {
        id: 'c',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: { content: '"feature"}' }, finish_reason: null }],
      },
      {
        id: 'c',
        object: 'chat.completion.chunk',
        choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
      },
    ];
    const sse = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n';
    const { impl } = serve([
      new Response(sse, { headers: { 'content-type': 'text/event-stream' } }),
    ]);
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x/v1',
      model: 'm',
      fetchImpl: impl,
    });
    expect(await provider.complete(ask)).toBe('{"category":"feature"}');
  });
});
