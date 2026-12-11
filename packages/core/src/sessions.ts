// SPDX-License-Identifier: MPL-2.0
//
// Maintainer sessions. The cookie is signed (see apps/web/lib/session.ts), and the session
// must also exist here and not be ended. That makes signing out real: the old cookie stops
// working at once, instead of staying valid until it expires.

import { statement } from './db/statements';
import { randomBytes } from 'node:crypto';
import type { Db } from './db/database';
import { appendAudit } from './store';

interface SessionRow {
  id: string;
  expires_at: number;
  ended_at: string | null;
}

/** Record a new session and return its id. Expired sessions are cleaned up on the way. */
export function startMaintainerSession(db: Db, expiresAt: number, now = Date.now()): string {
  const id = randomBytes(18).toString('base64url');
  db.transaction(() => {
    statement(db, 'DELETE FROM maintainer_sessions WHERE expires_at < ?').run(now);
    statement(
      db,
      'INSERT INTO maintainer_sessions (id, created_at, expires_at) VALUES (?, ?, ?)',
    ).run(id, new Date(now).toISOString(), expiresAt);
    // Only a short prefix goes in the audit log: enough to match start and end, not enough
    // to rebuild a cookie (which also needs the signing secret).
    appendAudit(db, 'maintainer', 'session.started', `session:${id.slice(0, 8)}`, {});
  }).immediate();
  return id;
}

/** True when the session exists, has not ended, and has not expired. */
export function isMaintainerSessionActive(db: Db, id: string, now = Date.now()): boolean {
  const row = statement(db, 'SELECT * FROM maintainer_sessions WHERE id = ?').get(id) as
    SessionRow | undefined;
  return Boolean(row && row.ended_at === null && row.expires_at >= now);
}

/** End one session (sign out). Ending an unknown or already ended session does nothing. */
export function endMaintainerSession(db: Db, id: string): void {
  db.transaction(() => {
    const changed = db
      .prepare('UPDATE maintainer_sessions SET ended_at = ? WHERE id = ? AND ended_at IS NULL')
      .run(new Date().toISOString(), id).changes;
    if (changed > 0) {
      appendAudit(db, 'maintainer', 'session.ended', `session:${id.slice(0, 8)}`, {});
    }
  }).immediate();
}
