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
