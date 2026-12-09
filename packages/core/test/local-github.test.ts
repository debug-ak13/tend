// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalGitHubClient, listLocalGitHubItems } from '../src/github/local';
import { memoryDb } from './helpers';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tend-local-'));
  fs.mkdirSync(path.join(dir, 'src'));
  fs.mkdirSync(path.join(dir, 'node_modules'));
  fs.writeFileSync(path.join(dir, 'src', 'app.js'), 'console.log(1);\r\n');
  fs.writeFileSync(path.join(dir, 'node_modules', 'skip.js'), '');
  fs.writeFileSync(
    path.join(dir, 'seed-issues.json'),
    JSON.stringify([{ title: 'Existing bug', body: 'It breaks', labels: ['bug'] }]),
  );
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('LocalGitHubClient', () => {
  it('seeds issues and reads files from the folder', async () => {
    const client = new LocalGitHubClient(memoryDb(), dir);
    expect(await client.listOpenIssues()).toEqual([
      { number: 1, title: 'Existing bug', body: 'It breaks', url: 'local:issues/1' },
    ]);
    expect(await client.listFiles('main')).toEqual(['seed-issues.json', 'src/app.js']);
    expect(await client.readFile('src/app.js', 'main')).toBe('console.log(1);\n');
    expect(await client.readFile('../outside.txt', 'main')).toBeNull();
  });

  it('keeps branch changes separate from the default branch', async () => {
    const db = memoryDb();
    const client = new LocalGitHubClient(db, dir);
    await client.createBranch('tend/fix-1', 'main');
    await client.commitFiles({
      branch: 'tend/fix-1',
      message: 'Fix',
      files: [{ path: 'src/app.js', content: 'console.log(2);\n' }],
    });
    expect(await client.readFile('src/app.js', 'tend/fix-1')).toBe('console.log(2);\n');
    expect(await client.readFile('src/app.js', 'main')).toBe('console.log(1);\n');
    await expect(client.commitFiles({ branch: 'main', message: 'x', files: [] })).rejects.toThrow(
      /default branch/,
    );
    const pr = await client.openDraftPullRequest({
      title: 'Fix',
      body: 'b',
      head: 'tend/fix-1',
      base: 'main',
    });
    const issue = await client.createIssue({ title: 'New', body: 'b', labels: [] });
    expect(pr.number).toBe(2);
    expect(issue.number).toBe(3);
    expect(listLocalGitHubItems(db).map((i) => [i.number, i.type, i.draft])).toEqual([
      [3, 'issue', false],
      [2, 'pull', true],
      [1, 'issue', false],
    ]);
  });
});
