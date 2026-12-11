// SPDX-License-Identifier: MPL-2.0
//
// Database migrations. Each entry runs once, in order, inside a transaction.
// To change the schema, append a new migration. Never edit one that has shipped.

export interface Migration {
  version: number;
  description: string;
  sql: string;
}

export const migrations: Migration[] = [
  {
    version: 1,
    description: 'Reports, triage results, proposed actions and the audit log',
    sql: `
      CREATE TABLE reports (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        reporter_name TEXT,
        reporter_contact TEXT,
        text TEXT NOT NULL,
        detected_language TEXT,
        status TEXT NOT NULL CHECK (status IN ('new','triaged','needs_info','done','rejected')),
        triage_attempts INTEGER NOT NULL DEFAULT 0,
        last_error TEXT
      );
      CREATE INDEX reports_status ON reports (status);

      CREATE TABLE triages (
        report_id TEXT PRIMARY KEY REFERENCES reports (id),
        category TEXT NOT NULL CHECK (category IN ('bug','question','feature','spam')),
        confidence REAL NOT NULL,
        summary TEXT NOT NULL,
        duplicate_of_issue INTEGER,
        missing_info_questions TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE proposed_actions (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL REFERENCES reports (id),
        kind TEXT NOT NULL CHECK (kind IN ('create_issue','open_draft_pr','reply_to_reporter','ask_followup')),
        payload TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','executed','failed')),
        created_at TEXT NOT NULL,
        decided_by TEXT,
        decided_at TEXT,
        edited_payload TEXT,
        execution_started_at TEXT,
        result TEXT,
        error TEXT
      );
      CREATE INDEX proposed_actions_report ON proposed_actions (report_id);
      CREATE INDEX proposed_actions_status ON proposed_actions (status);

      CREATE TABLE audit_events (
        id TEXT PRIMARY KEY,
        seq INTEGER NOT NULL,
        at TEXT NOT NULL,
        actor TEXT NOT NULL CHECK (actor IN ('tend','maintainer','system')),
        event TEXT NOT NULL,
        ref_id TEXT NOT NULL,
        details TEXT NOT NULL
      );
      CREATE INDEX audit_events_ref ON audit_events (ref_id);
      CREATE UNIQUE INDEX audit_events_seq ON audit_events (seq);
    `,
  },
  {
    version: 2,
    description: 'Local stand-in for GitHub, used when TEND_GITHUB_MODE=local',
    sql: `
      CREATE TABLE local_github_items (
        number INTEGER PRIMARY KEY,
        type TEXT NOT NULL CHECK (type IN ('issue','pull')),
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        labels TEXT NOT NULL DEFAULT '[]',
        state TEXT NOT NULL DEFAULT 'open',
        head TEXT,
        base TEXT,
        draft INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE local_github_branches (
        name TEXT PRIMARY KEY,
        from_ref TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE local_github_files (
        branch TEXT NOT NULL,
        path TEXT NOT NULL,
        content TEXT NOT NULL,
        commit_message TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (branch, path)
      );
    `,
  },
  {
    version: 3,
    description: 'Maintainer sessions, so signing out ends a session on the server',
    sql: `
      CREATE TABLE maintainer_sessions (
        id TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at INTEGER NOT NULL,
        ended_at TEXT
      );
      CREATE INDEX maintainer_sessions_expires ON maintainer_sessions (expires_at);
    `,
  },
  {
    version: 4,
    description: 'Indexes for the paged report list and per-report action counts',
    sql: `
      CREATE INDEX reports_created ON reports (created_at, id);
      CREATE INDEX reports_status_created ON reports (status, created_at, id);
      CREATE INDEX proposed_actions_status_report ON proposed_actions (status, report_id);
    `,
  },
];
