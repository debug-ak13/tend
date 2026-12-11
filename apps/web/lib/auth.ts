// SPDX-License-Identifier: MPL-2.0
import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { isMaintainerSessionActive } from '@tend/core';
import { getDb } from './server';
import {
  passwordFingerprint,
  readSessionToken,
  SESSION_COOKIE,
  sessionSecret,
  type SessionClaims,
} from './session';

export const MAINTAINER = 'maintainer';

/** The signed-in maintainer's session, or null. Also null when sign-in is turned off. */
export async function currentSession(): Promise<SessionClaims | null> {
  const password = process.env.TEND_ADMIN_PASSWORD;
  if (!password) return null;
  const jar = await cookies();
  const claims = readSessionToken(
    jar.get(SESSION_COOKIE)?.value,
    sessionSecret(),
    passwordFingerprint(password),
  );
  if (!claims) return null;
  return isMaintainerSessionActive(await getDb(), claims.id) ? claims : null;
}

export async function isMaintainer(): Promise<boolean> {
  return (await currentSession()) !== null;
}

export function publicDashboard(): boolean {
  return process.env.TEND_PUBLIC_DASHBOARD === 'true';
}

/** Who is looking at the dashboard. Visitors only exist when the public dashboard is on. */
export async function viewer(): Promise<'maintainer' | 'visitor'> {
  if (await isMaintainer()) return 'maintainer';
  if (publicDashboard()) return 'visitor';
  redirect('/dashboard/login');
}

/** Use at the top of every server action that changes something. */
export async function requireMaintainer(): Promise<void> {
  if (!(await isMaintainer())) {
    throw new Error('Only a signed-in maintainer can do this.');
  }
}
