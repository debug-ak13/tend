// SPDX-License-Identifier: MPL-2.0
'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import {
  approveAction,
  createReport,
  editAction,
  endMaintainerSession,
  getAction,
  rejectAction,
  rejectReport,
  retryFailedAction,
  startMaintainerSession,
  retryTriage,
  type ActionKind,
} from '@tend/core';
import { MAINTAINER, requireMaintainer } from '@/lib/auth';
import {
  looksLikeBot,
  parseReportForm,
  RateLimiter,
  rateLimitKey,
  type ReportFormResult,
} from '@/lib/report-form';
import { getDb } from '@/lib/server';
import {
  createSessionToken,
  passwordFingerprint,
  passwordMatches,
  readSessionToken,
  SESSION_COOKIE,
  SESSION_HOURS,
  sessionExpiry,
  sessionSecret,
} from '@/lib/session';

// Per-connection limits only mean something behind a trusted proxy (see rateLimitKey).
// The global limits always apply, so spoofed headers cannot lift the ceiling.
const reportLimiter = new RateLimiter(5, 10 * 60_000);
const reportLimiterGlobal = new RateLimiter(60, 10 * 60_000);
const loginLimiter = new RateLimiter(10, 15 * 60_000);
const loginLimiterGlobal = new RateLimiter(30, 15 * 60_000);

async function clientKey(): Promise<string> {
  return rateLimitKey(await headers(), process.env.TEND_TRUST_PROXY === 'true');
}

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
};

// ---------------------------------------------------------------------------
// Public report form
// ---------------------------------------------------------------------------

export async function submitReport(
  _previous: ReportFormResult | null,
  data: FormData,
): Promise<ReportFormResult> {
  const result = parseReportForm(data);
  if (looksLikeBot(data)) redirect('/report/thanks');
  if (!result.ok) return result;
  const key = await clientKey();
  if (!reportLimiterGlobal.allow('all') || !reportLimiter.allow(key)) {
    return {
      ...result,
      ok: false,
      errors: { form: 'Too many reports from this connection. Please try again in a few minutes.' },
    };
  }
  createReport(await getDb(), {
    text: result.values.text,
    reporterName: result.values.name || undefined,
    reporterContact: result.values.contact || undefined,
  });
  redirect('/report/thanks');
}

// ---------------------------------------------------------------------------
// Maintainer sign-in
// ---------------------------------------------------------------------------

export async function login(_previous: string | null, data: FormData): Promise<string | null> {
  if (!process.env.TEND_ADMIN_PASSWORD) {
    return 'Sign-in is turned off: TEND_ADMIN_PASSWORD is not set on the server.';
  }
  const key = await clientKey();
  if (!loginLimiterGlobal.allow('all') || !loginLimiter.allow(key)) {
    return 'Too many attempts. Please wait 15 minutes.';
  }
  if (!passwordMatches(text(data, 'password'), process.env.TEND_ADMIN_PASSWORD)) {
    return 'That password is not right.';
  }
  const jar = await cookies();
  const expires = sessionExpiry();
  const id = startMaintainerSession(await getDb(), expires);
  const token = createSessionToken(
    sessionSecret(),
    id,
    expires,
    passwordFingerprint(process.env.TEND_ADMIN_PASSWORD),
  );
  // Mark the cookie Secure whenever the page was loaded over HTTPS (the browser's Origin
  // header says so, also behind a TLS proxy). On plain HTTP a Secure cookie would be dropped
  // by the browser and sign-in would silently fail.
  const origin = (await headers()).get('origin') ?? '';
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: origin.startsWith('https://'),
    path: '/',
    maxAge: SESSION_HOURS * 3600,
  });
  redirect('/dashboard');
}

export async function logout(): Promise<void> {
  const jar = await cookies();
  // End the session on the server too, so a copy of the cookie stops working.
  const claims = readSessionToken(
    jar.get(SESSION_COOKIE)?.value,
    sessionSecret(),
    passwordFingerprint(process.env.TEND_ADMIN_PASSWORD),
  );
  if (claims) endMaintainerSession(await getDb(), claims.id);
  jar.delete(SESSION_COOKIE);
  redirect('/dashboard/login');
}

// ---------------------------------------------------------------------------
// Approval queue. Every action checks the session itself.
// ---------------------------------------------------------------------------

function refreshReport(reportId: string) {
  revalidatePath(`/dashboard/reports/${reportId}`);
  revalidatePath('/dashboard');
}

function editedFields(kind: ActionKind, data: FormData): Record<string, unknown> {
  switch (kind) {
    case 'create_issue':
      return {
        title: text(data, 'title'),
        body: text(data, 'body'),
        labels: text(data, 'labels')
          .split(',')
          .map((label) => label.trim())
          .filter(Boolean),
      };
    case 'open_draft_pr':
      return { title: text(data, 'title'), body: text(data, 'body') };
    case 'reply_to_reporter':
      return { text: text(data, 'text') };
    case 'ask_followup':
      return {
        text: text(data, 'text'),
        questions: text(data, 'questions')
          .split('\n')
          .map((q) => q.trim())
          .filter(Boolean),
      };
  }
}

export interface ActionFormState {
  error?: string;
  saved?: boolean;
}

export async function saveActionEdit(
  _previous: ActionFormState | null,
  data: FormData,
): Promise<ActionFormState> {
  await requireMaintainer();
  const db = await getDb();
  const action = getAction(db, text(data, 'actionId'));
  if (!action) return { error: 'This action no longer exists.' };
  try {
    editAction(db, action.id, editedFields(action.kind, data), MAINTAINER);
  } catch (err) {
    return { error: `Not saved: ${(err as Error).message}` };
  }
  refreshReport(action.reportId);
  return { saved: true };
}

export async function decideAction(
  _previous: ActionFormState | null,
  data: FormData,
): Promise<ActionFormState> {
  await requireMaintainer();
  const db = await getDb();
  const action = getAction(db, text(data, 'actionId'));
  if (!action) return { error: 'This action no longer exists.' };
  try {
    if (text(data, 'decision') === 'approve') approveAction(db, action.id, MAINTAINER);
    else rejectAction(db, action.id, MAINTAINER, text(data, 'reason') || undefined);
  } catch (err) {
    return { error: (err as Error).message };
  }
  refreshReport(action.reportId);
  return {};
}

export async function rejectWholeReport(data: FormData): Promise<void> {
  await requireMaintainer();
  const reportId = text(data, 'reportId');
  rejectReport(await getDb(), reportId, MAINTAINER);
  refreshReport(reportId);
}

export async function retryReportTriage(data: FormData): Promise<void> {
  await requireMaintainer();
  const reportId = text(data, 'reportId');
  retryTriage(await getDb(), reportId, MAINTAINER);
  refreshReport(reportId);
}

export async function retryAction(data: FormData): Promise<void> {
  await requireMaintainer();
  const db = await getDb();
  const action = getAction(db, text(data, 'actionId'));
  if (!action) return;
  retryFailedAction(db, action.id, MAINTAINER);
  refreshReport(action.reportId);
}
