// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import { SiteHeader } from '@/components/SiteHeader';
import { getConfig } from '@/lib/server';
import { ReportForm } from './ReportForm';

export const metadata: Metadata = { title: 'Report a problem' };

export default async function ReportPage() {
  const config = await getConfig();
  return (
    <>
      <SiteHeader />
      <main id="main" className="page narrow">
        <h1>Report a problem</h1>
        <p className="lead">
          For <strong>{config.targetRepo}</strong>. Describe what happened in your own words.
        </p>
        <ReportForm />
      </main>
    </>
  );
}
