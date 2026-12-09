// SPDX-License-Identifier: MPL-2.0
import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main" className="page narrow">
        <h1>Page not found</h1>
        <p>
          <Link href="/">Go to the start page</Link>
        </p>
      </main>
    </>
  );
}
