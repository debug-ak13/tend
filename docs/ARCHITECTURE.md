# Architecture

```
reporter ──► apps/web /report ──► SQLite (reports: status "new")
                                        │
                     packages/worker ◄──┘ polls every few seconds
                          │
                          ├─ triage pipeline (packages/core/src/pipeline)
                          │     ├─ GitHub client: list open issues (duplicate check)
                          │     ├─ LLM provider: triage, issue draft, reply draft
                          │     └─ fix drafter: pick files, propose edits (bugs only)
                          │
                          └─ writes ProposedActions (status "pending") + audit events
                                        │
maintainer ──► apps/web /dashboard ─────┤ edit / approve / reject
                                        │
                     packages/worker ◄──┘ runs "approved" actions through the guarded
                                          GitHub client, marks them executed or failed
```

## Packages

| Path              | What it holds                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------- |
| `packages/core`   | Types, zod schemas, SQLite schema and data access, LLM providers, prompts, triage pipeline, GitHub clients, executor. |
| `packages/worker` | A small process that runs the work loop from core.                                                                    |
| `apps/web`        | Next.js app: the public report form and the maintainer dashboard.                                                     |
| `demo-app`        | The small app Tend maintains in the demo, with planted bugs.                                                          |

## Safety model in code

- **Approval queue.** The pipeline only creates `ProposedAction` rows with status `pending`.
  Only a maintainer can move an action to `approved`; only `approved` actions are executed.
- **Narrow GitHub interface.** `GitHubClient` has no merge, close or delete method. The real
  client also blocks those API routes and refuses the default branch and any other repository.
- **Untrusted input.** Reports and GitHub content are put into prompts inside tags with a
  random name, after removing anything that looks like such a tag. The system prompt says the
  content is data. All model output is parsed with zod; unknown fields are dropped.
- **Audit log.** Every state change writes an audit event in the same database transaction.

## Data

SQLite via `better-sqlite3`, WAL mode so the web app and the worker can share the file.
Migrations live in `packages/core/src/db/migrations.ts` and run on startup.
Each migration takes the write lock before checking whether it already ran, so the web app and
the worker can both start on a new database at once. `backupDatabase` and `restoreDatabase`
(`packages/core/src/db/database.ts`) back `npm run backup` and `npm run restore`; see
[OPERATIONS.md](OPERATIONS.md). `GET /health` in the web app checks that the database can be read.

Migrations so far: 1 reports, triage, actions and the audit log; 2 the local GitHub stand-in;
3 maintainer sessions; 4 indexes for the paged report list. The dashboard pages reports 50 at a
time with keyset paging on `(created_at, id)`. Prepared statements are reused per connection
(`db/statements.ts`). `npm run bench` measures these queries; see
[completion/PERFORMANCE.md](completion/PERFORMANCE.md).

## Web interface (there is no JSON API)

The web app has pages, one plain HTTP endpoint and Next.js server actions. Nothing else listens.

| Route or action                                                                           | Who                                                                 | What it does                                                                            |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `GET /health`                                                                             | anyone                                                              | 200 with `{"status":"ok"}` when the database can be read, 503 otherwise                 |
| `/report`, `/report/thanks`                                                               | anyone                                                              | The report form                                                                         |
| `/dashboard/login`                                                                        | anyone                                                              | Sign-in                                                                                 |
| `/dashboard`, `/dashboard/...`                                                            | maintainer, or anyone when `TEND_PUBLIC_DASHBOARD=true` (read only) | Reports, one report, the audit log, the local GitHub view                               |
| `submitReport`                                                                            | anyone (rate-limited)                                               | Stores a report with status `new`                                                       |
| `login`, `logout`                                                                         | anyone / maintainer                                                 | Starts or ends a server-side session                                                    |
| `saveActionEdit`, `decideAction`, `rejectWholeReport`, `retryReportTriage`, `retryAction` | maintainer                                                          | Edit, approve or reject an action; reject a report; try triage or a failed action again |

Every maintainer action checks the session first (`requireMaintainer` in `lib/auth.ts`).

## Sessions and headers

- **Sessions.** A cookie `id.expiry.signature`, signed with HMAC-SHA256 using
  `TEND_SESSION_SECRET` over the id, the expiry and a scrypt fingerprint of the admin password.
  Each session is also a row in `maintainer_sessions`, so signing out ends it on the server, and
  changing the password ends every session. Lifetime: 12 hours.
- **Headers.** `apps/web/proxy.ts` sets a Content-Security-Policy with a fresh nonce on each
  request. Pages therefore render per request (`connection()` in the root layout).
  `next.config.ts` adds `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`,
  `Cross-Origin-Opener-Policy` and `Permissions-Policy`.

## Failures of outside services

| Service        | Time limit                     | Tried again                                                                                 | Then                                                                                    |
| -------------- | ------------------------------ | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Language model | `TEND_LLM_TIMEOUT_MS` (10 min) | Dropped connection, 408/409/425/429/5xx/529: 2 more times, honouring `Retry-After`          | The fallback model, if set. Otherwise the triage attempt fails (3 attempts per report). |
| GitHub, reads  | 30 s per request               | 5xx, dropped connection, timeout: 2 more times. Rate limit: after the reset, if within 60 s | The action or triage step fails with the reason.                                        |
| GitHub, writes | 30 s per request               | Rate limit only (the request was refused, so nothing happened)                              | The action is marked failed; a maintainer can try it again.                             |

The worker stops cleanly on SIGTERM or SIGINT. It finishes the step it is on, for up to 25
seconds, and starts nothing new.
