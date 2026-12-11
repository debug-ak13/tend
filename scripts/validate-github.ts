// SPDX-License-Identifier: MPL-2.0
//
// Check Tend's GitHub client against the real GitHub API, with your own token and demo
// repository. This is the procedure for external validation X1 (docs/completion).
//
//   npm run validate:github              # read-only: nothing is created
//   npm run validate:github -- --write   # also creates 1 issue, 1 branch, 1 commit, 1 draft PR
//
// Needs TEND_GITHUB_TOKEN and TEND_TARGET_REPO (owner/name) in the environment or in .env.
// The token should be a fine-grained token for that one repository with:
// - Contents: read and write;
// - Issues: read and write;
// - Pull requests: read and write.
// Tend never deletes anything, so after --write you close the issue and the pull request
// and delete the branch yourself; the script prints their addresses.

import {
  GitHubGuardError,
  GuardedGitHubClient,
  loadEnvFile,
  OctokitGitHubClient,
  type GitHubClient,
} from '@tend/core';

loadEnvFile();
const token = process.env.TEND_GITHUB_TOKEN;
const repo = process.env.TEND_TARGET_REPO;
const write = process.argv.includes('--write');

if (!token || !repo) {
  console.error(
    'Set TEND_GITHUB_TOKEN and TEND_TARGET_REPO (owner/name) first. Nothing was checked.',
  );
  process.exit(2);
}

const apiUrl = process.env.TEND_GITHUB_API_URL || undefined;
const github: GitHubClient = new GuardedGitHubClient(
  new OctokitGitHubClient(repo, token, apiUrl ? { baseUrl: apiUrl } : {}),
  repo,
);
const results: { step: string; ok: boolean; detail: string }[] = [];

async function step(name: string, run: () => Promise<string>): Promise<boolean> {
  const started = Date.now();
  try {
    const detail = await run();
    results.push({ step: name, ok: true, detail });
    console.log(`PASS  ${name} (${Date.now() - started} ms): ${detail}`);
    return true;
  } catch (err) {
    results.push({ step: name, ok: false, detail: (err as Error).message });
    console.log(`FAIL  ${name}: ${(err as Error).message}`);
    return false;
  }
}

/** A step that must be refused by Tend's guards before anything is sent. */
async function refused(name: string, run: () => Promise<unknown>): Promise<void> {
  await step(name, async () => {
    try {
      await run();
    } catch (err) {
      if (err instanceof GitHubGuardError) {
        return `refused as expected: ${(err as Error).message}`;
      }
      throw new Error(`failed, but not because the guard refused it: ${(err as Error).message}`, {
        cause: err,
      });
    }
    throw new Error('was NOT refused');
  });
}

console.log(
  `Checking ${repo} at ${apiUrl ?? 'https://api.github.com'} (${write ? 'read and write' : 'read-only'})`,
);
if (apiUrl)
  console.log('Note: not github.com. A run against a simulator is not a real validation.');
console.log('');

let base = '';
await step('read the default branch', async () => {
  base = await github.getDefaultBranch();
  return base;
});
await step('list open issues (all pages)', async () => {
  const issues = await github.listOpenIssues();
  return `${issues.length} open issue(s)`;
});
let firstFile: string | undefined;
await step('list files on the default branch', async () => {
  const files = await github.listFiles(base);
  firstFile = files[0];
  return `${files.length} file(s)`;
});
await step('read a file', async () => {
  if (!firstFile) return 'repository has no files; skipped';
  const content = await github.readFile(firstFile, base);
  if (content === null) throw new Error(`${firstFile} could not be read`);
  return `${firstFile}, ${content.length} characters`;
});

// The guards must refuse these without calling GitHub.
await refused('refuse a commit to the default branch', () =>
  github.commitFiles({ branch: base, message: 'x', files: [{ path: 'x.txt', content: 'x' }] }),
);
await refused('refuse an edit under .github/', () =>
  github.commitFiles({
    branch: 'tend/never',
    message: 'x',
    files: [{ path: '.github/workflows/x.yml', content: 'x' }],
  }),
);

if (write) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const branch = `tend/validate-${stamp}`.toLowerCase();
  await step('create an issue', async () => {
    const issue = await github.createIssue({
      title: `Tend validation run ${stamp}`,
      body: 'Created by `npm run validate:github -- --write`. Safe to close.',
      labels: [],
    });
    return `#${issue.number} ${issue.url}`;
  });
  const branched = await step('create a branch', async () => {
    await github.createBranch(branch, base);
    return branch;
  });
  const committed =
    branched &&
    (await step('commit one new file to that branch', async () => {
      await github.commitFiles({
        branch,
        message: 'Tend validation commit',
        files: [{ path: `tend-validation-${stamp}.txt`, content: `Tend validation ${stamp}\n` }],
      });
      return `tend-validation-${stamp}.txt`;
    }));
  if (committed) {
    await step('open a draft pull request', async () => {
      const pr = await github.openDraftPullRequest({
        title: `Tend validation run ${stamp}`,
        body: 'Created by `npm run validate:github -- --write`. Close it and delete the branch.',
        head: branch,
        base,
      });
      return `#${pr.number} ${pr.url} (draft)`;
    });
  }
  console.log(
    `\nClean up by hand: close the issue and the pull request, and delete branch ${branch}.`,
  );
}

const failed = results.filter((r) => !r.ok).length;
console.log(
  `\n${failed === 0 ? 'ALL PASSED' : `${failed} FAILED`}: ${results.length} step(s), ` +
    `${new Date().toISOString()}, repo ${repo}` +
    (apiUrl ? ` at ${apiUrl} (NOT github.com)` : ' on github.com'),
);
process.exitCode = failed === 0 ? 0 : 1;
