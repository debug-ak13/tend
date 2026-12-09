// SPDX-License-Identifier: MPL-2.0
//
// Server-side access to Tend's database. The web app never calls the language model or
// GitHub: it only reads and writes the database. The worker does the rest.

import 'server-only';
import { connection } from 'next/server';
import { openDatabaseFromEnv, type Db, type TendConfig } from '@tend/core';

const globalForTend = globalThis as unknown as { tend?: { db: Db; config: TendConfig } };

function instance() {
  globalForTend.tend ??= openDatabaseFromEnv();
  return globalForTend.tend;
}

/** The database, for a request. Marks the page as dynamic (always fresh data). */
export async function getDb(): Promise<Db> {
  await connection();
  return instance().db;
}

export async function getConfig(): Promise<TendConfig> {
  await connection();
  return instance().config;
}
