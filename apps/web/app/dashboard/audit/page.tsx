// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { listActions, listAuditEvents, reportIdsOfActions } from '@tend/core';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Time } from '@/components/Time';
import { viewer } from '@/lib/auth';
import { getConfig, getDb } from '@/lib/server';

export const metadata: Metadata = { title: 'Audit log' };

const actorWords = { tend: 'Tend', maintainer: 'Maintainer', system: 'System' };

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const role = await viewer();
  const [db, config] = [await getDb(), await getConfig()];
  const { ref } = await searchParams;

  // With a report filter, include the events of that report's actions too.
  const refIds = ref ? [ref, ...listActions(db, { reportId: ref }).map((a) => a.id)] : undefined;
  const events = listAuditEvents(db, { refIds, limit: 500 });
  // Map the action ids shown to their report, so every event links to the report it belongs to.
  const reportOf = reportIdsOfActions(
    db,
    events.map((e) => e.refId),
  );

  return (
    <>
      <DashboardHeader current="/dashboard/audit" role={role} githubMode={config.githubMode} />
      <main id="main" className="page">
        <h1>Audit log</h1>
        <p className="muted">
          Every change Tend or a maintainer makes is recorded here, newest first. Entries cannot be
          edited from the dashboard.
          {ref && (
            <>
              {' '}
              Showing one report. <Link href="/dashboard/audit">Show everything</Link>.
            </>
          )}
        </p>
        {events.length === 0 ? (
          <p>Nothing recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="audit stack">
              <caption className="sr-only">Audit events, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">Who</th>
                  <th scope="col">What</th>
                  <th scope="col">Report</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => {
                  const reportId = reportOf.get(event.refId) ?? event.refId;
                  return (
                    <tr key={event.id}>
                      <td data-label="When">
                        <Time iso={event.at} />
                      </td>
                      <td data-label="Who">{actorWords[event.actor]}</td>
                      <td data-label="What">
                        <code>{event.event}</code>
                      </td>
                      <td data-label="Report">
                        {event.event.startsWith('session.') ? (
                          <span className="muted">Sign-in</span>
                        ) : (
                          <Link href={`/dashboard/reports/${reportId}`}>
                            {reportId.slice(0, 8)}
                          </Link>
                        )}
                      </td>
                      <td className="details">{JSON.stringify(event.details)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </>
  );
}
