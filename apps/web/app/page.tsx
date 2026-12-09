// SPDX-License-Identifier: MPL-2.0
import Link from 'next/link';
import { SiteHeader } from '@/components/SiteHeader';
import { getConfig } from '@/lib/server';

export default async function Home() {
  const config = await getConfig();
  return (
    <>
      <SiteHeader />
      <main id="main" className="page narrow">
        <h1>Something not working?</h1>
        <p className="lead">
          Tell the volunteers who look after <strong>{config.targetRepo}</strong> what went wrong.
          You do not need a GitHub account, and you can write in any language.
        </p>
        <p>
          <Link className="button" href="/report">
            Report a problem
          </Link>
        </p>
        <h2>What happens next</h2>
        <p>
          An AI assistant called Tend reads your report and prepares a draft for the maintainers: a
          summary in English, a possible fix, and a reply to you in your language. A person checks
          every draft. Nothing is posted or sent without their approval.
        </p>
        <p className="muted small">
          Maintainers: <Link href="/dashboard">open the dashboard</Link>.
        </p>
      </main>
    </>
  );
}
