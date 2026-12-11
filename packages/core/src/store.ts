// SPDX-License-Identifier: MPL-2.0
//
// Data access. Every function that changes state also writes an audit event, in the same
// transaction, so the audit log cannot miss a change.

import { statement } from './db/statements';
import { randomUUID } from 'node:crypto';
import type { Db } from './db/database';
import { editableFields, parsePayload } from './schemas';
import type {
  ActionKind,
  ActionStatus,
  AuditActor,
  AuditEvent,
  ProposedAction,
  Report,
  ReportStatus,
  Triage,
} from './types';

/** How many times the worker tries to triage a report before giving up. */
export const MAX_TRIAGE_ATTEMPTS = 3;

/** A proposed action plus what happened when it ran. */
export interface StoredAction extends ProposedAction {
  result?: Record<string, unknown>;
  error?: string;
}

export interface StoredReport extends Report {
  triageAttempts: number;
  lastError?: string;
}

const now = () => new Date().toISOString();
const json = (value: unknown) => JSON.stringify(value ?? {});
const opt = <T>(value: T | null | undefined): T | undefined => value ?? undefined;

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------

export function appendAudit(
  db: Db,
  actor: AuditActor,
  event: string,
  refId: string,
  details: object = {},
): AuditEvent {
  const row: AuditEvent = { id: randomUUID(), at: now(), actor, event, refId, details };
  const next = statement(db, 'SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM audit_events').get() as {
    seq: number;
  };
  statement(
    db,
    'INSERT INTO audit_events (id, seq, at, actor, event, ref_id, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(row.id, next.seq, row.at, actor, event, refId, json(details));
  return row;
}

interface AuditRow {
  id: string;
  at: string;
  actor: AuditActor;
  event: string;
  ref_id: string;
  details: string;
}

const toAudit = (r: AuditRow): AuditEvent => ({
  id: r.id,
  at: r.at,
  actor: r.actor,
  event: r.event,
  refId: r.ref_id,
  details: JSON.parse(r.details) as object,
});

export function listAuditEvents(
  db: Db,
  opts: { refIds?: string[]; limit?: number } = {},
): AuditEvent[] {
  const limit = opts.limit ?? 200;
  if (opts.refIds && opts.refIds.length > 0) {
    const marks = opts.refIds.map(() => '?').join(',');
    return (
      db
        .prepare(`SELECT * FROM audit_events WHERE ref_id IN (${marks}) ORDER BY seq DESC LIMIT ?`)
        .all(...opts.refIds, limit) as AuditRow[]
    ).map(toAudit);
  }
  return (
    statement(db, 'SELECT * FROM audit_events ORDER BY seq DESC LIMIT ?').all(limit) as AuditRow[]
  ).map(toAudit);
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

interface ReportRow {
  id: string;
  created_at: string;
  reporter_name: string | null;
  reporter_contact: string | null;
  text: string;
  detected_language: string | null;
  status: ReportStatus;
  triage_attempts: number;
  last_error: string | null;
}

const toReport = (r: ReportRow): StoredReport => ({
  id: r.id,
  createdAt: r.created_at,
  reporterName: opt(r.reporter_name),
  reporterContact: opt(r.reporter_contact),
  text: r.text,
  detectedLanguage: opt(r.detected_language),
  status: r.status,
  triageAttempts: r.triage_attempts,
  lastError: opt(r.last_error),
});

export interface NewReport {
  text: string;
  reporterName?: string;
  reporterContact?: string;
}

export function createReport(db: Db, input: NewReport): StoredReport {
  const id = randomUUID();
  const createdAt = now();
  db.transaction(() => {
    statement(
      db,
      `INSERT INTO reports (id, created_at, reporter_name, reporter_contact, text, status)
       VALUES (?, ?, ?, ?, ?, 'new')`,
    ).run(id, createdAt, input.reporterName ?? null, input.reporterContact ?? null, input.text);
    // Personal details are not copied into the audit log.
    appendAudit(db, 'system', 'report.created', id, {
      characters: input.text.length,
      hasContact: Boolean(input.reporterContact),
    });
  }).immediate();
  return getReport(db, id)!;
}

export function getReport(db: Db, id: string): StoredReport | undefined {
  const row = statement(db, 'SELECT * FROM reports WHERE id = ?').get(id) as ReportRow | undefined;
  return row ? toReport(row) : undefined;
}

export function listReports(
  db: Db,
  opts: { status?: ReportStatus; limit?: number } = {},
): StoredReport[] {
  const limit = opts.limit ?? 200;
  const rows = opts.status
    ? db
        .prepare('SELECT * FROM reports WHERE status = ? ORDER BY created_at DESC LIMIT ?')
        .all(opts.status, limit)
    : statement(db, 'SELECT * FROM reports ORDER BY created_at DESC LIMIT ?').all(limit);
  return (rows as ReportRow[]).map(toReport);
}

export interface ReportListItem extends StoredReport {
  triage?: Triage;
}

/** Where a page of reports starts: just after (older than) this report. */
export interface ReportCursor {
  createdAt: string;
  id: string;
}

/**
 * One page of reports, newest first, each with its triage, in a single query. `next` is set
 * when there are older reports, and is the cursor for the following page. Keyset paging
 * (created_at, id) stays fast deep into the list and does not skip or repeat reports when
 * new ones arrive between pages.
 */
export function listReportPage(
  db: Db,
  opts: { status?: ReportStatus; limit?: number; before?: ReportCursor } = {},
): { items: ReportListItem[]; next?: ReportCursor } {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 500);
  const where: string[] = [];
  const params: unknown[] = [];
  if (opts.status) {
    where.push('r.status = ?');
    params.push(opts.status);
  }
  if (opts.before) {
    where.push('(r.created_at, r.id) < (?, ?)');
    params.push(opts.before.createdAt, opts.before.id);
  }
  const rows = db
    .prepare(
      `SELECT r.*, t.report_id AS t_report_id, t.category AS t_category,
              t.confidence AS t_confidence, t.summary AS t_summary,
              t.duplicate_of_issue AS t_duplicate_of_issue,
              t.missing_info_questions AS t_missing_info_questions
       FROM reports r LEFT JOIN triages t ON t.report_id = r.id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?`,
    )
    .all(...params, limit + 1) as (ReportRow & Record<string, unknown>)[];
  const items = rows.slice(0, limit).map((row): ReportListItem => {
    const report: ReportListItem = toReport(row);
    if (row.t_report_id) {
      report.triage = {
        reportId: row.t_report_id as string,
        category: row.t_category as Triage['category'],
        confidence: row.t_confidence as number,
        summary: row.t_summary as string,
        duplicateOfIssue: opt(row.t_duplicate_of_issue as number | null),
        missingInfoQuestions: JSON.parse(row.t_missing_info_questions as string) as string[],
      };
    }
    return report;
  });
  const last = items.at(-1);
  return {
    items,
    next: rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : undefined,
  };
}

/** Reports waiting for triage that have not used up their attempts. Oldest first. */
export function reportsAwaitingTriage(db: Db, limit = 5): StoredReport[] {
  return (
    db
      .prepare(
        `SELECT * FROM reports WHERE status = 'new' AND triage_attempts < ?
         ORDER BY created_at ASC LIMIT ?`,
      )
      .all(MAX_TRIAGE_ATTEMPTS, limit) as ReportRow[]
  ).map(toReport);
}

export function recordTriageFailure(db: Db, reportId: string, error: string): void {
  db.transaction(() => {
    statement(
      db,
      "UPDATE reports SET triage_attempts = triage_attempts + 1, last_error = ? WHERE id = ? AND status = 'new'",
    ).run(error.slice(0, 2000), reportId);
    const report = getReport(db, reportId);
    appendAudit(db, 'tend', 'triage.failed', reportId, {
      error: error.slice(0, 500),
      attempt: report?.triageAttempts,
      willRetry: (report?.triageAttempts ?? 0) < MAX_TRIAGE_ATTEMPTS,
    });
  }).immediate();
}

/** Put a report back in the triage queue, e.g. after fixing the model settings. */
export function retryTriage(db: Db, reportId: string, by: string): void {
  db.transaction(() => {
    const result = db
      .prepare(
        `UPDATE reports SET triage_attempts = 0, last_error = NULL WHERE id = ? AND status = 'new'`,
      )
      .run(reportId);
    if (result.changes === 0) throw new Error('Only reports that are still new can be retried.');
    appendAudit(db, 'maintainer', 'triage.retry_requested', reportId, { by });
  }).immediate();
}

// ---------------------------------------------------------------------------
// Triage results
// ---------------------------------------------------------------------------

interface TriageRow {
  report_id: string;
  category: Triage['category'];
  confidence: number;
  summary: string;
  duplicate_of_issue: number | null;
  missing_info_questions: string;
}

export function getTriage(db: Db, reportId: string): Triage | undefined {
  const row = statement(db, 'SELECT * FROM triages WHERE report_id = ?').get(reportId) as
    TriageRow | undefined;
  if (!row) return undefined;
  return {
    reportId: row.report_id,
    category: row.category,
    confidence: row.confidence,
    summary: row.summary,
    duplicateOfIssue: opt(row.duplicate_of_issue),
    missingInfoQuestions: JSON.parse(row.missing_info_questions) as string[],
  };
}

export interface NewActionInput {
  kind: ActionKind;
  payload: object;
}

/**
 * Store a finished triage in one transaction: the triage, the detected language, the new
 * report status and the proposed actions. Nothing here talks to the outside world.
 */
export function saveTriageResult(
  db: Db,
  input: {
    triage: Triage;
    detectedLanguage: string;
    status: ReportStatus;
    actions: NewActionInput[];
    notes?: string[];
  },
): StoredAction[] {
  const ids: string[] = [];
  db.transaction(() => {
    const { triage } = input;
    // Only a report still waiting for triage may be updated. A maintainer can reject it
    // while the model is thinking; that decision must win over the late result.
    const updated = db
      .prepare(
        `UPDATE reports SET detected_language = ?, status = ?, last_error = NULL
         WHERE id = ? AND status = 'new'`,
      )
      .run(input.detectedLanguage, input.status, triage.reportId);
    if (updated.changes === 0) {
      appendAudit(db, 'tend', 'triage.discarded', triage.reportId, {
        reason: 'The report was no longer waiting for triage when the result arrived.',
      });
      return;
    }
    statement(
      db,
      `INSERT INTO triages (report_id, category, confidence, summary, duplicate_of_issue,
                            missing_info_questions, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      triage.reportId,
      triage.category,
      triage.confidence,
      triage.summary,
      triage.duplicateOfIssue ?? null,
      json(triage.missingInfoQuestions),
      now(),
    );
    appendAudit(db, 'tend', 'report.triaged', triage.reportId, {
      category: triage.category,
      confidence: triage.confidence,
      language: input.detectedLanguage,
      duplicateOfIssue: triage.duplicateOfIssue ?? null,
      status: input.status,
      proposedActions: input.actions.map((a) => a.kind),
      notes: input.notes ?? [],
    });
    for (const action of input.actions) {
      const payload = parsePayload(action.kind, action.payload);
      const id = randomUUID();
      statement(
        db,
        `INSERT INTO proposed_actions (id, report_id, kind, payload, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`,
      ).run(id, triage.reportId, action.kind, json(payload), now());
      appendAudit(db, 'tend', 'action.proposed', id, {
        reportId: triage.reportId,
        kind: action.kind,
      });
      ids.push(id);
    }
  }).immediate();
  return ids.map((id) => getAction(db, id)!);
}

// ---------------------------------------------------------------------------
// Proposed actions
// ---------------------------------------------------------------------------

interface ActionRow {
  id: string;
  report_id: string;
  kind: ActionKind;
  payload: string;
  status: ActionStatus;
  created_at: string;
  decided_by: string | null;
  decided_at: string | null;
  edited_payload: string | null;
  execution_started_at: string | null;
  result: string | null;
  error: string | null;
}

const toAction = (r: ActionRow): StoredAction => ({
  id: r.id,
  reportId: r.report_id,
  kind: r.kind,
  payload: JSON.parse(r.payload) as object,
  status: r.status,
  createdAt: r.created_at,
  decidedBy: opt(r.decided_by),
  decidedAt: opt(r.decided_at),
  editedPayload: r.edited_payload ? (JSON.parse(r.edited_payload) as object) : undefined,
  result: r.result ? (JSON.parse(r.result) as Record<string, unknown>) : undefined,
  error: opt(r.error),
});

export function getAction(db: Db, id: string): StoredAction | undefined {
  const row = statement(db, 'SELECT * FROM proposed_actions WHERE id = ?').get(id) as
    ActionRow | undefined;
  return row ? toAction(row) : undefined;
}

export function listActions(
  db: Db,
  opts: { reportId?: string; status?: ActionStatus } = {},
): StoredAction[] {
  const where: string[] = [];
  const args: unknown[] = [];
  if (opts.reportId) {
    where.push('report_id = ?');
    args.push(opts.reportId);
  }
  if (opts.status) {
    where.push('status = ?');
    args.push(opts.status);
  }
  const sql = `SELECT * FROM proposed_actions ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
               ORDER BY created_at ASC, rowid ASC`;
  return (statement(db, sql).all(...args) as ActionRow[]).map(toAction);
}

/** How many actions have this status, in total. */
export function countActions(db: Db, status: ActionStatus): number {
  return (
    statement(db, 'SELECT COUNT(*) AS n FROM proposed_actions WHERE status = ?').get(status) as {
      n: number;
    }
  ).n;
}

/** For each of these reports, how many of its actions have this status (missing means 0). */
export function countActionsByReport(
  db: Db,
  status: ActionStatus,
  reportIds: string[],
): Map<string, number> {
  const counts = new Map<string, number>();
  if (reportIds.length === 0) return counts;
  const marks = reportIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT report_id, COUNT(*) AS n FROM proposed_actions
       WHERE status = ? AND report_id IN (${marks}) GROUP BY report_id`,
    )
    .all(status, ...reportIds) as { report_id: string; n: number }[];
  for (const row of rows) counts.set(row.report_id, row.n);
  return counts;
}

/** The report each of these actions belongs to. Unknown ids are left out. */
export function reportIdsOfActions(db: Db, actionIds: string[]): Map<string, string> {
  const result = new Map<string, string>();
  if (actionIds.length === 0) return result;
  const marks = actionIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, report_id FROM proposed_actions WHERE id IN (${marks})`)
    .all(...actionIds) as { id: string; report_id: string }[];
  for (const row of rows) result.set(row.id, row.report_id);
  return result;
}

/** True when the worker has something to do: a report to triage or an approved action. */
export function workerHasWork(db: Db): boolean {
  const row = db
    .prepare(
      `SELECT EXISTS (SELECT 1 FROM reports WHERE status = 'new' AND triage_attempts < ?)
           OR EXISTS (SELECT 1 FROM proposed_actions WHERE status = 'approved') AS busy`,
    )
    .get(MAX_TRIAGE_ATTEMPTS) as { busy: number };
  return row.busy === 1;
}

/** The payload that will actually be used: the maintainer's edit if there is one. */
export function effectivePayload(action: ProposedAction): object {
  return action.editedPayload ?? action.payload;
}

function requirePending(db: Db, id: string): StoredAction {
  const action = getAction(db, id);
  if (!action) throw new Error('Action not found.');
  if (action.status !== 'pending') {
    throw new Error(`This action is already ${action.status}; only pending actions can change.`);
  }
  return action;
}

/**
 * Save a maintainer's edit. Only the fields listed in `editableFields` are taken from the
 * edit; the result must still pass the payload schema.
 */
export function editAction(db: Db, id: string, changes: Record<string, unknown>, by: string) {
  db.transaction(() => {
    const action = requirePending(db, id);
    const base = { ...(effectivePayload(action) as Record<string, unknown>) };
    const changed: string[] = [];
    for (const field of editableFields[action.kind]) {
      if (field in changes && JSON.stringify(changes[field]) !== JSON.stringify(base[field])) {
        base[field] = changes[field];
        changed.push(field);
      }
    }
    if (changed.length === 0) return;
    const edited = parsePayload(action.kind, base);
    statement(db, 'UPDATE proposed_actions SET edited_payload = ? WHERE id = ?').run(
      json(edited),
      id,
    );
    appendAudit(db, 'maintainer', 'action.edited', id, { by, fields: changed });
  }).immediate();
  return getAction(db, id)!;
}

export function approveAction(db: Db, id: string, by: string): StoredAction {
  db.transaction(() => {
    const action = requirePending(db, id);
    // Re-validate right before approval so a bad payload can never be queued.
    parsePayload(action.kind, effectivePayload(action));
    statement(
      db,
      `UPDATE proposed_actions SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?`,
    ).run(by, now(), id);
    appendAudit(db, 'maintainer', 'action.approved', id, { by, kind: action.kind });
  }).immediate();
  return getAction(db, id)!;
}

export function rejectAction(db: Db, id: string, by: string, reason?: string): StoredAction {
  db.transaction(() => {
    const action = requirePending(db, id);
    statement(
      db,
      `UPDATE proposed_actions SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?`,
    ).run(by, now(), id);
    appendAudit(db, 'maintainer', 'action.rejected', id, {
      by,
      kind: action.kind,
      reason: reason?.slice(0, 500) ?? null,
    });
    updateReportStatusFromActions(db, action.reportId);
  }).immediate();
  return getAction(db, id)!;
}

/**
 * Issues are created before pull requests, so a draft PR can link the issue of the same report.
 * Take the oldest approved action that has not started yet and mark it as started.
 * Returns undefined when there is nothing to run.
 */
export function claimApprovedAction(db: Db): StoredAction | undefined {
  return db
    .transaction(() => {
      const row = db
        .prepare(
          `SELECT * FROM proposed_actions WHERE status = 'approved' AND execution_started_at IS NULL
         ORDER BY (kind = 'open_draft_pr') ASC, decided_at ASC LIMIT 1`,
        )
        .get() as ActionRow | undefined;
      if (!row) return undefined;
      statement(db, 'UPDATE proposed_actions SET execution_started_at = ? WHERE id = ?').run(
        now(),
        row.id,
      );
      appendAudit(db, 'tend', 'action.execution_started', row.id, { kind: row.kind });
      return getAction(db, row.id);
    })
    .immediate();
}

/**
 * An action that started but never finished (for example the worker crashed) is marked as
 * failed instead of being run again: running it twice could create duplicate issues.
 */
export function failInterruptedActions(db: Db): number {
  const rows = db
    .prepare(
      `SELECT id FROM proposed_actions WHERE status = 'approved' AND execution_started_at IS NOT NULL`,
    )
    .all() as { id: string }[];
  for (const { id } of rows) {
    markActionFailed(
      db,
      id,
      'The worker stopped while running this action. Check GitHub by hand before trying again.',
    );
  }
  return rows.length;
}

export function markActionExecuted(db: Db, id: string, result: Record<string, unknown>) {
  db.transaction(() => {
    const action = getAction(db, id);
    if (!action || action.status !== 'approved') throw new Error('Action is not approved.');
    statement(
      db,
      `UPDATE proposed_actions SET status = 'executed', result = ?, error = NULL WHERE id = ?`,
    ).run(json(result), id);
    appendAudit(db, 'tend', 'action.executed', id, { kind: action.kind, ...result });
    updateReportStatusFromActions(db, action.reportId);
  }).immediate();
  return getAction(db, id)!;
}

export function markActionFailed(db: Db, id: string, error: string) {
  db.transaction(() => {
    const action = getAction(db, id);
    if (!action || action.status !== 'approved') throw new Error('Action is not approved.');
    statement(db, `UPDATE proposed_actions SET status = 'failed', error = ? WHERE id = ?`).run(
      error.slice(0, 2000),
      id,
    );
    appendAudit(db, 'tend', 'action.failed', id, {
      kind: action.kind,
      error: error.slice(0, 500),
    });
    updateReportStatusFromActions(db, action.reportId);
  }).immediate();
  return getAction(db, id)!;
}

/**
 * A maintainer asks Tend to run a failed action again, for example after a GitHub outage.
 * The action goes back to `approved` with no start time, so the worker picks it up. Its
 * report is reopened if it had been closed as `done`. Only `failed` actions qualify: a
 * pending one still needs a decision, and an executed one must not run twice.
 */
export function retryFailedAction(db: Db, id: string, by: string): StoredAction {
  db.transaction(() => {
    const action = getAction(db, id);
    if (!action) throw new Error('Action not found.');
    if (action.status !== 'failed') {
      throw new Error(`This action is ${action.status}; only failed actions can be retried.`);
    }
    const report = getReport(db, action.reportId);
    if (report?.status === 'rejected') {
      throw new Error('The report was rejected, so its actions cannot run.');
    }
    statement(
      db,
      `UPDATE proposed_actions
       SET status = 'approved', execution_started_at = NULL, decided_by = ?, decided_at = ?
       WHERE id = ?`,
    ).run(by, now(), id);
    appendAudit(db, 'maintainer', 'action.retry_requested', id, {
      by,
      kind: action.kind,
      previousError: action.error?.slice(0, 500) ?? null,
    });
    if (report?.status === 'done') {
      statement(db, `UPDATE reports SET status = 'triaged' WHERE id = ?`).run(report.id);
      appendAudit(db, 'system', 'report.status_changed', report.id, {
        from: 'done',
        to: 'triaged',
      });
    }
  }).immediate();
  return getAction(db, id)!;
}

/**
 * When every action of a triaged report has been decided and run, the report is done
 * (or rejected, if the maintainer rejected everything). Reports that are waiting for the
 * reporter's answer (`needs_info`) stay that way.
 */
export function updateReportStatusFromActions(db: Db, reportId: string): void {
  const report = getReport(db, reportId);
  if (!report || report.status !== 'triaged') return;
  const actions = listActions(db, { reportId });
  if (actions.length === 0) return;
  const open = actions.some((a) => a.status === 'pending' || a.status === 'approved');
  if (open) return;
  const next: ReportStatus = actions.every((a) => a.status === 'rejected') ? 'rejected' : 'done';
  statement(db, 'UPDATE reports SET status = ? WHERE id = ?').run(next, reportId);
  appendAudit(db, 'system', 'report.status_changed', reportId, { from: report.status, to: next });
}

/** Maintainer marks a report as rejected (for example spam). Pending actions are rejected too. */
export function rejectReport(db: Db, reportId: string, by: string): void {
  db.transaction(() => {
    const report = getReport(db, reportId);
    if (!report) throw new Error('Report not found.');
    // Cancel everything that has not started yet, including actions approved earlier but
    // not yet picked up by the worker. Actions already running or finished are left alone.
    const waiting = db
      .prepare(
        `SELECT id, kind FROM proposed_actions
         WHERE report_id = ? AND (status = 'pending' OR (status = 'approved' AND execution_started_at IS NULL))`,
      )
      .all(reportId) as { id: string; kind: ActionKind }[];
    for (const action of waiting) {
      statement(
        db,
        `UPDATE proposed_actions SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?`,
      ).run(by, now(), action.id);
      appendAudit(db, 'maintainer', 'action.rejected', action.id, {
        by,
        kind: action.kind,
        reason: 'Report rejected',
      });
    }
    statement(db, `UPDATE reports SET status = 'rejected' WHERE id = ?`).run(reportId);
    appendAudit(db, 'maintainer', 'report.status_changed', reportId, {
      by,
      from: report.status,
      to: 'rejected',
    });
  }).immediate();
}
