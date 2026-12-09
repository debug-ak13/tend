// SPDX-License-Identifier: MPL-2.0
import Link from 'next/link';
import { logout } from '@/app/actions';
import { SiteHeader } from './SiteHeader';

export function DashboardHeader({
  current,
  role,
  githubMode,
}: {
  current: string;
  role: 'maintainer' | 'visitor';
  githubMode: 'local' | 'github';
}) {
  return (
    <SiteHeader
      current={current}
      nav={[
        { href: '/dashboard', label: 'Reports' },
        { href: '/dashboard/audit', label: 'Audit log' },
        { href: '/dashboard/github', label: githubMode === 'local' ? 'Local GitHub' : 'GitHub' },
        { href: '/report', label: 'Report form' },
      ]}
      right={
        role === 'maintainer' ? (
          <form action={logout} style={{ display: 'inline' }}>
            Signed in as maintainer ·{' '}
            <button
              type="submit"
              className="secondary"
              style={{
                padding: '0 0.4rem',
                border: 0,
                fontWeight: 400,
                textDecoration: 'underline',
              }}
            >
              Sign out
            </button>
          </form>
        ) : (
          <>
            Read-only view · <Link href="/dashboard/login">Maintainer sign-in</Link>
          </>
        )
      }
    />
  );
}
