// SPDX-License-Identifier: MPL-2.0
//
// Reads Tend's settings from environment variables. The `.env` file at the repository
// root is loaded if it exists; values already set in the environment win.

import fs from 'node:fs';
import path from 'node:path';

let envLoaded = false;

/** Walk up from the current folder to the folder holding the Tend root package.json. */
export function findRepoRoot(start: string = process.cwd()): string {
  // The comments stop Next.js from bundling the whole repository while tracing files.
  let dir = path.resolve(/*turbopackIgnore: true*/ start);
  for (;;) {
    const pkg = path.join(dir, 'package.json');
    if (fs.existsSync(pkg)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(pkg, 'utf8')) as { name?: string };
        if (parsed.name === 'tend') return dir;
      } catch {
        // Not a JSON file we can read; keep walking.
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) return path.resolve(/*turbopackIgnore: true*/ start);
    dir = parent;
  }
}

/**
 * Parse the text of a `.env` file the way Docker Compose reads it for the cases Tend's
 * documents use, so the same file behaves the same with and without Docker:
 * - `KEY=value`, with an optional `export ` in front;
 * - a value in single or double quotes is taken as written, quotes removed;
 * - in an unquoted value, ` #` starts a comment (a `#` with no space before it, as in a
 *   URL fragment, is kept);
 * - blank lines and lines starting with `#` are skipped.
 */
export function parseEnvFile(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) continue;
    const raw = match[2]!.trim();
    const quoted = /^(['"])(.*?)\1(\s+#.*)?$/.exec(raw);
    result[match[1]!] = quoted ? quoted[2]! : raw.replace(/\s+#.*$/, '');
  }
  return result;
}

/** Load `<repo root>/.env` into process.env once. Existing variables are not overwritten. */
export function loadEnvFile(): void {
  if (envLoaded) return;
  envLoaded = true;
  const file = path.join(findRepoRoot(), '.env');
  if (!fs.existsSync(file)) return;
  for (const [key, value] of Object.entries(parseEnvFile(fs.readFileSync(file, 'utf8')))) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Resolve a path setting: absolute paths are kept, relative ones start at the repo root. */
export function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(findRepoRoot(), p);
}

export interface TendConfig {
  dataDir: string;
  githubMode: 'local' | 'github';
  targetRepo: string;
  githubToken?: string;
  /** API address for GitHub Enterprise Server; empty means github.com. */
  githubApiUrl?: string;
  localRepoDir: string;
  workerPollMs: number;
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): TendConfig {
  const githubMode = env.TEND_GITHUB_MODE === 'github' ? 'github' : 'local';
  return {
    dataDir: resolveFromRoot(env.TEND_DATA_DIR || './data'),
    githubMode,
    targetRepo: env.TEND_TARGET_REPO || 'local/tend-demo-app',
    githubToken: env.TEND_GITHUB_TOKEN || undefined,
    githubApiUrl: env.TEND_GITHUB_API_URL || undefined,
    localRepoDir: resolveFromRoot(env.TEND_LOCAL_REPO_DIR || './demo-app'),
    workerPollMs: Number(env.TEND_WORKER_POLL_MS) || 3000,
  };
}
