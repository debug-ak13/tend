// SPDX-License-Identifier: MPL-2.0
//
// The GitHub operations Tend needs, and nothing more. There is deliberately no method to
// merge, close, delete or push to the default branch.

export interface IssueSummary {
  number: number;
  title: string;
  body: string;
  url: string;
}

export interface CreatedItem {
  number: number;
  url: string;
}

export interface FileChange {
  path: string;
  content: string;
}

export interface GitHubClient {
  /** "owner/name" of the one repository this client may touch. */
  readonly repo: string;
  listOpenIssues(): Promise<IssueSummary[]>;
  getDefaultBranch(): Promise<string>;
  /** All file paths on a branch, relative to the repository root. */
  listFiles(ref: string): Promise<string[]>;
  /** File content as text, or null if the file does not exist on that branch. */
  readFile(path: string, ref: string): Promise<string | null>;
  createIssue(input: { title: string; body: string; labels: string[] }): Promise<CreatedItem>;
  /** Create a new branch from the tip of `fromBranch`. */
  createBranch(name: string, fromBranch: string): Promise<void>;
  /** Commit file contents to a (non-default) branch as one commit. */
  commitFiles(input: { branch: string; message: string; files: FileChange[] }): Promise<void>;
  openDraftPullRequest(input: {
    title: string;
    body: string;
    head: string;
    base: string;
  }): Promise<CreatedItem>;
}

export class GitHubGuardError extends Error {}
