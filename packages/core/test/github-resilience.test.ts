// SPDX-License-Identifier: MPL-2.0
//
// The real GitHub client against a fake GitHub API: paging, rate limits, server errors,
// timeouts and the request filter for complete URLs. Responses follow GitHub's documented
// REST formats and headers. No network is used; the real API check is
// scripts/validate-github.ts (see docs/completion).

import { describe, expect, it } from 'vitest';
import {
  checkRequest,
  MAX_ISSUE_PAGES,
  MAX_OPEN_ISSUES,
  OctokitGitHubClient,
} from '../src/github/octokit';

const REPO = 'alex/tend-demo-app';
const API = 'https://api.github.com';
const P = '/repos/alex/tend-demo-app';

interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}
type Route = (url: URL, body: unknown) => Reply | Promise<Reply>;

function fakeGitHub(routes: Record<string, Route | Route[]>) {
  const calls: { method: string; url: string; body: unknown }[] = [];
  const counts = new Map<string, number>();
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    calls.push({ method, url: url.toString(), body });
    const key = `${method} ${decodeURIComponent(url.pathname)}`;
    const entry = routes[key];
    if (!entry) return json({ status: 404, body: { message: 'Not Found' } });
    const n = counts.get(key) ?? 0;
    counts.set(key, n + 1);
    const route = Array.isArray(entry) ? entry[Math.min(n, entry.length - 1)]! : entry;
    return json(await route(url, body));
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const json = ({ status = 200, body = {}, headers = {} }: Reply) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...headers },
  });

function client(fetchImpl: typeof fetch, extra: { timeoutMs?: number } = {}) {
  const waits: number[] = [];
  const c = new OctokitGitHubClient(
    REPO,
    'test-token',
    { request: { fetch: fetchImpl } },
    {
      sleep: async (ms) => void waits.push(ms),
      now: () => Date.parse('2026-12-11T10:00:00Z'),
      ...extra,
    },
  );
  return { c, waits };
}

const issue = (number: number, pr = false) => ({
  number,
  title: `Issue ${number}`,
  body: null,
  html_url: `https://github.com/${REPO}/issues/${number}`,
  ...(pr ? { pull_request: { url: 'x' } } : {}),
});

describe('listOpenIssues paging', () => {
  it('follows the Link header across pages and skips pull requests', async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`GET ${P}/issues`]: (url) => {
        const page = Number(url.searchParams.get('page') ?? '1');
        if (page === 1) {
          return {
            body: Array.from({ length: 100 }, (_, i) => issue(200 - i, i % 10 === 0)),
            headers: {
              link: `<${API}${P}/issues?state=open&per_page=100&page=2>; rel="next", <${API}${P}/issues?state=open&per_page=100&page=2>; rel="last"`,
            },
          };
        }
        return { body: [issue(100), issue(99)] };
      },
    });
    const { c } = client(fetchImpl);
    const issues = await c.listOpenIssues();
    expect(issues).toHaveLength(90 + 2);
    expect(issues.at(-1)).toEqual({
      number: 99,
      title: 'Issue 99',
      body: '',
      url: `https://github.com/${REPO}/issues/99`,
    });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toContain('state=open');
    expect(calls[0]!.url).toContain('per_page=100');
  });

  it(`stops after ${MAX_OPEN_ISSUES} issues`, async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`GET ${P}/issues`]: (url) => {
        const page = Number(url.searchParams.get('page') ?? '1');
        return {
          body: Array.from({ length: 100 }, (_, i) => issue(5000 - (page - 1) * 100 - i)),
          headers: {
            link: `<${API}${P}/issues?state=open&per_page=100&page=${page + 1}>; rel="next"`,
          },
        };
      },
    });
    const { c } = client(fetchImpl);
    expect(await c.listOpenIssues()).toHaveLength(MAX_OPEN_ISSUES);
    expect(calls.length).toBe(MAX_OPEN_ISSUES / 100);
  });

  it('does not count pull requests toward the limit, and stops after a page limit', async () => {
    // Every page: 80 pull requests and 20 issues.
    const { fetchImpl, calls } = fakeGitHub({
      [`GET ${P}/issues`]: (url) => {
        const page = Number(url.searchParams.get('page') ?? '1');
        return {
          body: Array.from({ length: 100 }, (_, i) => issue(9000 - (page - 1) * 100 - i, i < 80)),
          headers: {
            link: `<${API}${P}/issues?state=open&per_page=100&page=${page + 1}>; rel="next"`,
          },
        };
      },
    });
    const { c } = client(fetchImpl);
    const issues = await c.listOpenIssues();
    expect(calls).toHaveLength(MAX_ISSUE_PAGES);
    expect(issues).toHaveLength(MAX_ISSUE_PAGES * 20);
  });
});

describe('rate limits', () => {
  const limited = (headers: Record<string, string>, status = 403): Reply => ({
    status,
    body: { message: 'API rate limit exceeded' },
    headers,
  });

  it('waits for a primary rate limit reset that is close, then retries a write once', async () => {
    const reset = String(Date.parse('2026-12-11T10:00:05Z') / 1000);
    const { fetchImpl, calls } = fakeGitHub({
      [`POST ${P}/issues`]: [
        () => limited({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }),
        () => ({ status: 201, body: { number: 7, html_url: 'https://github.com/x/7' } }),
      ],
    });
    const { c, waits } = client(fetchImpl);
    expect(await c.createIssue({ title: 't', body: 'b', labels: [] })).toEqual({
      number: 7,
      url: 'https://github.com/x/7',
    });
    expect(waits).toEqual([5000]);
    expect(calls.filter((x) => x.method === 'POST')).toHaveLength(2);
  });

  it('honours retry-after on a secondary limit and on 429', async () => {
    const { fetchImpl } = fakeGitHub({
      [`GET ${P}`]: [
        () => limited({ 'retry-after': '3' }),
        () => limited({ 'retry-after': '2' }, 429),
        () => ({ body: { default_branch: 'main' } }),
      ],
    });
    const { c, waits } = client(fetchImpl);
    expect(await c.getDefaultBranch()).toBe('main');
    expect(waits).toEqual([3000, 2000]);
  });

  it('gives up at once, with a clear message, when the reset is far away', async () => {
    const reset = String(Date.parse('2026-12-11T11:00:00Z') / 1000);
    const { fetchImpl, calls } = fakeGitHub({
      [`POST ${P}/issues`]: () =>
        limited({ 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': reset }),
    });
    const { c, waits } = client(fetchImpl);
    await expect(c.createIssue({ title: 't', body: 'b', labels: [] })).rejects.toThrow(
      /rate limit was reached; it resets in about 60 minute\(s\)\. Nothing was changed/,
    );
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('treats a plain 403 (no permission) as final', async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`POST ${P}/issues`]: () => ({
        status: 403,
        body: { message: 'Resource not accessible by personal access token' },
      }),
    });
    const { c } = client(fetchImpl);
    await expect(c.createIssue({ title: 't', body: 'b', labels: [] })).rejects.toThrow(
      /Resource not accessible/,
    );
    expect(calls).toHaveLength(1);
  });
});

describe('server errors and timeouts', () => {
  it('retries a read after 502 and 503', async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`GET ${P}`]: [
        () => ({ status: 502, body: { message: 'Server Error' } }),
        () => ({ status: 503, body: { message: 'Unavailable' } }),
        () => ({ body: { default_branch: 'trunk' } }),
      ],
    });
    const { c, waits } = client(fetchImpl);
    expect(await c.getDefaultBranch()).toBe('trunk');
    expect(calls).toHaveLength(3);
    expect(waits).toEqual([1000, 2000]);
  });

  it('never repeats a write after a server error, to avoid duplicate issues', async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`POST ${P}/issues`]: () => ({ status: 502, body: { message: 'Server Error' } }),
    });
    const { c, waits } = client(fetchImpl);
    await expect(c.createIssue({ title: 't', body: 'b', labels: [] })).rejects.toThrow();
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it('gives up on a request that does not answer in time', async () => {
    const hanging = ((_input: unknown, init: RequestInit = {}) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      })) as typeof fetch;
    const { c } = client(hanging, { timeoutMs: 30 });
    const started = Date.now();
    await expect(c.createIssue({ title: 't', body: 'b', labels: [] })).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('tries a timed-out read again, like a dropped connection, then gives up', async () => {
    let calls = 0;
    const hanging = ((_input: unknown, init: RequestInit = {}) => {
      calls++;
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    }) as typeof fetch;
    const { c, waits } = client(hanging, { timeoutMs: 30 });
    await expect(c.listOpenIssues()).rejects.toThrow();
    expect(calls).toBe(3); // the first try and 2 retries
    expect(waits).toHaveLength(2);
  });
});

describe('request contract', () => {
  it('sends the documented fields for each write, and nothing else', async () => {
    const { fetchImpl, calls } = fakeGitHub({
      [`GET ${P}`]: () => ({ body: { default_branch: 'main' } }),
      [`POST ${P}/issues`]: () => ({ status: 201, body: { number: 1, html_url: 'u' } }),
      [`GET ${P}/git/ref/heads/main`]: () => ({
        body: { ref: 'refs/heads/main', object: { sha: 'a'.repeat(40), type: 'commit' } },
      }),
      [`POST ${P}/git/refs`]: () => ({ status: 201, body: { ref: 'refs/heads/tend/x' } }),
      [`POST ${P}/pulls`]: () => ({ status: 201, body: { number: 2, html_url: 'p', draft: true } }),
    });
    const { c } = client(fetchImpl);
    await c.createIssue({ title: 'Title', body: 'Body', labels: ['bug'] });
    await c.createBranch('tend/x', 'main');
    await c.openDraftPullRequest({ title: 'T', body: 'B', head: 'tend/x', base: 'main' });

    const writes = calls.filter((x) => x.method !== 'GET');
    expect(writes.map((w) => w.body)).toEqual([
      { title: 'Title', body: 'Body', labels: ['bug'] },
      { ref: 'refs/heads/tend/x', sha: 'a'.repeat(40) },
      { title: 'T', body: 'B', head: 'tend/x', base: 'main', draft: true },
    ]);
  });

  it('sends the token only to the GitHub API, with the user agent', async () => {
    const seen: Headers[] = [];
    const fetchImpl = (async (_input: unknown, init: RequestInit = {}) => {
      seen.push(new Headers(init.headers));
      return json({ body: { default_branch: 'main' } });
    }) as typeof fetch;
    const { c } = client(fetchImpl);
    await c.getDefaultBranch();
    expect(seen[0]!.get('authorization')).toBe('token test-token');
    expect(seen[0]!.get('user-agent')).toMatch(/^tend/);
  });
});

describe('request filter for complete URLs (paging)', () => {
  const get = (url: string, baseUrl = API) => ({ method: 'GET', url, baseUrl });

  it('allows a next-page URL for the configured repository', () => {
    expect(() => checkRequest(get(`${API}${P}/issues?page=2`), REPO, 'main')).not.toThrow();
    expect(() => checkRequest(get(`${P}/issues?page=2`), REPO, 'main')).not.toThrow();
  });

  it('blocks other servers, other repositories, writes and path tricks', () => {
    const blocked = [
      get(`https://evil.example${P}/issues?page=2`),
      get('https://evil.example/anything'),
      get(`${API}/repos/someone/else/issues?page=2`),
      get(`${API}${P}/../../someone/else/issues`),
      get(`${API}${P}/%2e%2e/%2e%2e/someone/else`),
      get(`${API}/repos/alex/tend-demo-app.evil/issues`),
      { method: 'POST', url: `${API}${P}/issues`, baseUrl: API },
    ];
    for (const options of blocked) {
      expect(() => checkRequest(options, REPO, 'main'), options.url).toThrow(/Blocked/);
    }
  });
});
