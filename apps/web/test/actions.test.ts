// SPDX-License-Identifier: MPL-2.0
//
// The approval queue must not be usable without signing in. These tests call the real server
// actions with Next.js replaced by small fakes, and check that an anonymous or forged caller
// changes nothing.

import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createReport,
  getAction,
  getReport,
  listAuditEvents,
  openDatabase,
  saveTriageResult,
  type Db,
} from '@tend/core';
import { createSessionToken } from '../lib/session';

const state = vi.hoisted(() => ({
  db: undefined as unknown as Db,
  cookie: undefined as string | undefined,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.cookie ? { name, value: state.cookie } : undefined),
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect to ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/server', () => ({ getDb: async () => state.db }));

const SECRET = 'a-test-secret-that-is-long-enough';
process.env.TEND_SESSION_SECRET = SECRET;

const { decideAction, rejectWholeReport, retryReportTriage, saveActionEdit } =
  await import('../app/actions');

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

function seed() {
  state.db = openDatabase(':memory:');
  const report = createReport(state.db, { text: 'The list is in the wrong order.' });
  const [issue] = saveTriageResult(state.db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.9,
      summary: 'Wrong order',
      missingInfoQuestions: [],
    },
    detectedLanguage: 'en',
    status: 'triaged',
    actions: [{ kind: 'create_issue', payload: { title: 'Wrong order', body: 'x', labels: [] } }],
  });
  const fresh = createReport(state.db, { text: 'Still waiting for triage here.' });
  return { report, issue: issue!, fresh };
}

const maintainerEvents = () =>
  listAuditEvents(state.db).filter((event) => event.actor === 'maintainer');

describe('approval queue without a valid session', () => {
  beforeEach(() => {
    state.cookie = undefined;
  });

  for (const [label, cookie] of [
    ['no cookie', undefined],
    ['a forged cookie', `${Date.now() + 3600_000}.forged-signature`],
    ['a cookie signed with another secret', createSessionToken('another-secret-of-enough-length')],
    ['an expired cookie', createSessionToken(SECRET, Date.now() - 13 * 3600_000)],
  ] as const) {
    it(`refuses every change with ${label}`, async () => {
      const { report, issue, fresh } = seed();
      state.cookie = cookie;

      await expect(
        decideAction(null, form({ actionId: issue.id, decision: 'approve' })),
      ).rejects.toThrow('Only a signed-in maintainer');
      await expect(
        saveActionEdit(null, form({ actionId: issue.id, title: 'Changed by a stranger' })),
      ).rejects.toThrow('Only a signed-in maintainer');
      await expect(rejectWholeReport(form({ reportId: report.id }))).rejects.toThrow(
        'Only a signed-in maintainer',
      );
      await expect(retryReportTriage(form({ reportId: fresh.id }))).rejects.toThrow(
        'Only a signed-in maintainer',
      );

      const after = getAction(state.db, issue.id)!;
      expect(after.status).toBe('pending');
      expect(after.editedPayload).toBeUndefined();
      expect(getReport(state.db, report.id)!.status).toBe('triaged');
      expect(maintainerEvents()).toEqual([]);
    });
  }
});

describe('approval queue with a valid session', () => {
  it('lets the maintainer edit and approve, and records both', async () => {
    const { issue } = seed();
    state.cookie = createSessionToken(SECRET);

    expect(
      await saveActionEdit(
        null,
        form({ actionId: issue.id, title: 'Events in wrong order', body: 'x', labels: 'bug' }),
      ),
    ).toEqual({ saved: true });
    expect(await decideAction(null, form({ actionId: issue.id, decision: 'approve' }))).toEqual({});

    const after = getAction(state.db, issue.id)!;
    expect(after.status).toBe('approved');
    // The audit log lists newest first.
    expect(maintainerEvents().map((event) => event.event)).toEqual([
      'action.approved',
      'action.edited',
    ]);
  });
});

describe('server actions file', () => {
  it('checks the session first in every action except the public ones', () => {
    // A new server action added later must not forget the check.
    const source = fs.readFileSync(path.join(import.meta.dirname, '../app/actions.ts'), 'utf8');
    const publicActions = new Set(['submitReport', 'login', 'logout']);
    // Only `export async function` is used, so the pattern below sees every action.
    expect(source).not.toMatch(/export\s+(const|let|var|default|\{)/);
    const exported = [...source.matchAll(/export async function (\w+)\([^)]*\)[^{]*\{\n(.*)\n/g)];
    expect(exported.length).toBeGreaterThanOrEqual(7);
    // Every `export async function` must have matched, including any with type parameters.
    expect(exported).toHaveLength(source.match(/export async function/g)!.length);
    for (const [, name, firstLine] of exported) {
      if (publicActions.has(name!)) continue;
      expect(firstLine!.trim(), `${name} must start with requireMaintainer()`).toBe(
        'await requireMaintainer();',
      );
    }
  });

  it('are all in app/actions.ts', () => {
    // A "use server" file elsewhere would escape the check above.
    const root = path.join(import.meta.dirname, '..');
    const found: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.next', 'test'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (
          /\.[cm]?[jt]sx?$/.test(entry.name) &&
          /['"]use server['"]/.test(fs.readFileSync(full, 'utf8'))
        ) {
          found.push(path.relative(root, full).split(path.sep).join('/'));
        }
      }
    };
    walk(root);
    expect(found).toEqual(['app/actions.ts']);
  });
});
