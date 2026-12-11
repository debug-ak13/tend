// SPDX-License-Identifier: MPL-2.0
//
// The queries behind the dashboard: keyset paging of reports with their triage, action
// counts, and the "is the worker busy" check.

import { describe, expect, it } from 'vitest';
import type { Db } from '../src/db/database';
import { statement } from '../src/db/statements';
import {
  approveAction,
  countActions,
  countActionsByReport,
  createReport,
  listReportPage,
  recordTriageFailure,
  reportIdsOfActions,
  saveTriageResult,
  workerHasWork,
  type ReportCursor,
} from '../src/store';
import { memoryDb } from './helpers';

/** `n` reports with distinct times, oldest first; every third one triaged. */
function fill(db: Db, n: number) {
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const report = createReport(db, { text: `Report number ${i} with enough text.` });
    // Spread the times out so the order is known.
    db.prepare('UPDATE reports SET created_at = ? WHERE id = ?').run(
      new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
      report.id,
    );
    if (i % 3 === 0) {
      saveTriageResult(db, {
        triage: {
          reportId: report.id,
          category: 'bug',
          confidence: 0.9,
          summary: `Summary ${i}`,
          missingInfoQuestions: ['When?'],
        },
        detectedLanguage: 'en',
        status: 'triaged',
        actions: [
          { kind: 'create_issue', payload: { title: `T${i}`, body: 'B', labels: [] } },
          { kind: 'reply_to_reporter', payload: { language: 'en', text: 'Thanks' } },
        ],
        notes: [],
      });
    }
    ids.push(report.id);
  }
  return ids;
}

describe('listReportPage', () => {
  it('walks every report exactly once, newest first, with triage attached', () => {
    const db = memoryDb();
    const ids = fill(db, 23);
    const seen: string[] = [];
    let before: ReportCursor | undefined;
    let pages = 0;
    do {
      const page = listReportPage(db, { limit: 10, before });
      seen.push(...page.items.map((r) => r.id));
      before = page.next;
      pages++;
    } while (before);
    expect(pages).toBe(3);
    expect(seen).toEqual([...ids].reverse());
    const first = listReportPage(db, { limit: 1 }).items[0]!;
    expect(first.id).toBe(ids[22]);
    expect(
      listReportPage(db, { limit: 50 }).items.find((r) => r.id === ids[21])!.triage,
    ).toMatchObject({ summary: 'Summary 21', missingInfoQuestions: ['When?'] });
    expect(first.triage).toBeUndefined();
  });

  it('pages within a status filter, and has no next page at the end', () => {
    const db = memoryDb();
    fill(db, 12);
    const page = listReportPage(db, { status: 'triaged', limit: 3 });
    expect(page.items).toHaveLength(3);
    expect(page.items.every((r) => r.status === 'triaged')).toBe(true);
    const last = listReportPage(db, { status: 'triaged', limit: 3, before: page.next });
    expect(last.items).toHaveLength(1);
    expect(last.next).toBeUndefined();
  });

  it('does not skip or repeat when a new report arrives between pages', () => {
    const db = memoryDb();
    const ids = fill(db, 6);
    const first = listReportPage(db, { limit: 3 });
    createReport(db, { text: 'A brand new report arrives now.' });
    const second = listReportPage(db, { limit: 3, before: first.next });
    expect([...first.items, ...second.items].map((r) => r.id)).toEqual([...ids].reverse());
  });

  it('keeps the page size between 1 and 500', () => {
    const db = memoryDb();
    fill(db, 3);
    expect(listReportPage(db, { limit: 0 }).items).toHaveLength(1);
    expect(listReportPage(db, { limit: -5 }).items).toHaveLength(1);
  });
});

describe('dashboard counts', () => {
  it('counts actions in total and per report', () => {
    const db = memoryDb();
    const ids = fill(db, 4); // reports 0 and 3 are triaged, two pending actions each
    expect(countActions(db, 'pending')).toBe(4);
    const byReport = countActionsByReport(db, 'pending', ids);
    expect(byReport.get(ids[0]!)).toBe(2);
    expect(byReport.get(ids[1]!)).toBeUndefined();
    expect(countActionsByReport(db, 'pending', []).size).toBe(0);
  });

  it('maps action ids to their report and ignores other ids', () => {
    const db = memoryDb();
    const ids = fill(db, 1);
    const [issue] = db
      .prepare('SELECT id FROM proposed_actions WHERE report_id = ?')
      .all(ids[0]) as { id: string }[];
    const map = reportIdsOfActions(db, [issue!.id, ids[0]!, 'session:abc']);
    expect([...map]).toEqual([[issue!.id, ids[0]]]);
  });

  it('says whether the worker has work', () => {
    const db = memoryDb();
    expect(workerHasWork(db)).toBe(false);
    const report = createReport(db, { text: 'Needs triage, please.' });
    expect(workerHasWork(db)).toBe(true);
    for (let i = 0; i < 3; i++) recordTriageFailure(db, report.id, 'model down');
    expect(workerHasWork(db)).toBe(false); // gave up; a maintainer must retry
    const [action] = saveTriageResult(db, {
      triage: {
        reportId: createReport(db, { text: 'Another report here.' }).id,
        category: 'question',
        confidence: 1,
        summary: 'Q',
        missingInfoQuestions: [],
      },
      detectedLanguage: 'en',
      status: 'triaged',
      actions: [{ kind: 'reply_to_reporter', payload: { language: 'en', text: 'Hi' } }],
      notes: [],
    });
    expect(workerHasWork(db)).toBe(false);
    approveAction(db, action!.id, 'maintainer');
    expect(workerHasWork(db)).toBe(true);
  });
});

describe('prepared statement cache', () => {
  it('reuses one statement per SQL text and connection, and stays bounded', () => {
    const a = memoryDb();
    const b = memoryDb();
    expect(statement(a, 'SELECT 1')).toBe(statement(a, 'SELECT 1'));
    expect(statement(a, 'SELECT 1')).not.toBe(statement(b, 'SELECT 1'));
    const first = statement(a, 'SELECT 0 AS n');
    for (let i = 1; i <= 300; i++) statement(a, `SELECT ${i} AS n`);
    // The oldest entry was dropped, so asking again prepares a new statement.
    expect(statement(a, 'SELECT 0 AS n')).not.toBe(first);
    expect((statement(a, 'SELECT 300 AS n').get() as { n: number }).n).toBe(300);
  });
});
