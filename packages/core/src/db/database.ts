// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { migrations, type Migration } from './migrations';

export type Db = Database.Database;

/**
 * Open (or create) the SQLite database and bring its schema up to date.
 * Pass ':memory:' for tests.
 */
export function openDatabase(file: string): Db {
  if (file !== ':memory:') {
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }
  const db = new Database(file);
  // WAL lets the web app read while the worker writes.
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

/**
 * Apply every migration that has not run yet. The web app and the worker both call this when
 * they open the database, possibly at the same moment on a new database. Each migration
 * therefore takes the write lock first and only then checks whether it already ran, so a
 * process that lost the race skips it instead of failing with "table already exists".
 */
export function migrate(db: Db, list: Iterable<Migration> = migrations): void {
  db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL)',
  );
  const isApplied = db.prepare('SELECT 1 FROM schema_migrations WHERE version = ?');
  for (const migration of list) {
    db.transaction(() => {
      if (isApplied.get(migration.version)) return;
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)').run(
        migration.version,
        new Date().toISOString(),
      );
    }).immediate();
  }
}

/** Throw unless `file` is a readable, intact Tend database. */
function assertIntactTendDatabase(file: string): void {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const check = db.pragma('integrity_check', { simple: true });
    if (check !== 'ok') throw new Error(`${file} failed SQLite's integrity check: ${check}`);
    const hasSchema = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
      .get();
    if (!hasSchema) throw new Error(`${file} is not a Tend database.`);
  } finally {
    db.close();
  }
}

/**
 * Copy the database to `destination` while it is in use (SQLite's online backup, so the web
 * app and worker can keep running), then check the copy. Never overwrites a file.
 */
export async function backupDatabase(db: Db, destination: string): Promise<void> {
  if (fs.existsSync(destination)) {
    throw new Error(`${destination} already exists; choose another name.`);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  await db.backup(destination);
  // The copy inherits WAL mode, which would leave -wal and -shm files beside it whenever it is
  // opened. Switch it to a plain single file, so the backup is exactly one file to copy away.
  const copy = new Database(destination, { fileMustExist: true });
  copy.pragma('journal_mode = DELETE');
  copy.close();
  assertIntactTendDatabase(destination);
}

/**
 * Replace the database at `target` with a backup. Run this only while the web app and the
 * worker are stopped. Nothing is deleted: the current database is first checkpointed and kept
 * next to it as `<target>.before-restore-<time>`. Resolves to that path, or undefined if there
 * was no database yet. Schema migrations newer than the backup run on the next start.
 */
export async function restoreDatabase(
  backupFile: string,
  target: string,
): Promise<string | undefined> {
  assertIntactTendDatabase(backupFile);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const keptName = `${target}.before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  let kept: string | undefined;
  if (fs.existsSync(target)) {
    // Fold the write-ahead log into the main file, so the kept copy is complete.
    const current = new Database(target, { fileMustExist: true });
    current.pragma('wal_checkpoint(TRUNCATE)');
    current.close();
    fs.renameSync(target, keptName);
    kept = keptName;
  }
  // A -wal file left next to the restored database would be replayed onto it, so move any
  // that remain out of the way (beside the kept copy, where they belong).
  for (const suffix of ['-wal', '-shm']) {
    if (fs.existsSync(target + suffix)) fs.renameSync(target + suffix, keptName + suffix);
  }
  // Copy through SQLite rather than as a file: a backup that still has its own -wal file
  // (for example an earlier "before-restore" copy) is then restored complete.
  const temporary = `${target}.restoring`;
  fs.rmSync(temporary, { force: true });
  const source = new Database(backupFile, { readonly: true, fileMustExist: true });
  try {
    await source.backup(temporary);
  } finally {
    source.close();
  }
  const restored = new Database(temporary);
  restored.pragma('journal_mode = DELETE');
  restored.close();
  fs.renameSync(temporary, target);
  return kept;
}

/** Where the database file lives: `<data dir>/tend.sqlite`. */
export function databasePath(dataDir: string): string {
  return path.join(dataDir, 'tend.sqlite');
}
