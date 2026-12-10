// SPDX-License-Identifier: MPL-2.0
//
// Copy Tend's database while it is running. The web app and worker can stay up.
//
//   npm run backup                      # writes <data dir>/backups/tend-<time>.sqlite
//   npm run backup -- path/to/file.sqlite
//
// With Docker: docker compose exec web npm run backup

import path from 'node:path';
import { backupDatabase, openDatabaseFromEnv } from '@tend/core';

const { db, config } = openDatabaseFromEnv();
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const destination = path.resolve(
  process.argv[2] ?? path.join(config.dataDir, 'backups', `tend-${stamp}.sqlite`),
);
try {
  await backupDatabase(db, destination);
  console.log(`Backup written and checked: ${destination}`);
} catch (err) {
  console.error(`Backup failed: ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  db.close();
}
