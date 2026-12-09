// SPDX-License-Identifier: MPL-2.0
import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { SESSION_COOKIE, sessionSecret, verifySessionToken } from './session';

export const MAINTAINER = 'maintainer';

export async function isMaintainer(): Promise<boolean> {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value, sessionSecret());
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
