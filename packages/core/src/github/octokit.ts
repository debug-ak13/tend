// SPDX-License-Identifier: MPL-2.0
//
// The real GitHub client (TEND_GITHUB_MODE=github), using Octokit and a fine-grained token.
// Besides the narrow interface, a request hook blocks dangerous API calls outright, so even
// a bug elsewhere in Tend cannot merge, close, delete, or write to another repository or to
// the default branch.

import { Octokit } from '@octokit/rest';
import { assertRepoName } from './guards';
import type { CreatedItem, FileChange, GitHubClient, IssueSummary } from './types';
import { GitHubGuardError } from './types';

interface RequestOptions {
  method: string;
  url: string;
  [key: string]: unknown;
}

/**
 * Decide whether an API request may be sent. Exported for tests.
 * `defaultBranch` is undefined until it has been looked up; ref writes are blocked until then.
 */
export function checkRequest(
  options: RequestOptions,
  repo: string,
  defaultBranch: string | undefined,
): void {
  const [owner, name] = repo.split('/');
  const method = options.method.toUpperCase();
  const url = options.url;

  // 0. An absolute URL must point at the configured API server: the token is sent with it.
  const base = String(options.baseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith(`${base}/`)) {
    throw new GitHubGuardError('Blocked: request to a server other than the GitHub API.');
  }

  // 1. Only the configured repository. Every repository route uses {owner}/{repo}.
  if (url.includes('{owner}') || url.includes('{repo}')) {
    if (
      String(options.owner).toLowerCase() !== owner!.toLowerCase() ||
      String(options.repo).toLowerCase() !== name!.toLowerCase()
    ) {
      throw new GitHubGuardError(
        `Blocked: request for another repository (${options.owner}/${options.repo}).`,
      );
    }
  } else if (/\/repos\//.test(url)) {
    // Follow-up pages of a list come as a complete URL (from GitHub's Link header) instead
    // of a {owner}/{repo} template. Allow those for reads of the configured repository only.
    const path = url.startsWith(`${base}/`) ? url.slice(base.length) : url;
    const match = /^\/repos\/([^/]+)\/([^/?#]+)(?:[/?#]|$)/.exec(path);
    // `..`, `.` or encoded dots could make the URL point somewhere else once normalised.
    const sameRepo =
      !/(^|\/)\.{1,2}(\/|$|\?)|%2e|%2f|\/\//i.test(path) &&
      match &&
      decodeURIComponent(match[1]!).toLowerCase() === owner!.toLowerCase() &&
      decodeURIComponent(match[2]!).toLowerCase() === name!.toLowerCase();
    if (!sameRepo || method !== 'GET') {
      throw new GitHubGuardError('Blocked: repository request without owner/repo parameters.');
    }
  }
  if (method === 'GET') return;

  // 2. No merging, no deleting.
  if (/\/merges?(\/|$|\?)/.test(url) || url.endsWith('/merge')) {
    throw new GitHubGuardError('Blocked: Tend never merges.');
  }
  if (method === 'DELETE') throw new GitHubGuardError('Blocked: Tend never deletes.');

  // 3. No closing or editing existing issues and pull requests.
  if (method === 'PATCH' && /\/(issues|pulls)\/\{/.test(url)) {
    throw new GitHubGuardError('Blocked: Tend never edits or closes issues or pull requests.');
  }

  // 4. Pull requests are always drafts.
  if (method === 'POST' && url.endsWith('/pulls') && options.draft !== true) {
    throw new GitHubGuardError('Blocked: pull requests must be drafts.');
  }

  // 5. Never move the default branch; never write files there through the contents API.
  if (/\/git\/refs/.test(url)) {
    const ref = String(options.ref ?? '');
    const target = ref.replace(/^refs\//, '').replace(/^heads\//, '');
    if (!defaultBranch) throw new GitHubGuardError('Blocked: default branch is not known yet.');
    if (target === defaultBranch) {
      throw new GitHubGuardError('Blocked: Tend never writes to the default branch.');
    }
  }
  if (/\/contents\//.test(url)) {
    throw new GitHubGuardError('Blocked: Tend writes files only through its own branches.');
  }

  // 6. Everything else that writes must be on this short list.
  const allowed = [
    /^POST \/repos\/\{owner\}\/\{repo\}\/issues$/,
    /^POST \/repos\/\{owner\}\/\{repo\}\/pulls$/,
    /^POST \/repos\/\{owner\}\/\{repo\}\/git\/(trees|commits|blobs|refs)$/,
    /^PATCH \/repos\/\{owner\}\/\{repo\}\/git\/refs\/\{ref\}$/,
  ];
  if (!allowed.some((pattern) => pattern.test(`${method} ${url}`))) {
    throw new GitHubGuardError(`Blocked: ${method} ${url} is not on Tend's list of allowed calls.`);
  }
}

/**
 * Tend reads files with LF line endings and builds its diffs from that. Before writing a
 * file back, put CRLF endings back if the original used them, so the commit changes only
 * the lines in the approved diff. Files that mix both styles are refused. Exported for tests.
 */
export function restoreLineEndings(original: string | null, content: string): string {
  if (original === null || !original.includes('\r\n')) return content;
  if (/(^|[^\r])\n/.test(original)) {
    throw new GitHubGuardError('Refusing to edit a file that mixes CRLF and LF line endings.');
  }
  return content.replace(/\n/g, '\r\n');
}

/** Most open issues Tend reads for the duplicate check, newest first. */
export const MAX_OPEN_ISSUES = 1000;
/** Most pages of 100 it fetches for them; the list also contains pull requests. */
export const MAX_ISSUE_PAGES = 30;
/** Longest wait for a rate limit to reset before Tend gives up on a request. */
export const MAX_RATE_LIMIT_WAIT_MS = 60_000;

export interface ResilienceOptions {
  /** Time limit for each HTTP request. Default 30 s. */
  timeoutMs?: number;
  /** Extra attempts for reads that failed with a server error or a dropped connection. */
  maxRetries?: number;
  /** First back-off delay for those retries; it doubles each time. Default 1000 ms. */
  retryBaseMs?: number;
  /** Replaced in tests so they do not wait. */
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface HttpFailure {
  status?: number;
  response?: { headers?: Record<string, string | undefined> };
}

/**
 * How long to wait before retrying a request GitHub refused for rate limits, or undefined if
 * the failure is not a rate limit. GitHub answers 429, or 403 with `retry-after` or with
 * `x-ratelimit-remaining: 0`. Exported for tests.
 */
export function rateLimitWaitMs(err: HttpFailure, now: number): number | undefined {
  const headers = err.response?.headers ?? {};
  const limited =
    err.status === 429 ||
    (err.status === 403 &&
      (headers['retry-after'] !== undefined || headers['x-ratelimit-remaining'] === '0'));
  if (!limited) return undefined;
  const retryAfter = Number(headers['retry-after']);
  if (Number.isFinite(retryAfter) && retryAfter >= 0) return retryAfter * 1000;
  const reset = Number(headers['x-ratelimit-reset']);
  if (Number.isFinite(reset) && reset > 0) return Math.max(0, reset * 1000 - now);
  return 60_000; // GitHub's advice for secondary limits without a header: wait a minute
}

const realSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export class OctokitGitHubClient implements GitHubClient {
  private readonly owner: string;
  private readonly name: string;
  private readonly octokit: Octokit;
  private defaultBranch?: string;

  constructor(
    readonly repo: string,
    token: string,
    octokitOptions: ConstructorParameters<typeof Octokit>[0] = {},
    resilience: ResilienceOptions = {},
  ) {
    assertRepoName(repo);
    [this.owner, this.name] = repo.split('/') as [string, string];
    const {
      timeoutMs = 30_000,
      maxRetries = 2,
      retryBaseMs = 1000,
      sleep = realSleep,
      now = Date.now,
    } = resilience;

    // Every request gets a time limit, on top of any signal Octokit passes in.
    const baseFetch: typeof fetch = octokitOptions.request?.fetch ?? fetch;
    const timedFetch = ((input: string | URL | Request, init: RequestInit = {}) =>
      baseFetch(input, {
        ...init,
        signal: init.signal
          ? AbortSignal.any([init.signal, AbortSignal.timeout(timeoutMs)])
          : AbortSignal.timeout(timeoutMs),
      })) as typeof fetch;

    this.octokit = new Octokit({
      auth: token,
      userAgent: 'tend',
      ...octokitOptions,
      request: { ...octokitOptions.request, fetch: timedFetch },
    });

    this.octokit.hook.wrap('request', async (request, options) => {
      // The safety check runs before anything is sent, and once per call.
      checkRequest(options as unknown as RequestOptions, this.repo, this.defaultBranch);
      const isRead = options.method.toUpperCase() === 'GET';
      for (let attempt = 0; ; attempt++) {
        try {
          return await request(options);
        } catch (err) {
          const failure = err as HttpFailure;
          // A rate-limited request was refused, not carried out, so it is safe to send again,
          // writes included, but only if the wait is short.
          const wait = rateLimitWaitMs(failure, now());
          if (wait !== undefined) {
            if (wait > MAX_RATE_LIMIT_WAIT_MS || attempt >= maxRetries) {
              throw new Error(
                `GitHub's rate limit was reached; it resets in about ${Math.ceil(wait / 60_000)} minute(s). ` +
                  'Nothing was changed by this request. Try again later.',
                { cause: err },
              );
            }
            await sleep(wait);
            continue;
          }
          // Server errors and dropped connections: retry reads only. A write may have been
          // carried out before the error, and sending it again could create a duplicate.
          const serverSide = failure.status === undefined || failure.status >= 500;
          if (isRead && serverSide && attempt < maxRetries) {
            await sleep(retryBaseMs * 2 ** attempt);
            continue;
          }
          throw err;
        }
      }
    });
  }

  private get base() {
    return { owner: this.owner, repo: this.name };
  }

  async getDefaultBranch(): Promise<string> {
    if (!this.defaultBranch) {
      const { data } = await this.octokit.rest.repos.get(this.base);
      this.defaultBranch = data.default_branch;
    }
    return this.defaultBranch;
  }

  /**
   * Open issues, newest first, across pages: at most MAX_OPEN_ISSUES issues from at most
   * MAX_ISSUE_PAGES pages. Pull requests are skipped and do not count toward the limit.
   */
  async listOpenIssues(): Promise<IssueSummary[]> {
    const issues: IssueSummary[] = [];
    let pages = 0;
    for await (const { data } of this.octokit.paginate.iterator(
      this.octokit.rest.issues.listForRepo,
      { ...this.base, state: 'open', per_page: 100 },
    )) {
      for (const issue of data) {
        if (issue.pull_request) continue;
        issues.push({
          number: issue.number,
          title: issue.title,
          body: issue.body ?? '',
          url: issue.html_url,
        });
        if (issues.length >= MAX_OPEN_ISSUES) return issues;
      }
      if (++pages >= MAX_ISSUE_PAGES) break;
    }
    return issues;
  }

  async listFiles(ref: string): Promise<string[]> {
    const { data } = await this.octokit.rest.git.getTree({
      ...this.base,
      tree_sha: ref,
      recursive: 'true',
    });
    return data.tree
      .filter((entry) => entry.type === 'blob' && entry.path)
      .map((entry) => entry.path!)
      .sort();
  }

  async readFile(path: string, ref: string): Promise<string | null> {
    try {
      const { data } = await this.octokit.rest.repos.getContent({ ...this.base, path, ref });
      if (Array.isArray(data) || data.type !== 'file' || !('content' in data)) return null;
      return Buffer.from(data.content, 'base64').toString('utf8').replace(/\r\n/g, '\n');
    } catch (err) {
      if ((err as { status?: number }).status === 404) return null;
      throw err;
    }
  }

  async createIssue(input: {
    title: string;
    body: string;
    labels: string[];
  }): Promise<CreatedItem> {
    const { data } = await this.octokit.rest.issues.create({ ...this.base, ...input });
    return { number: data.number, url: data.html_url };
  }

  async createBranch(name: string, fromBranch: string): Promise<void> {
    await this.getDefaultBranch();
    const { data } = await this.octokit.rest.git.getRef({
      ...this.base,
      ref: `heads/${fromBranch}`,
    });
    await this.octokit.rest.git.createRef({
      ...this.base,
      ref: `refs/heads/${name}`,
      sha: data.object.sha,
    });
  }

  async commitFiles(input: {
    branch: string;
    message: string;
    files: FileChange[];
  }): Promise<void> {
    await this.getDefaultBranch();
    const ref = `heads/${input.branch}`;
    const { data: head } = await this.octokit.rest.git.getRef({ ...this.base, ref });
    const { data: parent } = await this.octokit.rest.git.getCommit({
      ...this.base,
      commit_sha: head.object.sha,
    });
    // Look up each file's current mode and bytes, so the commit keeps executable bits and
    // CRLF line endings. Otherwise the pull request would rewrite more than the approved diff.
    const { data: parentTree } = await this.octokit.rest.git.getTree({
      ...this.base,
      tree_sha: parent.tree.sha,
      recursive: 'true',
    });
    const modes = new Map(parentTree.tree.map((entry) => [entry.path, entry.mode]));
    const entries = [];
    for (const file of input.files) {
      const mode = modes.get(file.path) ?? '100644';
      if (mode !== '100644' && mode !== '100755') {
        throw new GitHubGuardError(`Refusing to change "${file.path}": it is not a regular file.`);
      }
      const original = modes.has(file.path) ? await this.readRaw(file.path, head.object.sha) : null;
      entries.push({
        path: file.path,
        mode: mode as '100644' | '100755',
        type: 'blob' as const,
        content: restoreLineEndings(original, file.content),
      });
    }
    const { data: tree } = await this.octokit.rest.git.createTree({
      ...this.base,
      base_tree: parent.tree.sha,
      tree: entries,
    });
    const { data: commit } = await this.octokit.rest.git.createCommit({
      ...this.base,
      message: input.message,
      tree: tree.sha,
      parents: [head.object.sha],
    });
    await this.octokit.rest.git.updateRef({ ...this.base, ref, sha: commit.sha, force: false });
  }

  private async readRaw(path: string, ref: string): Promise<string | null> {
    const { data } = await this.octokit.rest.repos.getContent({ ...this.base, path, ref });
    if (Array.isArray(data) || data.type !== 'file' || !('content' in data)) return null;
    return Buffer.from(data.content, 'base64').toString('utf8');
  }

  async openDraftPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<CreatedItem> {
    const { data } = await this.octokit.rest.pulls.create({ ...this.base, ...input, draft: true });
    return { number: data.number, url: data.html_url };
  }
}
