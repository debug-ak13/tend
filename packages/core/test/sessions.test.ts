// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import {
  endMaintainerSession,
  isMaintainerSessionActive,
  startMaintainerSession,
} from '../src/sessions';
import { listAuditEvents } from '../src/store';
import { memoryDb } from './helpers';

describe('maintainer sessions', () => {
  it('is active until it ends or expires', () => {
    const db = memoryDb();
    const now = 1_000_000;
    const id = startMaintainerSession(db, now + 1000, now);
    expect(isMaintainerSessionActive(db, id, now)).toBe(true);
    expect(isMaintainerSessionActive(db, id, now + 1001)).toBe(false);
    endMaintainerSession(db, id);
    expect(isMaintainerSessionActive(db, id, now)).toBe(false);
    expect(isMaintainerSessionActive(db, 'unknown', now)).toBe(false);
  });

  it('audits start and end without the full id, and ending twice is harmless', () => {
    const db = memoryDb();
    const id = startMaintainerSession(db, Date.now() + 1000);
    endMaintainerSession(db, id);
    endMaintainerSession(db, id);
    const events = listAuditEvents(db);
    expect(events.map((e) => e.event)).toEqual(['session.ended', 'session.started']);
    for (const event of events) {
      expect(event.refId).toBe(`session:${id.slice(0, 8)}`);
      expect(JSON.stringify(event)).not.toContain(id);
    }
  });

  it('cleans up expired sessions when a new one starts', () => {
    const db = memoryDb();
    startMaintainerSession(db, 10, 0);
    startMaintainerSession(db, 5000, 100);
    const rows = db.prepare('SELECT COUNT(*) AS n FROM maintainer_sessions').get() as { n: number };
    expect(rows.n).toBe(1);
  });
});
