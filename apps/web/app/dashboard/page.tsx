// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { getTriage, listActions, listReports, type ReportStatus } from '@tend/core';
import { AutoRefresh } from '@/components/AutoRefresh';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Status } from '@/components/Status';
import { Time } from '@/components/Time';
import { viewer } from '@/lib/auth';
import { getConfig, getDb } from '@/lib/server';

export const metadata: Metadata = { title: 'Reports' };

const filters: { value?: ReportStatus; label: string }[] = [
  { label: 'All' },
  { value: 'new', label: 'New' },
  { value: 'triaged', label: 'Triaged' },
  { value: 'needs_info', label: 'Waiting for reporter' },
  { value: 'done', label: 'Done' },
  { value: 'rejected', label: 'Rejected' },
];

const categoryWords = {
  bug: 'Bug',
  question: 'Question',
  feature: 'Feature request',
  spam: 'Spam',
};

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  const role = await viewer();
  const [db, config] = [await getDb(), await getConfig()];
  const { status } = await searchParams;
  const filter = filters.find((f) => f.value === status)?.value;
  const reports = listReports(db, { status: filter });
  const pending = listActions(db, { status: 'pending' });
  const busy =
    listReports(db, { status: 'new' }).some((r) => r.triageAttempts < 3) ||
    listActions(db, { status: 'approved' }).length > 0;

  return (
    <>
      <DashboardHeader current="/dashboard" role={role} githubMode={config.githubMode} />
      <main id="main" className="page">
        <h1>Reports</h1>
        {pending.length > 0 ? (
          <div className="notice wait">
            <p>
              <strong>
                {pending.length} proposed {pending.length === 1 ? 'action is' : 'actions are'}{' '}
                waiting for a decision.
              </strong>{' '}
              Nothing is posted or sent until a maintainer approves it.
            </p>
          </div>
        ) : (
          <p className="muted">No proposed actions are waiting for a decision.</p>
        )}
        <AutoRefresh active={busy} />

        <nav aria-label="Filter reports by status">
          <p className="small">
            {filters.map((f, i) => (
              <span key={f.label}>
                {i > 0 && ' · '}
                {f.value === filter ? (
                  <strong aria-current="true">{f.label}</strong>
                ) : (
                  <Link href={f.value ? `/dashboard?status=${f.value}` : '/dashboard'}>
                    {f.label}
                  </Link>
                )}
              </span>
            ))}
          </p>
        </nav>

        {reports.length === 0 ? (
          <p>
            No reports yet. Reports sent through the <Link href="/report">report form</Link> appear
            here.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="stack">
              <caption className="sr-only">Reports, newest first</caption>
              <thead>
                <tr>
                  <th scope="col">Received</th>
                  <th scope="col">Report</th>
                  <th scope="col">Tend&apos;s triage</th>
                  <th scope="col">Status</th>
                  <th scope="col">Waiting</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => {
                  const triage = getTriage(db, report.id);
                  const waiting = pending.filter((a) => a.reportId === report.id).length;
                  return (
                    <tr key={report.id}>
                      <td data-label="Received">
                        <Time iso={report.createdAt} />
                      </td>
                      <td className="excerpt">
                        <Link href={`/dashboard/reports/${report.id}`}>
                          {triage?.summary ?? excerpt(report.text)}
                        </Link>
                        {report.detectedLanguage && (
                          <span className="muted small">
                            {' '}
                            (written in <code>{report.detectedLanguage}</code>)
                          </span>
                        )}
                      </td>
                      <td data-label="Triage">
                        {triage ? (
                          <>
                            {categoryWords[triage.category]}
                            {triage.duplicateOfIssue !== undefined && (
                              <span className="muted small">
                                <br />
                                duplicate of #{triage.duplicateOfIssue}
                              </span>
                            )}
                          </>
                        ) : report.lastError ? (
                          <span className="error">Triage failed</span>
                        ) : (
                          <span className="muted">Not yet</span>
                        )}
                      </td>
                      <td data-label="Status">
                        <Status value={report.status} />
                      </td>
                      <td data-label="Waiting">{waiting > 0 ? `${waiting} to decide` : '—'}</td>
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

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 120 ? `${flat.slice(0, 117)}…` : flat;
}
