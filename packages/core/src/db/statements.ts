// SPDX-License-Identifier: MPL-2.0
//
// Prepared statements, reused per database connection.
//
// Preparing a statement compiles it in SQLite's native memory, which JavaScript's garbage
// collector does not see. Preparing the same SQL on every call made a long-running process
// hold hundreds of megabytes until a collection happened to run (measured with
// `npm run bench`). Keeping one statement per SQL text avoids that and saves the compile time.

import type Database from 'better-sqlite3';

const MAX_PER_DB = 256;
const caches = new WeakMap<Database.Database, Map<string, Database.Statement>>();

export function statement(db: Database.Database, sql: string): Database.Statement {
  let cache = caches.get(db);
  if (!cache) {
    cache = new Map();
    caches.set(db, cache);
  }
  let stmt = cache.get(sql);
  if (stmt) return stmt;
  stmt = db.prepare(sql);
  cache.set(sql, stmt);
  // SQL built with a variable number of `?` (IN lists) can make many texts; keep the
  // cache bounded by dropping the oldest entry.
  if (cache.size > MAX_PER_DB) cache.delete(cache.keys().next().value!);
  return stmt;
}
