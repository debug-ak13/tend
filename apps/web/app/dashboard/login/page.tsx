// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { SiteHeader } from '@/components/SiteHeader';
import { isMaintainer } from '@/lib/auth';
import { LoginForm } from './LoginForm';

export const metadata: Metadata = { title: 'Maintainer sign-in' };

export default async function LoginPage() {
  if (await isMaintainer()) redirect('/dashboard');
  const configured = Boolean(process.env.TEND_ADMIN_PASSWORD);
  return (
    <>
      <SiteHeader />
      <main id="main" className="page narrow">
        <h1>Maintainer sign-in</h1>
        {configured ? (
          <LoginForm />
        ) : (
          <div className="notice stop">
            <p>
              Sign-in is turned off because <code>TEND_ADMIN_PASSWORD</code> is not set. Add it to
              your <code>.env</code> file and restart Tend.
            </p>
          </div>
        )}
      </main>
    </>
  );
}
