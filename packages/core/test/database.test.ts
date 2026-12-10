// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import {
  backupDatabase,
  databasePath,
  migrate,
  openDatabase,
  restoreDatabase,
  type Db,
} from '../src/db/database';
import { migrations } from '../src/db/migrations';
import { createReport, listReports } from '../src/store';

const open: Db[] = [];
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tend-db-'));
  dirs.push(dir);
  return dir;
}

function track(db: Db): Db {
  open.push(db);
  return db;
}

afterEach(() => {
  for (const db of open.splice(0)) if (db.open) db.close();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('migrate', () => {
  it('skips a migration another process applied after this one started', () => {
    // The web app and the worker can open a new database at the same moment. Simulate the
    // interleaving deterministically: the worker migrates after the web app started but before
    // the web app reaches its first migration. (The lock itself is SQLite's and not re-tested.)
    const file = path.join(tempDir(), 'tend.sqlite');
    const web = track(new Database(file));
    const worker = track(new Database(file));
    function* racing() {
      migrate(worker);
      yield* migrations;
    }
    expect(() => migrate(web, racing())).not.toThrow();
    const versions = web.prepare('SELECT version FROM schema_migrations').all();
    expect(versions).toHaveLength(migrations.length);
  });
});

describe('backup and restore', () => {
  it('backs up a database in use, and restores it while keeping the current one', async () => {
    const dir = tempDir();
    const file = databasePath(dir);
    const db = track(openDatabase(file));
    createReport(db, { text: 'Before the backup' });

    const backup = path.join(dir, 'backups', 'one.sqlite');
    await backupDatabase(db, backup);
    await expect(backupDatabase(db, backup)).rejects.toThrow(/already exists/);
    // One self-contained file: no write-ahead log beside it.
    expect(fs.readdirSync(path.dirname(backup))).toEqual(['one.sqlite']);

    createReport(db, { text: 'After the backup' });
    db.close();

    const kept = await restoreDatabase(backup, file);
    expect(kept && fs.existsSync(kept)).toBe(true);

    const restored = track(openDatabase(file));
    expect(listReports(restored).map((r) => r.text)).toEqual(['Before the backup']);
    const previous = track(openDatabase(kept!));
    expect(listReports(previous)).toHaveLength(2);
  });

  it("restores changes still in the backup's write-ahead log, onto a new server", async () => {
    // For example restoring an earlier "before-restore" copy, whose -wal file was kept.
    const source = path.join(tempDir(), 'old.sqlite');
    const db = track(openDatabase(source));
    db.pragma('wal_autocheckpoint = 0');
    createReport(db, { text: 'Only in the write-ahead log' });
    expect(fs.statSync(`${source}-wal`).size).toBeGreaterThan(0);

    // The data folder does not exist yet, as on a fresh install.
    const target = databasePath(path.join(tempDir(), 'new', 'data'));
    expect(await restoreDatabase(source, target)).toBeUndefined();
    const restored = track(openDatabase(target));
    expect(listReports(restored).map((r) => r.text)).toEqual(['Only in the write-ahead log']);
  });

  it('refuses to restore a file that is not a Tend database', async () => {
    const dir = tempDir();
    const bogus = path.join(dir, 'bogus.sqlite');
    fs.writeFileSync(bogus, 'not a database');
    const target = databasePath(dir);
    await expect(restoreDatabase(bogus, target)).rejects.toThrow();
    expect(fs.existsSync(target)).toBe(false);
  });
});
