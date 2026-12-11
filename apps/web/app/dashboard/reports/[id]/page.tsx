// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  getReport,
  getTriage,
  listActions,
  listAuditEvents,
  MAX_TRIAGE_ATTEMPTS,
  textLanguage,
} from '@tend/core';
import { rejectWholeReport, retryReportTriage } from '@/app/actions';
import { ActionProposal } from '@/components/ActionProposal';
import { AutoRefresh } from '@/components/AutoRefresh';
import { DashboardHeader } from '@/components/DashboardHeader';
import { Status } from '@/components/Status';
import { Time } from '@/components/Time';
import { viewer } from '@/lib/auth';
import { getConfig, getDb } from '@/lib/server';

export const metadata: Metadata = { title: 'Report' };

const categoryWords = {
  bug: 'Bug',
  question: 'Question',
  feature: 'Feature request',
  spam: 'Spam',
};

export default async function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const role = await viewer();
  const [db, config] = [await getDb(), await getConfig()];
  const { id } = await params;
  const report = getReport(db, id);
  if (!report) notFound();

  const triage = getTriage(db, id);
  // The summary is meant to be English, the reporter's name and the follow-up questions to be in
  // the reporter's language; each gets the `lang` its writing system actually fits.
  const summaryLang = triage && textLanguage(triage.summary, 'en', report.detectedLanguage);
  const nameLang = report.reporterName
    ? textLanguage(report.reporterName, report.detectedLanguage, 'en')
    : undefined;
  const actions = listActions(db, { reportId: id });
  const triagedEvent = listAuditEvents(db, { refIds: [id] }).find(
    (e) => e.event === 'report.triaged',
  );
  const notes = ((triagedEvent?.details as { notes?: string[] } | undefined)?.notes ?? []).filter(
    Boolean,
  );
  const isMaintainer = role === 'maintainer';
  const waitingForTriage = report.status === 'new' && report.triageAttempts < MAX_TRIAGE_ATTEMPTS;
  const triageGaveUp = report.status === 'new' && !waitingForTriage;
  const busy = waitingForTriage || actions.some((a) => a.status === 'approved');
  const hidden = <span className="muted">Hidden in the read-only view</span>;

  return (
    <>
      <DashboardHeader current="/dashboard" role={role} githubMode={config.githubMode} />
      <main id="main" className="page">
        <p className="small">
          <Link href="/dashboard">← All reports</Link>
        </p>
        <h1>
          {triage?.summary ? (
            <>
              Report: <span lang={summaryLang}>{shorten(triage.summary)}</span>
            </>
          ) : (
            'Report'
          )}
        </h1>
        <AutoRefresh active={busy} />

        <div className="report-layout">
          <div>
            <h2>What the reporter wrote</h2>
            <blockquote className="report-text" lang={report.detectedLanguage}>
              {report.text}
            </blockquote>

            <dl className="facts">
              <dt>Status</dt>
              <dd>
                <Status value={report.status} />
              </dd>
              <dt>Received</dt>
              <dd>
                <Time iso={report.createdAt} />
              </dd>
              <dt>Name</dt>
              <dd lang={isMaintainer && report.reporterName ? nameLang : undefined}>
                {isMaintainer ? (report.reporterName ?? '—') : hidden}
              </dd>
              <dt>Contact</dt>
              <dd>{isMaintainer ? (report.reporterContact ?? '—') : hidden}</dd>
              <dt>Language</dt>
              <dd>{report.detectedLanguage ? <code>{report.detectedLanguage}</code> : '—'}</dd>
            </dl>

            <h2>Tend&apos;s triage</h2>
            {triage ? (
              <dl className="facts">
                <dt>Category</dt>
                <dd>
                  {categoryWords[triage.category]}{' '}
                  <span className="muted small">({Math.round(triage.confidence * 100)}% sure)</span>
                </dd>
                <dt>Summary</dt>
                <dd lang={summaryLang}>{triage.summary}</dd>
                <dt>Duplicate</dt>
                <dd>
                  {triage.duplicateOfIssue !== undefined
                    ? `Same problem as open issue #${triage.duplicateOfIssue}`
                    : 'No matching open issue'}
                </dd>
                {triage.missingInfoQuestions.length > 0 && (
                  <>
                    <dt>Missing</dt>
                    <dd>
                      <ul className="tight-list">
                        {triage.missingInfoQuestions.map((q) => (
                          <li key={q} lang={textLanguage(q, report.detectedLanguage, 'en')}>
                            {q}
                          </li>
                        ))}
                      </ul>
                    </dd>
                  </>
                )}
              </dl>
            ) : waitingForTriage ? (
              <p className="muted">
                Waiting for the worker to triage this report
                {report.triageAttempts > 0 && ` (attempt ${report.triageAttempts + 1})`}.
              </p>
            ) : (
              <p className="muted">Not triaged.</p>
            )}

            {report.lastError && report.status === 'new' && (
              <div className="notice stop">
                <p>
                  <strong>Triage {triageGaveUp ? 'failed' : 'had a problem'}:</strong>{' '}
                  {report.lastError}
                </p>
                {triageGaveUp && isMaintainer && (
                  <form action={retryReportTriage}>
                    <input type="hidden" name="reportId" value={report.id} />
                    <button type="submit" className="secondary">
                      Retry triage
                    </button>
                  </form>
                )}
              </div>
            )}

            {notes.length > 0 && (
              <>
                <h3>Notes from Tend</h3>
                <ul className="small">
                  {notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </>
            )}

            {isMaintainer && report.status !== 'rejected' && report.status !== 'done' && (
              <form action={rejectWholeReport} className="space-above">
                <input type="hidden" name="reportId" value={report.id} />
                <button type="submit" className="stop">
                  Reject this report
                </button>
                <span className="hint hint-below">
                  For spam or reports you will not act on. Cancels every action that has not run
                  yet, including approved ones still waiting.
                </span>
              </form>
            )}
          </div>

          <div>
            <h2>Proposed actions</h2>
            {actions.length === 0 ? (
              <p className="muted">
                {triage
                  ? 'Tend did not propose any action for this report.'
                  : 'Actions appear here after triage.'}
              </p>
            ) : (
              actions.map((action) => (
                <ActionProposal
                  key={action.id}
                  action={action}
                  repo={config.targetRepo}
                  contact={isMaintainer ? report.reporterContact : undefined}
                  canDecide={isMaintainer}
                />
              ))
            )}
            <p className="small">
              <Link href={`/dashboard/audit?ref=${report.id}`}>Audit log for this report</Link>
            </p>
          </div>
        </div>
      </main>
    </>
  );
}

function shorten(text: string): string {
  return text.length > 90 ? `${text.slice(0, 87)}…` : text;
}
