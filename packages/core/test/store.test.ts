// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { migrate } from '../src/db/database';
import { migrations } from '../src/db/migrations';
import {
  approveAction,
  claimApprovedAction,
  createReport,
  editAction,
  failInterruptedActions,
  getAction,
  getReport,
  listActions,
  listAuditEvents,
  markActionExecuted,
  rejectAction,
  rejectReport,
  saveTriageResult,
} from '../src/store';
import { memoryDb } from './helpers';

function seed() {
  const db = memoryDb();
  const report = createReport(db, { text: 'Broken sorting', reporterName: 'Maria' });
  const actions = saveTriageResult(db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.8,
      summary: 'Sorting is wrong',
      missingInfoQuestions: [],
    },
    detectedLanguage: 'en',
    status: 'triaged',
    actions: [
      {
        kind: 'create_issue',
        payload: { title: 'Sorting is wrong', body: 'Details', labels: ['bug'] },
      },
      { kind: 'reply_to_reporter', payload: { language: 'en', text: 'Thanks!' } },
    ],
  });
  return { db, report, issue: actions[0]!, reply: actions[1]! };
}

describe('migrations', () => {
  it('can run twice without changing anything', () => {
    const db = memoryDb();
    expect(() => migrate(db)).not.toThrow();
    const versions = db.prepare('SELECT version FROM schema_migrations').all();
    expect(versions).toHaveLength(migrations.length);
  });
});

describe('reports', () => {
  it('does not copy personal details into the audit log', () => {
    const db = memoryDb();
    const report = createReport(db, {
      text: 'x',
      reporterName: 'Maria',
      reporterContact: 'maria@example.org',
    });
    const [event] = listAuditEvents(db, { refIds: [report.id] });
    expect(event!.event).toBe('report.created');
    expect(JSON.stringify(event)).not.toContain('maria@example.org');
    expect(JSON.stringify(event)).not.toContain('Maria');
  });
});

describe('proposed actions', () => {
  it('rejects invalid payloads when storing a triage', () => {
    const db = memoryDb();
    const report = createReport(db, { text: 'x' });
    expect(() =>
      saveTriageResult(db, {
        triage: {
          reportId: report.id,
          category: 'bug',
          confidence: 1,
          summary: 's',
          missingInfoQuestions: [],
        },
        detectedLanguage: 'en',
        status: 'triaged',
        actions: [{ kind: 'create_issue', payload: { title: '' } }],
      }),
    ).toThrow();
    // The whole transaction was rolled back.
    expect(getReport(db, report.id)!.status).toBe('new');
  });

  it('lets a maintainer edit only the editable fields', () => {
    const { db, issue } = seed();
    const edited = editAction(
      db,
      issue.id,
      { title: 'Events are not sorted by date', labels: ['bug', 'good first issue'], kind: 'hack' },
      'maintainer',
    );
    expect(edited.editedPayload).toEqual({
      title: 'Events are not sorted by date',
      body: 'Details',
      labels: ['bug', 'good first issue'],
    });
    expect(edited.payload).toMatchObject({ title: 'Sorting is wrong' });
    expect(edited.kind).toBe('create_issue');
    expect(listAuditEvents(db, { refIds: [issue.id] })[0]!.event).toBe('action.edited');
  });

  it('refuses edits that break the schema', () => {
    const { db, issue } = seed();
    expect(() => editAction(db, issue.id, { title: '' }, 'maintainer')).toThrow();
    expect(getAction(db, issue.id)!.editedPayload).toBeUndefined();
  });

  it('only changes pending actions', () => {
    const { db, issue } = seed();
    approveAction(db, issue.id, 'maintainer');
    expect(() => rejectAction(db, issue.id, 'maintainer')).toThrow(/already approved/);
    expect(() => editAction(db, issue.id, { title: 'x' }, 'maintainer')).toThrow();
  });

  it('marks the report done when every action is decided and run', () => {
    const { db, report, issue, reply } = seed();
    approveAction(db, issue.id, 'maintainer');
    rejectAction(db, reply.id, 'maintainer', 'Will answer by phone');
    expect(getReport(db, report.id)!.status).toBe('triaged');
    const claimed = claimApprovedAction(db)!;
    expect(claimed.id).toBe(issue.id);
    expect(claimApprovedAction(db)).toBeUndefined();
    markActionExecuted(db, issue.id, { issueNumber: 7, url: 'x' });
    expect(getReport(db, report.id)!.status).toBe('done');
    const events = listAuditEvents(db).map((e) => e.event);
    expect(events).toEqual(
      expect.arrayContaining([
        'action.approved',
        'action.rejected',
        'action.execution_started',
        'action.executed',
        'report.status_changed',
      ]),
    );
  });

  it('marks the report rejected when every action is rejected', () => {
    const { db, report, issue, reply } = seed();
    rejectAction(db, issue.id, 'maintainer');
    rejectAction(db, reply.id, 'maintainer');
    expect(getReport(db, report.id)!.status).toBe('rejected');
  });

  it('never re-runs an action that was interrupted', () => {
    const { db, issue } = seed();
    approveAction(db, issue.id, 'maintainer');
    claimApprovedAction(db);
    expect(failInterruptedActions(db)).toBe(1);
    const action = getAction(db, issue.id)!;
    expect(action.status).toBe('failed');
    expect(action.error).toContain('Check GitHub by hand');
    expect(claimApprovedAction(db)).toBeUndefined();
  });

  it('rejecting a report rejects its pending actions', () => {
    const { db, report, issue, reply } = seed();
    rejectReport(db, report.id, 'maintainer');
    expect(getAction(db, issue.id)!.status).toBe('rejected');
    expect(getAction(db, reply.id)!.status).toBe('rejected');
    expect(getReport(db, report.id)!.status).toBe('rejected');
  });

  it('rejecting a report also cancels approved actions that have not started', () => {
    const { db, report, issue, reply } = seed();
    approveAction(db, issue.id, 'maintainer');
    approveAction(db, reply.id, 'maintainer');
    const running = claimApprovedAction(db)!;
    rejectReport(db, report.id, 'maintainer');
    // The one already running is left alone; the one still waiting never runs.
    expect(getAction(db, running.id)!.status).toBe('approved');
    const other = running.id === issue.id ? reply.id : issue.id;
    expect(getAction(db, other)!.status).toBe('rejected');
    markActionExecuted(db, running.id, {});
    expect(claimApprovedAction(db)).toBeUndefined();
  });

  it('a late triage result cannot bring back a rejected report', () => {
    const db = memoryDb();
    const report = createReport(db, { text: 'Still thinking about this one' });
    rejectReport(db, report.id, 'maintainer');
    const saved = saveTriageResult(db, {
      triage: {
        reportId: report.id,
        category: 'bug',
        confidence: 0.9,
        summary: 'x',
        missingInfoQuestions: [],
      },
      detectedLanguage: 'en',
      status: 'triaged',
      actions: [{ kind: 'reply_to_reporter', payload: { language: 'en', text: 'Thanks!' } }],
    });
    expect(saved).toEqual([]);
    expect(getReport(db, report.id)!.status).toBe('rejected');
    expect(listActions(db, { reportId: report.id })).toHaveLength(0);
    expect(listAuditEvents(db, { refIds: [report.id] }).map((e) => e.event)).toContain(
      'triage.discarded',
    );
  });
});
