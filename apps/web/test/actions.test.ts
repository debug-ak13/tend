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
  approveAction,
  getAction,
  getReport,
  isMaintainerSessionActive,
  listAuditEvents,
  markActionFailed,
  claimApprovedAction,
  openDatabase,
  saveTriageResult,
  startMaintainerSession,
  type Db,
} from '@tend/core';
import { createSessionToken, passwordFingerprint, sessionExpiry } from '../lib/session';

const state = vi.hoisted(() => ({
  db: undefined as unknown as Db,
  cookie: undefined as string | undefined,
  cookieOptions: undefined as Record<string, unknown> | undefined,
  origin: undefined as string | undefined,
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (state.cookie ? { name, value: state.cookie } : undefined),
    set: (_name: string, value: string, options?: Record<string, unknown>) => {
      state.cookie = value;
      state.cookieOptions = options;
    },
    delete: () => {
      state.cookie = undefined;
    },
  }),
  headers: async () => new Headers(state.origin ? { origin: state.origin } : {}),
}));
vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    throw new Error(`redirect to ${url}`);
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('@/lib/server', () => ({ getDb: async () => state.db }));

const SECRET = 'a-test-secret-that-is-long-enough';
const PASSWORD = 'a test password';
process.env.TEND_SESSION_SECRET = SECRET;
process.env.TEND_ADMIN_PASSWORD = PASSWORD;

const {
  decideAction,
  login,
  logout,
  rejectWholeReport,
  retryAction,
  retryReportTriage,
  saveActionEdit,
} = await import('../app/actions');

/** A cookie for a session that really exists in the database, as sign-in would make. */
function validCookie(now = Date.now()) {
  const expires = sessionExpiry(now);
  const id = startMaintainerSession(state.db, expires, now);
  return createSessionToken(SECRET, id, expires, passwordFingerprint(PASSWORD));
}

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

// Session events are left out: making a test cookie starts a session, which is audited.
const maintainerEvents = () =>
  listAuditEvents(state.db).filter(
    (event) => event.actor === 'maintainer' && !event.event.startsWith('session.'),
  );

describe('approval queue without a valid session', () => {
  beforeEach(() => {
    state.cookie = undefined;
  });

  for (const [label, makeCookie] of [
    ['no cookie', () => undefined],
    ['a forged cookie', () => `${'f'.repeat(24)}.${Date.now() + 3600_000}.forged-signature`],
    [
      'a cookie signed with another secret',
      () => {
        const expires = sessionExpiry();
        const id = startMaintainerSession(state.db, expires);
        return createSessionToken(
          'another-secret-of-enough-length',
          id,
          expires,
          passwordFingerprint(PASSWORD),
        );
      },
    ],
    ['an expired cookie', () => validCookie(Date.now() - 13 * 3600_000)],
    [
      'a cookie for a session that does not exist',
      () =>
        createSessionToken(SECRET, 'n'.repeat(24), sessionExpiry(), passwordFingerprint(PASSWORD)),
    ],
    [
      'a cookie made before the password changed',
      () => {
        const expires = sessionExpiry();
        const id = startMaintainerSession(state.db, expires);
        return createSessionToken(SECRET, id, expires, passwordFingerprint('the old password'));
      },
    ],
  ] as const) {
    it(`refuses every change with ${label}`, async () => {
      const { report, issue, fresh } = seed();
      state.cookie = makeCookie();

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
      await expect(retryAction(form({ actionId: issue.id }))).rejects.toThrow(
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
    state.cookie = validCookie();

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

describe('signing in and out', () => {
  it('signing out ends the session on the server, so a copied cookie stops working', async () => {
    const { issue } = seed();
    state.cookie = undefined;
    await expect(login(null, form({ password: PASSWORD }))).rejects.toThrow(
      'redirect to /dashboard',
    );
    const copied = state.cookie!;
    expect(copied).toBeTruthy();
    // Not readable by scripts, not sent on cross-site posts, 12 hours. Secure only over HTTPS,
    // and this request came over plain HTTP.
    expect(state.cookieOptions).toMatchObject({
      httpOnly: true,
      sameSite: 'lax',
      secure: false,
      maxAge: 12 * 3600,
    });
    expect(await decideAction(null, form({ actionId: issue.id, decision: 'reject' }))).toEqual({});

    await expect(logout()).rejects.toThrow('redirect to /dashboard/login');
    expect(state.cookie).toBeUndefined();
    const id = copied.split('.')[0]!;
    expect(isMaintainerSessionActive(state.db, id)).toBe(false);

    // Someone who kept a copy of the cookie is refused.
    const { issue: other } = seed();
    startMaintainerSession(state.db, sessionExpiry()); // an unrelated session stays open
    state.cookie = copied;
    await expect(
      decideAction(null, form({ actionId: other.id, decision: 'approve' })),
    ).rejects.toThrow('Only a signed-in maintainer');
  });

  it('marks the cookie Secure when the page was loaded over HTTPS', async () => {
    seed();
    state.origin = 'https://tend.example.org';
    try {
      await expect(login(null, form({ password: PASSWORD }))).rejects.toThrow(
        'redirect to /dashboard',
      );
      expect(state.cookieOptions).toMatchObject({ secure: true, httpOnly: true });
    } finally {
      state.origin = undefined;
    }
  });

  it('a wrong password starts no session', async () => {
    seed();
    state.cookie = undefined;
    expect(await login(null, form({ password: 'wrong' }))).toBe('That password is not right.');
    expect(state.cookie).toBeUndefined();
    expect(listAuditEvents(state.db).some((e) => e.event === 'session.started')).toBe(false);
  });
});

describe('retrying a failed action from the dashboard', () => {
  it('a maintainer can send a failed action back to the worker', async () => {
    const { issue } = seed();
    state.cookie = validCookie();
    approveAction(state.db, issue.id, 'maintainer');
    claimApprovedAction(state.db);
    markActionFailed(state.db, issue.id, 'GitHub answered 502');

    await retryAction(form({ actionId: issue.id }));
    expect(getAction(state.db, issue.id)!.status).toBe('approved');
    expect(maintainerEvents()[0]!.event).toBe('action.retry_requested');
  });
});
