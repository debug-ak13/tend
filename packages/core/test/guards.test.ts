// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { GuardedGitHubClient } from '../src/github/guards';
import { checkRequest, OctokitGitHubClient, restoreLineEndings } from '../src/github/octokit';
import { GitHubGuardError } from '../src/github/types';
import { FakeGitHub } from './helpers';

describe('GuardedGitHubClient', () => {
  const guarded = () => new GuardedGitHubClient(new FakeGitHub({ 'a.js': 'x' }), 'example/demo');

  it('refuses a client for a different repository', () => {
    expect(() => new GuardedGitHubClient(new FakeGitHub(), 'someone/else')).toThrow(
      GitHubGuardError,
    );
  });

  it('refuses to create or write the default branch', async () => {
    const client = guarded();
    await expect(client.createBranch('main', 'main')).rejects.toThrow(/default branch/);
    await expect(
      client.commitFiles({ branch: 'main', message: 'x', files: [{ path: 'a.js', content: 'y' }] }),
    ).rejects.toThrow(/default branch/);
    await expect(
      client.openDraftPullRequest({ title: 't', body: 'b', head: 'main', base: 'main' }),
    ).rejects.toThrow(/default branch/);
  });

  it('only writes to branches that start with tend/', async () => {
    await expect(guarded().createBranch('feature/x', 'main')).rejects.toThrow(/tend\//);
  });

  it('refuses to write CI configuration or paths outside the repository', async () => {
    const client = guarded();
    await client.createBranch('tend/fix-1', 'main');
    for (const path of [
      '.github/workflows/ci.yml',
      './.github/workflows/ci.yml',
      'src/./x.js',
      '../x.js',
      '/etc/passwd',
      '.git/config',
      '.GITHUB/workflows/ci.yml',
    ]) {
      await expect(
        client.commitFiles({ branch: 'tend/fix-1', message: 'x', files: [{ path, content: '' }] }),
      ).rejects.toThrow(GitHubGuardError);
    }
  });

  it('allows the normal flow', async () => {
    const client = guarded();
    await client.createBranch('tend/fix-1', 'main');
    await client.commitFiles({
      branch: 'tend/fix-1',
      message: 'Fix',
      files: [{ path: 'a.js', content: 'y' }],
    });
    const pr = await client.openDraftPullRequest({
      title: 'Fix',
      body: 'b',
      head: 'tend/fix-1',
      base: 'main',
    });
    expect(pr.number).toBeGreaterThan(0);
  });
});

describe('checkRequest (API-level guard)', () => {
  const repo = 'alex/tend-demo-app';
  const ok = (method: string, url: string, params: Record<string, unknown> = {}) =>
    checkRequest({ method, url, owner: 'alex', repo: 'tend-demo-app', ...params }, repo, 'main');

  it('allows reads and the calls Tend needs', () => {
    expect(() => ok('GET', '/repos/{owner}/{repo}/issues')).not.toThrow();
    expect(() => ok('POST', '/repos/{owner}/{repo}/issues')).not.toThrow();
    expect(() => ok('POST', '/repos/{owner}/{repo}/pulls', { draft: true })).not.toThrow();
    expect(() =>
      ok('POST', '/repos/{owner}/{repo}/git/refs', { ref: 'refs/heads/tend/fix-1' }),
    ).not.toThrow();
    expect(() =>
      ok('PATCH', '/repos/{owner}/{repo}/git/refs/{ref}', { ref: 'heads/tend/fix-1' }),
    ).not.toThrow();
    expect(() => ok('POST', '/repos/{owner}/{repo}/git/trees')).not.toThrow();
  });

  it('blocks another repository', () => {
    expect(() =>
      checkRequest(
        { method: 'GET', url: '/repos/{owner}/{repo}/issues', owner: 'alex', repo: 'other' },
        repo,
        'main',
      ),
    ).toThrow(/another repository/);
  });

  it('blocks merging, deleting and closing', () => {
    expect(() => ok('PUT', '/repos/{owner}/{repo}/pulls/{pull_number}/merge')).toThrow(/merges/);
    expect(() => ok('POST', '/repos/{owner}/{repo}/merges')).toThrow(/merges/);
    expect(() => ok('DELETE', '/repos/{owner}/{repo}/git/refs/{ref}', { ref: 'heads/x' })).toThrow(
      /deletes/,
    );
    expect(() =>
      ok('PATCH', '/repos/{owner}/{repo}/issues/{issue_number}', { state: 'closed' }),
    ).toThrow(/never edits or closes/);
    expect(() => ok('PATCH', '/repos/{owner}/{repo}/pulls/{pull_number}')).toThrow();
  });

  it('blocks non-draft pull requests', () => {
    expect(() => ok('POST', '/repos/{owner}/{repo}/pulls', { draft: false })).toThrow(/drafts/);
    expect(() => ok('POST', '/repos/{owner}/{repo}/pulls')).toThrow(/drafts/);
  });

  it('blocks any write to the default branch', () => {
    expect(() =>
      ok('PATCH', '/repos/{owner}/{repo}/git/refs/{ref}', { ref: 'heads/main' }),
    ).toThrow(/default branch/);
    expect(() => ok('POST', '/repos/{owner}/{repo}/git/refs', { ref: 'refs/heads/main' })).toThrow(
      /default branch/,
    );
    expect(() =>
      ok('PUT', '/repos/{owner}/{repo}/contents/{path}', { path: 'a.js', branch: 'main' }),
    ).toThrow();
  });

  it('blocks anything not on the allow list', () => {
    expect(() => ok('POST', '/repos/{owner}/{repo}/collaborators/{username}')).toThrow(/allowed/);
    expect(() => ok('PUT', '/repos/{owner}/{repo}/topics')).toThrow(/allowed/);
    expect(() => checkRequest({ method: 'POST', url: '/user/repos' }, repo, 'main')).toThrow(
      /allowed/,
    );
  });
});

// ---------------------------------------------------------------------------
// OctokitGitHubClient against a fake GitHub API (no network).
// ---------------------------------------------------------------------------

type Handler = (body: Record<string, unknown> | undefined) => unknown;

function fakeApi(routes: Record<string, Handler>) {
  const calls: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  const fetchImpl = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = decodeURIComponent(url.pathname);
    const body = init?.body
      ? (JSON.parse(init.body as string) as Record<string, unknown>)
      : undefined;
    calls.push({ method, path, body });
    const handler = routes[`${method} ${path}`];
    if (!handler) {
      return new Response(JSON.stringify({ message: 'Not Found' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify(handler(body)), {
      status: method === 'POST' ? 201 : 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return { fetchImpl, calls };
}

describe('OctokitGitHubClient', () => {
  const p = '/repos/alex/tend-demo-app';
  const api = () =>
    fakeApi({
      [`GET ${p}`]: () => ({ default_branch: 'main' }),
      [`GET ${p}/issues`]: () => [
        { number: 1, title: 'Bug', body: 'b', html_url: 'u1' },
        { number: 2, title: 'PR', body: null, html_url: 'u2', pull_request: {} },
      ],
      [`POST ${p}/issues`]: () => ({ number: 3, html_url: 'https://github.com/x/3' }),
      [`GET ${p}/git/ref/heads/main`]: () => ({ object: { sha: 'base-sha' } }),
      [`GET ${p}/git/ref/heads/tend/fix-1`]: () => ({ object: { sha: 'base-sha' } }),
      [`POST ${p}/git/refs`]: () => ({}),
      [`GET ${p}/git/commits/base-sha`]: () => ({ tree: { sha: 'tree-sha' } }),
      [`GET ${p}/git/trees/tree-sha`]: () => ({
        tree: [
          { path: 'src/a.js', mode: '100755', type: 'blob' },
          { path: 'vendor/lib', mode: '160000', type: 'commit' },
        ],
      }),
      [`POST ${p}/git/trees`]: () => ({ sha: 'new-tree' }),
      [`POST ${p}/git/commits`]: () => ({ sha: 'new-commit' }),
      [`PATCH ${p}/git/refs/heads/tend/fix-1`]: () => ({}),
      [`POST ${p}/pulls`]: () => ({ number: 4, html_url: 'https://github.com/x/pull/4' }),
      [`GET ${p}/contents/src/a.js`]: () => ({
        type: 'file',
        content: Buffer.from('hello\r\n').toString('base64'),
      }),
    });

  const client = (fetchImpl: typeof fetch) =>
    new OctokitGitHubClient('alex/tend-demo-app', 'token', { request: { fetch: fetchImpl } });

  it('lists open issues without pull requests and reads files', async () => {
    const { fetchImpl } = api();
    const c = client(fetchImpl as typeof fetch);
    expect(await c.listOpenIssues()).toEqual([{ number: 1, title: 'Bug', body: 'b', url: 'u1' }]);
    expect(await c.readFile('src/a.js', 'main')).toBe('hello\n');
    expect(await c.readFile('missing.js', 'main')).toBeNull();
  });

  it('creates a branch, one commit and a draft pull request', async () => {
    const { fetchImpl, calls } = api();
    const c = client(fetchImpl as typeof fetch);
    await c.createBranch('tend/fix-1', 'main');
    await c.commitFiles({
      branch: 'tend/fix-1',
      message: 'Fix sorting',
      files: [{ path: 'src/a.js', content: 'fixed\n' }],
    });
    const pr = await c.openDraftPullRequest({
      title: 'Fix',
      body: 'b',
      head: 'tend/fix-1',
      base: 'main',
    });
    expect(pr).toEqual({ number: 4, url: 'https://github.com/x/pull/4' });
    const writes = calls.filter((call) => call.method !== 'GET');
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      `POST ${p}/git/refs`,
      `POST ${p}/git/trees`,
      `POST ${p}/git/commits`,
      `PATCH ${p}/git/refs/heads/tend/fix-1`,
      `POST ${p}/pulls`,
    ]);
    expect(writes[0]!.body).toMatchObject({ ref: 'refs/heads/tend/fix-1', sha: 'base-sha' });
    // The file keeps its executable bit and CRLF line endings, so only the approved lines change.
    expect(writes[1]!.body).toMatchObject({
      base_tree: 'tree-sha',
      tree: [{ path: 'src/a.js', mode: '100755', type: 'blob', content: 'fixed\r\n' }],
    });
    expect(writes[3]!.body).toMatchObject({ sha: 'new-commit', force: false });
    expect(writes[4]!.body).toMatchObject({ draft: true, head: 'tend/fix-1', base: 'main' });
  });

  it('refuses to overwrite something that is not a regular file', async () => {
    const { fetchImpl } = api();
    const c = client(fetchImpl as typeof fetch);
    await expect(
      c.commitFiles({
        branch: 'tend/fix-1',
        message: 'x',
        files: [{ path: 'vendor/lib', content: 'x' }],
      }),
    ).rejects.toThrow(/not a regular file/);
  });

  it('blocks a merge request before it reaches the network', async () => {
    const { fetchImpl, calls } = api();
    const c = client(fetchImpl as typeof fetch);
    const octokit = (
      c as unknown as { octokit: { request: (r: string, p: object) => Promise<unknown> } }
    ).octokit;
    await expect(
      octokit.request('PUT /repos/{owner}/{repo}/pulls/{pull_number}/merge', {
        owner: 'alex',
        repo: 'tend-demo-app',
        pull_number: 4,
      }),
    ).rejects.toThrow(/never merges/);
    await expect(
      octokit.request('PATCH /repos/{owner}/{repo}/issues/{issue_number}', {
        owner: 'alex',
        repo: 'tend-demo-app',
        issue_number: 1,
        state: 'closed',
      }),
    ).rejects.toThrow(/never edits or closes/);
    await expect(
      octokit.request('GET /repos/{owner}/{repo}/issues', { owner: 'someone', repo: 'else' }),
    ).rejects.toThrow(/another repository/);
    expect(calls).toHaveLength(0);
  });
});

describe('restoreLineEndings', () => {
  it('keeps LF files and new files as they are', () => {
    expect(restoreLineEndings(null, 'a\nb\n')).toBe('a\nb\n');
    expect(restoreLineEndings('x\ny\n', 'a\nb\n')).toBe('a\nb\n');
  });

  it('puts CRLF back for CRLF files', () => {
    expect(restoreLineEndings('x\r\ny\r\n', 'a\nb\n')).toBe('a\r\nb\r\n');
  });

  it('refuses files that mix both styles', () => {
    expect(() => restoreLineEndings('x\r\ny\n', 'a\n')).toThrow(/mixes CRLF and LF/);
  });
});
