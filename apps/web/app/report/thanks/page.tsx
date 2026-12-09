// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';

export const metadata: Metadata = { title: 'Thank you' };

export default function ThanksPage() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page narrow">
        <h1>Thank you, your report was sent</h1>
        <p className="lead">
          The maintainers will look at it. They are volunteers, so it may take a few days.
        </p>
        <p>
          If you left an e-mail or phone number, they may contact you with questions or an answer.
        </p>
        <p>
          <Link href="/report">Report another problem</Link>
        </p>
      </main>
    </>
  );
}
