// SPDX-License-Identifier: MPL-2.0
//
// Wiring: build the database, language model and GitHub client from the environment.
// Used by the worker and the web app.

import { readConfig, loadEnvFile, type TendConfig } from './config';
import { databasePath, openDatabase, type Db } from './db/database';
import { LocalGitHubClient } from './github/local';
import type { GitHubClient } from './github/types';
import { createProviderFromEnv } from './llm/providers';
import type { LLMProvider } from './types';

export function openDatabaseFromEnv(): { db: Db; config: TendConfig } {
  loadEnvFile();
  const config = readConfig();
  return { db: openDatabase(databasePath(config.dataDir)), config };
}

export function createGitHubClient(db: Db, config: TendConfig): GitHubClient {
  if (config.githubMode === 'github') {
    throw new Error('TEND_GITHUB_MODE=github is not available yet.');
  }
  return new LocalGitHubClient(db, config.localRepoDir, config.targetRepo);
}

export interface Runtime {
  db: Db;
  config: TendConfig;
  llm: LLMProvider;
  github: GitHubClient;
}

export function createRuntimeFromEnv(): Runtime {
  const { db, config } = openDatabaseFromEnv();
  return { db, config, llm: createProviderFromEnv(), github: createGitHubClient(db, config) };
}
