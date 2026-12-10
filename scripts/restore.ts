// SPDX-License-Identifier: MPL-2.0
//
// Replace Tend's database with a backup. STOP the web app and the worker first.
// The current database is kept beside it as tend.sqlite.before-restore-<time>; nothing is
// deleted. See docs/OPERATIONS.md.
//
//   npm run restore -- path/to/backup.sqlite

import { databasePath, loadEnvFile, readConfig, restoreDatabase } from '@tend/core';

const backup = process.argv[2];
if (!backup) {
  console.error('Usage: npm run restore -- <backup file>');
  process.exit(1);
}
loadEnvFile();
const target = databasePath(readConfig().dataDir);
try {
  const kept = await restoreDatabase(backup, target);
  console.log(`Restored ${backup} to ${target}.`);
  if (kept) console.log(`The previous database was kept as ${kept}.`);
} catch (err) {
  console.error(`Restore failed: ${(err as Error).message}`);
  console.error(
    `If the current database was already moved aside, it is ${target}.before-restore-<time>.`,
  );
  process.exitCode = 1;
}
