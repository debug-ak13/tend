// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { completeJson, extractJson } from '../src/llm/json';
import {
  AnthropicProvider,
  createProviderFromEnv,
  LLMError,
  OpenAICompatibleProvider,
} from '../src/llm/providers';
import { ScriptedLLM } from './helpers';

describe('extractJson', () => {
  it('reads plain JSON', () => {
    expect(extractJson('{"a":1}')).toEqual({ a: 1 });
  });
  it('reads JSON inside a code fence', () => {
    expect(extractJson('Here you go:\n```json\n{"a": "x"}\n```\nDone.')).toEqual({ a: 'x' });
  });
  it('reads the first complete object when there is text around it', () => {
    expect(extractJson('Sure! {"a": "has } brace", "b": {"c": 2}} hope it helps')).toEqual({
      a: 'has } brace',
      b: { c: 2 },
    });
  });
  it('fails clearly when there is no object', () => {
    expect(() => extractJson('no json here')).toThrow(/No JSON object/);
  });

  it('keeps code fences that are inside JSON strings', () => {
    const answer = JSON.stringify({ replace: 'Run:\n```sh\nnpm test\n```\n', n: 1 });
    expect(extractJson(answer)).toEqual(JSON.parse(answer));
    expect(extractJson('```json\n' + answer + '\n```')).toEqual(JSON.parse(answer));
    expect(extractJson('Here it is: ' + answer)).toEqual(JSON.parse(answer));
  });
});

describe('completeJson', () => {
  const schema = z.object({ name: z.string(), count: z.number() });

  it('asks once more when the first answer is invalid', async () => {
    const llm = new ScriptedLLM({ other: ['{"name": "x"}', '{"name": "x", "count": 2}'] });
    const result = await completeJson(llm, { system: 'S', user: 'U', schema });
    expect(result).toEqual({ name: 'x', count: 2 });
    expect(llm.calls).toHaveLength(2);
    const retry = llm.calls[1]!.messages;
    expect(retry.at(-1)!.content).toContain('count');
    expect(llm.calls[0]!.jsonSchema).toMatchObject({ type: 'object' });
  });

  it('gives up after the second invalid answer', async () => {
    const llm = new ScriptedLLM({ other: 'nope' });
    await expect(completeJson(llm, { system: 'S', user: 'U', schema })).rejects.toThrow(LLMError);
    expect(llm.calls).toHaveLength(2);
  });

  it('drops fields that are not in the schema', async () => {
    const llm = new ScriptedLLM({ other: { name: 'x', count: 1, extra: 'ignored' } });
    expect(await completeJson(llm, { system: 'S', user: 'U', schema })).toEqual({
      name: 'x',
      count: 1,
    });
  });
});

function fakeFetch(responseBody: unknown, status = 200) {
  const requests: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    requests.push({ url, init });
    return new Response(JSON.stringify(responseBody), { status });
  }) as unknown as typeof fetch;
  return { impl, requests };
}

describe('OpenAICompatibleProvider', () => {
  it('calls /chat/completions with the system prompt, schema and JSON mode', async () => {
    const { impl, requests } = fakeFetch({ choices: [{ message: { content: '{"ok":true}' } }] });
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://localhost:11434/v1/',
      model: 'qwen2.5:7b-instruct',
      fetchImpl: impl,
    });
    const answer = await provider.complete({
      system: 'Be helpful',
      messages: [{ role: 'user', content: 'Hi' }],
      jsonSchema: { type: 'object' },
    });
    expect(answer).toBe('{"ok":true}');
    expect(requests[0]!.url).toBe('http://localhost:11434/v1/chat/completions');
    const body = JSON.parse(requests[0]!.init.body as string);
    expect(body.model).toBe('qwen2.5:7b-instruct');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages[0].role).toBe('system');
    expect(body.messages[0].content).toContain('JSON Schema');
    expect(body.messages[1]).toEqual({ role: 'user', content: 'Hi' });
    expect((requests[0]!.init.headers as Record<string, string>).authorization).toBeUndefined();
  });

  it('asks for a stream and joins the streamed pieces, even when split mid-line', async () => {
    const events = [
      { choices: [{ delta: { role: 'assistant' } }] },
      { choices: [{ delta: { content: '{"ok":' } }] },
      { choices: [{ delta: { content: 'true}' } }] },
    ];
    const text = events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') + 'data: [DONE]\n\n';
    const chunks = [text.slice(0, 25), text.slice(25, 70), text.slice(70)];
    const requests: RequestInit[] = [];
    const impl = (async (_url: string, init: RequestInit) => {
      requests.push(init);
      const body = new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      });
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    }) as unknown as typeof fetch;
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x/v1',
      model: 'm',
      fetchImpl: impl,
    });
    const answer = await provider.complete({
      system: 's',
      messages: [{ role: 'user', content: 'x' }],
    });
    expect(answer).toBe('{"ok":true}');
    expect(JSON.parse(requests[0]!.body as string).stream).toBe(true);
  });

  it('reads a stream with CRLF line endings that ends without [DONE]', async () => {
    const impl = (async () =>
      new Response(
        'data: {"choices":[{"delta":{"content":"{\\"a\\":"}}]}\r\n\r\n' +
          'data: {"choices":[{"delta":{"content":"1}"}}]}\r\n\r\n',
        { headers: { 'content-type': 'text/event-stream; charset=utf-8' } },
      )) as unknown as typeof fetch;
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x/v1',
      model: 'm',
      fetchImpl: impl,
    });
    await expect(
      provider.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }),
    ).resolves.toBe('{"a":1}');
  });

  it('reports an error sent inside the stream', async () => {
    const impl = (async () =>
      new Response('data: {"error":{"message":"model not found"}}\n\n', {
        headers: { 'content-type': 'text/event-stream' },
      })) as unknown as typeof fetch;
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'http://x/v1',
      model: 'm',
      fetchImpl: impl,
    });
    await expect(
      provider.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toThrow(/model not found/);
  });

  it('sends the API key when one is set and reports HTTP errors', async () => {
    const { impl, requests } = fakeFetch({ error: 'bad key' }, 401);
    const provider = new OpenAICompatibleProvider({
      baseUrl: 'https://llm.example',
      model: 'm',
      apiKey: 'secret',
      fetchImpl: impl,
    });
    await expect(
      provider.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] }),
    ).rejects.toThrow(/HTTP 401/);
    expect((requests[0]!.init.headers as Record<string, string>).authorization).toBe(
      'Bearer secret',
    );
  });
});

describe('AnthropicProvider', () => {
  it('calls the Messages API with the right headers', async () => {
    const { impl, requests } = fakeFetch({ content: [{ type: 'text', text: '{"ok":1}' }] });
    const provider = new AnthropicProvider({ apiKey: 'k', model: 'claude-x', fetchImpl: impl });
    const answer = await provider.complete({
      system: 'Sys',
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 100,
    });
    expect(answer).toBe('{"ok":1}');
    expect(requests[0]!.url).toBe('https://api.anthropic.com/v1/messages');
    const headers = requests[0]!.init.headers as Record<string, string>;
    expect(headers['x-api-key']).toBe('k');
    expect(headers['anthropic-version']).toBe('2023-06-01');
    const body = JSON.parse(requests[0]!.init.body as string);
    expect(body).toMatchObject({ model: 'claude-x', max_tokens: 100, system: 'Sys' });
  });
});

describe('createProviderFromEnv', () => {
  it('defaults to an OpenAI-compatible provider', () => {
    expect(createProviderFromEnv({ TEND_LLM_MODEL: 'm' })).toBeInstanceOf(OpenAICompatibleProvider);
  });
  it('builds the Anthropic provider when asked', () => {
    expect(
      createProviderFromEnv({
        TEND_LLM_PROVIDER: 'anthropic',
        TEND_LLM_MODEL: 'm',
        TEND_LLM_API_KEY: 'k',
      }),
    ).toBeInstanceOf(AnthropicProvider);
  });
  it('explains missing or wrong settings', () => {
    expect(() => createProviderFromEnv({})).toThrow(/TEND_LLM_MODEL/);
    expect(() =>
      createProviderFromEnv({ TEND_LLM_PROVIDER: 'anthropic', TEND_LLM_MODEL: 'm' }),
    ).toThrow(/TEND_LLM_API_KEY/);
    expect(() =>
      createProviderFromEnv({ TEND_LLM_PROVIDER: 'other', TEND_LLM_MODEL: 'm' }),
    ).toThrow(/Unknown/);
  });
});
