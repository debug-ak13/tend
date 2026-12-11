// SPDX-License-Identifier: MPL-2.0
//
// Who sees the dashboard: without a valid session, a visitor only when TEND_PUBLIC_DASHBOARD is
// "true"; otherwise the sign-in page. The report page test relies on this role.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { memoryDb } from '../../../packages/core/test/helpers';

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`redirect to ${to}`);
  },
}));
const db = memoryDb();
vi.mock('@/lib/server', () => ({ getDb: async () => db }));

const { viewer } = await import('../lib/auth');

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe('viewer()', () => {
  it('is a visitor without a session when the public dashboard is on', async () => {
    process.env.TEND_ADMIN_PASSWORD = 'a-long-test-password';
    process.env.TEND_PUBLIC_DASHBOARD = 'true';
    expect(await viewer()).toBe('visitor');
  });

  it('sends someone without a session to sign in when the public dashboard is off', async () => {
    process.env.TEND_ADMIN_PASSWORD = 'a-long-test-password';
    delete process.env.TEND_PUBLIC_DASHBOARD;
    await expect(viewer()).rejects.toThrow('redirect to /dashboard/login');
  });

  it('is never a maintainer when sign-in is turned off', async () => {
    delete process.env.TEND_ADMIN_PASSWORD;
    process.env.TEND_PUBLIC_DASHBOARD = 'true';
    expect(await viewer()).toBe('visitor');
  });
});
