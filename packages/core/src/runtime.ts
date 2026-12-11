// SPDX-License-Identifier: MPL-2.0
//
// Wiring: build the database, language model and GitHub client from the environment.
// Used by the worker and the web app.

import { readConfig, loadEnvFile, type TendConfig } from './config';
import { databasePath, openDatabase, type Db } from './db/database';
import { createFixDrafter } from './fix/draft';
import { GuardedGitHubClient } from './github/guards';
import { LocalGitHubClient } from './github/local';
import { OctokitGitHubClient } from './github/octokit';
import type { GitHubClient } from './github/types';
import { createProviderFromEnv } from './llm/providers';
import type { FixDrafter } from './pipeline/triage';
import type { LLMProvider } from './types';

export function openDatabaseFromEnv(): { db: Db; config: TendConfig } {
  loadEnvFile();
  const config = readConfig();
  return { db: openDatabase(databasePath(config.dataDir)), config };
}

/** The GitHub client for the configured mode, always wrapped in the safety guards. */
export function createGitHubClient(db: Db, config: TendConfig): GitHubClient {
  if (config.githubMode === 'github') {
    if (!config.githubToken) {
      throw new Error('TEND_GITHUB_MODE=github needs TEND_GITHUB_TOKEN to be set.');
    }
    if (!process.env.TEND_TARGET_REPO) {
      throw new Error('TEND_GITHUB_MODE=github needs TEND_TARGET_REPO (owner/name) to be set.');
    }
    return new GuardedGitHubClient(
      new OctokitGitHubClient(
        config.targetRepo,
        config.githubToken,
        config.githubApiUrl ? { baseUrl: config.githubApiUrl } : {},
      ),
      config.targetRepo,
    );
  }
  return new GuardedGitHubClient(
    new LocalGitHubClient(db, config.localRepoDir, config.targetRepo),
    config.targetRepo,
  );
}

export interface Runtime {
  db: Db;
  config: TendConfig;
  llm: LLMProvider;
  github: GitHubClient;
  fixDrafter: FixDrafter;
}

export function createRuntimeFromEnv(log: (line: string) => void = () => {}): Runtime {
  const { db, config } = openDatabaseFromEnv();
  const llm = createProviderFromEnv(process.env, log);
  const github = createGitHubClient(db, config);
  return { db, config, llm, github, fixDrafter: createFixDrafter({ llm, github }) };
}
