# Phase 0: discovery and baseline

Date: 2026-12-11. Branch `completion/phases-0-12`, cut from `main` at `4d33fdd` (tag
`v0.1.0-rc.1`). This audit re-checks the code itself. Earlier reports
([docs/STATUS.md](../STATUS.md), [docs/execution/](../execution/ROADMAP.md)) were used only as a
list of claims to check, not as evidence.

## Baseline checks (run on the unchanged branch)

| Check                       | Command                         | Result                                         |
| --------------------------- | ------------------------------- | ---------------------------------------------- |
| Lint and formatting         | `npm run lint`                  | exit 0                                         |
| Type check (all workspaces) | `npm run typecheck`             | exit 0                                         |
| Tests                       | `npm test`                      | core 97 passed (11 files), web 18 passed (2)   |
| Dependency audit            | `npm audit`                     | 0 vulnerabilities                              |
| Secret scan, full history   | `gitleaks git --no-banner -v .` | 29 commits scanned, no leaks                   |
| Tooling present             | `node -v`, `docker version`     | Node 26.15.0, Docker 29.9.3 (Linux containers) |
| Local model                 | `GET localhost:11434/api/tags`  | `qwen2.5:7b-instruct` available (CPU only)     |

## What the repository contains

- `packages/core` (about 3,100 lines): types and zod schemas, SQLite store with migrations, the
  triage pipeline, prompts, two LLM providers, a guarded GitHub client (real and local
  stand-in), the fix drafter, the executor and the worker loop.
- `apps/web`: Next.js 16 app with the public report form, the sign-in page, and the maintainer
  dashboard. It holds the approval queue, the GitHub view and the audit log.
- `packages/worker`: starts the worker loop from core.
- `eval/`: a scored evaluation against a real model (14 cases).
- `demo-app/`: the small target app with planted bugs.
- `scripts/`: demo seed, backup, restore.
- Docker: one image for web and worker, Compose file with an optional Ollama service.
- CI: one GitHub Actions job (lint, typecheck, test, build).

## What was confirmed working (by reading code and the tests above)

- Every server action that changes data starts with `requireMaintainer()`. A test that scans
  the source of `apps/web/app/actions.ts` enforces this.
- The real GitHub client blocks merges, deletes, edits to issues, non-draft PRs, writes to the
  default branch and requests for other repositories, in a request hook.
- Proposed file edits are checked against a path guard. The executor re-applies the reviewed
  edits and refuses if the code changed since drafting.
- Every state change writes an audit event in the same transaction.
- Migrations take the write lock before checking what ran. Backup and restore are covered by
  tests.

## Findings

Severity: **High** breaks a core promise; **Medium** is a real gap in a workflow or in safety;
**Low** is polish, documentation or verification. No finding was High.

| ID   | Area           | Finding                                                                                                                                                                                                                                                                                           | Severity |
| ---- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| A-01 | LLM            | No retry on short-lived failures (HTTP 429, 5xx, Anthropic 529, dropped connections). One blip uses up one of the three triage attempts.                                                                                                                                                          | Medium   |
| A-02 | LLM            | The Anthropic provider does not notice an answer cut off at `max_tokens` (`stop_reason`), so it fails later as "not JSON" with no hint why.                                                                                                                                                       | Low      |
| A-03 | LLM            | No fallback: if the configured model is down, triage fails even when a second endpoint is available.                                                                                                                                                                                              | Low      |
| A-04 | GitHub         | No handling of rate limits or 5xx, and no request timeout. `listOpenIssues` reads one page of 100, so duplicates among older issues are never found.                                                                                                                                              | Medium   |
| A-05 | GitHub         | `OctokitGitHubClient` is tested against a fake GitHub API (`guards.test.ts`), but only on the success path. Paging, rate-limit answers, 5xx answers and timeouts are untested. (A first draft of this audit wrongly said the client had no HTTP tests; corrected after reading `guards.test.ts`.) | Medium   |
| A-06 | Workflow       | A failed action cannot be retried. The message for an interrupted action tells the maintainer to try again, but there is no way to.                                                                                                                                                               | Medium   |
| A-07 | Security       | Signing out deletes the cookie but the token stays valid until it expires (12 h). Changing the admin password does not end existing sessions.                                                                                                                                                     | Medium   |
| A-08 | Security       | No Content-Security-Policy header.                                                                                                                                                                                                                                                                | Low      |
| A-09 | Dashboard      | The report list shows only the newest 200 reports, with no paging. It runs one triage query per row.                                                                                                                                                                                              | Low      |
| A-10 | Worker         | On SIGTERM the worker exits at once, even in the middle of an action. That action is then marked failed on the next start. This is safe, but it can be avoided.                                                                                                                                   | Low      |
| A-11 | Verification   | Real GitHub, Anthropic and GPU checks are described in prose only; there is no script to run them.                                                                                                                                                                                                | Medium   |
| A-12 | Accessibility  | No automated accessibility check and no written screen-reader procedure.                                                                                                                                                                                                                          | Low      |
| A-13 | Performance    | No benchmark of any path.                                                                                                                                                                                                                                                                         | Low      |
| A-14 | Docs           | No configuration reference, security policy, contributor guide, testing guide, deployment guide or troubleshooting page.                                                                                                                                                                          | Low      |
| A-15 | Docs           | `KICKOFF_PROMPT.md` points to `docs/MVP_PROMPTS.md`, which is not in the repository.                                                                                                                                                                                                              | Low      |
| A-16 | Infrastructure | The Docker image is not built in CI. It has been run only on Docker Desktop for Windows, which runs Linux containers inside a VM.                                                                                                                                                                 | Low      |
| A-17 | Product limits | Things that work as designed: rate limits live in memory, one per process. Without `TEND_TRUST_PROXY` the whole server shares one limit. With the public dashboard on, visitors see report text but not contact details. Each needs a clear statement.                                            | Low      |

## Duplicated or unnecessary parts

- `docs/DECISIONS.md` (product decisions D1–D30) and `docs/execution/DECISIONS.md` (working
  decisions E1–E5) cover different things and are kept. `docs/completion/` links to both instead
  of copying them.
- `KICKOFF_PROMPT.md` and `CLAUDE.md` are build instructions from the project's history, not
  product documentation. They are kept as history (see A-15).
- No duplicated code was found. The local and real GitHub clients share one interface and one
  guard wrapper.

Requirements and their status are tracked in [MASTER-ROADMAP.md](MASTER-ROADMAP.md).
