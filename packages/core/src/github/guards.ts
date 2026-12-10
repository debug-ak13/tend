// SPDX-License-Identifier: MPL-2.0
//
// Hard safety rules for anything that writes to a repository. These wrap every GitHub
// client Tend uses, in addition to the checks inside each client.
//
// - Only the one configured repository.
// - Never write to the default branch; new branches must start with "tend/".
// - Pull requests are always drafts.
// - Never touch CI configuration (.github/), so a proposed change cannot rewrite the
//   workflows themselves. This does not stop CI from running the changed code: existing
//   workflows still run the branch's own scripts and tests. The real protection is that a
//   maintainer reads the diff before approving, and that the PR is a draft.
// There is no merge, close or delete operation to guard: the interface does not have one.

import type { CreatedItem, FileChange, GitHubClient } from './types';
import { GitHubGuardError } from './types';

const REPO_PATTERN = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const BRANCH_PATTERN = /^tend\/[a-z0-9][a-z0-9-]{0,60}$/;

export function assertRepoName(repo: string): void {
  if (!REPO_PATTERN.test(repo)) {
    throw new GitHubGuardError(`"${repo}" is not a repository name of the form owner/name.`);
  }
}

/** File paths Tend may write: relative, inside the repo, not CI or git configuration. */
export function assertWritablePath(filePath: string): void {
  const normalised = filePath.replace(/\\/g, '/');
  if (
    normalised.startsWith('/') ||
    normalised.split('/').some((part) => part === '..' || part === '.' || part === '') ||
    /^\.github(\/|$)/i.test(normalised) ||
    /^\.git(\/|$)/i.test(normalised)
  ) {
    throw new GitHubGuardError(`Tend may not write to "${filePath}".`);
  }
}

export class GuardedGitHubClient implements GitHubClient {
  private defaultBranch?: string;

  constructor(
    private readonly inner: GitHubClient,
    readonly repo: string,
  ) {
    assertRepoName(repo);
    if (inner.repo.toLowerCase() !== repo.toLowerCase()) {
      throw new GitHubGuardError(
        `This client points at "${inner.repo}" but Tend is only allowed to use "${repo}".`,
      );
    }
  }

  private async assertNotDefault(branch: string): Promise<void> {
    this.defaultBranch ??= await this.inner.getDefaultBranch();
    if (branch === this.defaultBranch || branch === `refs/heads/${this.defaultBranch}`) {
      throw new GitHubGuardError(`Tend never writes to the default branch ("${branch}").`);
    }
    if (!BRANCH_PATTERN.test(branch)) {
      throw new GitHubGuardError(
        `Tend only writes to its own branches ("tend/..."), not "${branch}".`,
      );
    }
  }

  listOpenIssues() {
    return this.inner.listOpenIssues();
  }
  getDefaultBranch() {
    return this.inner.getDefaultBranch();
  }
  listFiles(ref: string) {
    return this.inner.listFiles(ref);
  }
  readFile(path: string, ref: string) {
    return this.inner.readFile(path, ref);
  }
  createIssue(input: { title: string; body: string; labels: string[] }): Promise<CreatedItem> {
    return this.inner.createIssue(input);
  }
  async createBranch(name: string, fromBranch: string): Promise<void> {
    await this.assertNotDefault(name);
    return this.inner.createBranch(name, fromBranch);
  }
  async commitFiles(input: { branch: string; message: string; files: FileChange[] }) {
    await this.assertNotDefault(input.branch);
    for (const file of input.files) assertWritablePath(file.path);
    return this.inner.commitFiles(input);
  }
  async openDraftPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<CreatedItem> {
    await this.assertNotDefault(input.head);
    return this.inner.openDraftPullRequest(input);
  }
}
