// SPDX-License-Identifier: MPL-2.0
//
// A stand-in for GitHub that runs entirely on this machine (TEND_GITHUB_MODE=local).
// - Files on the default branch are read from a local folder (the demo app).
// - Issues, branches, commits and pull requests are stored in Tend's own database.
// - Existing issues are seeded from `seed-issues.json` in that folder.
// No network calls are made.

import { statement } from '../db/statements';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from '../db/database';
import type { CreatedItem, FileChange, GitHubClient, IssueSummary } from './types';

const DEFAULT_BRANCH = 'main';
const SKIP_DIRS = new Set(['node_modules', '.git', 'data', '.next', 'coverage']);

interface SeedIssue {
  title: string;
  body: string;
  labels?: string[];
}

export class LocalGitHubClient implements GitHubClient {
  constructor(
    private readonly db: Db,
    private readonly repoDir: string,
    readonly repo: string = 'local/tend-demo-app',
  ) {}

  private seedIfEmpty(): void {
    const count = statement(this.db, 'SELECT COUNT(*) AS n FROM local_github_items').get() as {
      n: number;
    };
    if (count.n > 0) return;
    const file = path.join(this.repoDir, 'seed-issues.json');
    if (!fs.existsSync(file)) return;
    const seeds = JSON.parse(fs.readFileSync(file, 'utf8')) as SeedIssue[];
    const insert = statement(
      this.db,
      `INSERT INTO local_github_items (type, title, body, labels, created_at)
       VALUES ('issue', ?, ?, ?, ?)`,
    );
    this.db.transaction(() => {
      for (const seed of seeds) {
        insert.run(
          seed.title,
          seed.body,
          JSON.stringify(seed.labels ?? []),
          new Date().toISOString(),
        );
      }
    })();
  }

  private url(type: 'issues' | 'pull', number: number): string {
    return `local:${type}/${number}`;
  }

  async listOpenIssues(): Promise<IssueSummary[]> {
    this.seedIfEmpty();
    const rows = this.db
      .prepare(
        `SELECT number, title, body FROM local_github_items
         WHERE type = 'issue' AND state = 'open' ORDER BY number`,
      )
      .all() as { number: number; title: string; body: string }[];
    return rows.map((r) => ({ ...r, url: this.url('issues', r.number) }));
  }

  async getDefaultBranch(): Promise<string> {
    return DEFAULT_BRANCH;
  }

  private branchExists(name: string): boolean {
    if (name === DEFAULT_BRANCH) return true;
    return Boolean(
      statement(this.db, 'SELECT 1 FROM local_github_branches WHERE name = ?').get(name),
    );
  }

  async listFiles(ref: string): Promise<string[]> {
    if (!this.branchExists(ref)) throw new Error(`Branch "${ref}" does not exist.`);
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name));
        } else if (entry.isFile()) {
          files.push(
            path.relative(this.repoDir, path.join(dir, entry.name)).split(path.sep).join('/'),
          );
        }
      }
    };
    walk(this.repoDir);
    if (ref !== DEFAULT_BRANCH) {
      const extra = this.db
        .prepare('SELECT path FROM local_github_files WHERE branch = ?')
        .all(ref) as { path: string }[];
      for (const { path: p } of extra) if (!files.includes(p)) files.push(p);
    }
    return files.sort();
  }

  async readFile(filePath: string, ref: string): Promise<string | null> {
    if (!this.branchExists(ref)) throw new Error(`Branch "${ref}" does not exist.`);
    if (ref !== DEFAULT_BRANCH) {
      const row = this.db
        .prepare('SELECT content FROM local_github_files WHERE branch = ? AND path = ?')
        .get(ref, filePath) as { content: string } | undefined;
      if (row) return row.content;
    }
    const full = path.resolve(this.repoDir, filePath);
    // Never read outside the demo folder.
    if (!full.startsWith(path.resolve(this.repoDir) + path.sep)) return null;
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
    return fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n');
  }

  async createIssue(input: {
    title: string;
    body: string;
    labels: string[];
  }): Promise<CreatedItem> {
    this.seedIfEmpty();
    const result = this.db
      .prepare(
        `INSERT INTO local_github_items (type, title, body, labels, created_at)
         VALUES ('issue', ?, ?, ?, ?)`,
      )
      .run(input.title, input.body, JSON.stringify(input.labels), new Date().toISOString());
    const number = Number(result.lastInsertRowid);
    return { number, url: this.url('issues', number) };
  }

  async createBranch(name: string, fromBranch: string): Promise<void> {
    if (!this.branchExists(fromBranch)) throw new Error(`Branch "${fromBranch}" does not exist.`);
    if (this.branchExists(name)) throw new Error(`Branch "${name}" already exists.`);
    this.db
      .prepare('INSERT INTO local_github_branches (name, from_ref, created_at) VALUES (?, ?, ?)')
      .run(name, fromBranch, new Date().toISOString());
  }

  async commitFiles(input: {
    branch: string;
    message: string;
    files: FileChange[];
  }): Promise<void> {
    if (input.branch === DEFAULT_BRANCH) {
      throw new Error('Refusing to commit to the default branch.');
    }
    if (!this.branchExists(input.branch))
      throw new Error(`Branch "${input.branch}" does not exist.`);
    const upsert = statement(
      this.db,
      `INSERT INTO local_github_files (branch, path, content, commit_message, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (branch, path) DO UPDATE SET content = excluded.content,
         commit_message = excluded.commit_message, updated_at = excluded.updated_at`,
    );
    this.db.transaction(() => {
      for (const file of input.files) {
        upsert.run(input.branch, file.path, file.content, input.message, new Date().toISOString());
      }
    })();
  }

  async openDraftPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<CreatedItem> {
    this.seedIfEmpty();
    const result = this.db
      .prepare(
        `INSERT INTO local_github_items (type, title, body, head, base, draft, created_at)
         VALUES ('pull', ?, ?, ?, ?, 1, ?)`,
      )
      .run(input.title, input.body, input.head, input.base, new Date().toISOString());
    const number = Number(result.lastInsertRowid);
    return { number, url: this.url('pull', number) };
  }
}

export interface LocalGitHubItem {
  number: number;
  type: 'issue' | 'pull';
  title: string;
  body: string;
  labels: string[];
  state: string;
  head: string | null;
  base: string | null;
  draft: boolean;
  createdAt: string;
}

/** For the dashboard: everything in the local stand-in, newest first. */
export function listLocalGitHubItems(db: Db): LocalGitHubItem[] {
  const rows = statement(db, 'SELECT * FROM local_github_items ORDER BY number DESC').all() as {
    number: number;
    type: 'issue' | 'pull';
    title: string;
    body: string;
    labels: string;
    state: string;
    head: string | null;
    base: string | null;
    draft: number;
    created_at: string;
  }[];
  return rows.map((r) => ({
    number: r.number,
    type: r.type,
    title: r.title,
    body: r.body,
    labels: JSON.parse(r.labels) as string[],
    state: r.state,
    head: r.head,
    base: r.base,
    draft: r.draft === 1,
    createdAt: r.created_at,
  }));
}

/** For the dashboard: the files Tend committed to a branch in the local stand-in. */
export function listLocalBranchFiles(db: Db, branch: string): { path: string; message: string }[] {
  return db
    .prepare(
      'SELECT path, commit_message AS message FROM local_github_files WHERE branch = ? ORDER BY path',
    )
    .all(branch) as { path: string; message: string }[];
}
