# Final completion report

Date: 2026-12-11. Branch `completion/phases-0-12`, cut from `main` at `4d33fdd` (tag
`v0.1.0-rc.1`). Everything is committed locally. **Nothing was pushed, merged or deployed.** The
evidence for each requirement is in [MASTER-ROADMAP.md](MASTER-ROADMAP.md). This report
summarises it and does not repeat it.

## 1. Executive summary

All 40 product requirements are implemented. 38 have a named test or a recorded command that
passed on this branch. Two are only partly verified:

- R21: the public dashboard hiding personal details has no page test.
- R34: the new Docker CI workflow has not run on GitHub, because this work may not push.

None of the five external validations could be done here; they need things this work does not
have:

| Check               | Needs        |
| ------------------- | ------------ |
| Real GitHub API     | A token      |
| Real Anthropic API  | A paid key   |
| Evaluation on a GPU | A GPU        |
| Run on native Linux | A Linux host |
| Screen-reader pass  | A person     |

Each has a runnable procedure. Two have partial runs:

- **7B model:** evaluated on a CPU (13 cases).
- **Docker:** run on Docker Desktop.

Main results:

- Model and GitHub calls now survive short outages and rate limits.
- Failed actions can be retried.
- Signing out really ends a session.
- Every page sends a nonce-based Content-Security-Policy.
- The worker stops cleanly.
- The dashboard is paged and 40× faster at 10,000 reports.
- A full set of operator and contributor guides.

| Measure                | Result                                     |
| ---------------------- | ------------------------------------------ |
| Implementation         | 40 of 40 requirements (100 %)              |
| Automated verification | 38 of 40 (95 %)                            |
| External validation    | 0 of 5 (0 %); X3 and X4 have partial runs  |
| Production deployment  | 0 %: prepared, not deployed (out of scope) |

## 2. Baseline

At `4d33fdd` ([PHASE-00-AUDIT.md](PHASE-00-AUDIT.md)) everything passed:

- lint and typecheck;
- tests: 97 in core and 18 in web, 115 in total;
- `npm audit`: 0 vulnerabilities;
- gitleaks: 29 commits, no leaks.

The audit recorded 17 findings, A-01 to A-17, none of them High.

## 3. Phases

| Phase              | Outcome                                                                                                                                                                                                      |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0 Audit            | [PHASE-00-AUDIT.md](PHASE-00-AUDIT.md): baseline and findings A-01 to A-17.                                                                                                                                  |
| 1 Requirements     | [PRODUCT-REQUIREMENTS.md](PRODUCT-REQUIREMENTS.md): R1–R40 with acceptance criteria, and external checks X1–X5.                                                                                              |
| 2 Architecture     | No restructuring was needed. Additions follow the existing layout: core holds the logic, the web app only talks to the database, the worker runs the loop. [ARCHITECTURE.md](../ARCHITECTURE.md) is updated. |
| 3 Functionality    | Retrying a failed action (A-06), server-side sessions (A-07), dashboard paging (A-09).                                                                                                                       |
| 4 Integrations     | Model retries, cut-off detection and a fallback model (A-01 to A-03). GitHub: time limits, rate limits, paging and contract tests (A-04, A-05). `validate:llm` and `validate:github` (A-11).                 |
| 5 Model evaluation | 7B on a CPU, all 13 cases ([EVALUATION.md](../EVALUATION.md), run 4). A GPU script, `scripts/eval-gpu.sh`, not run: no GPU.                                                                                  |
| 6 Security         | Threat model and protections in [SECURITY.md](../SECURITY.md). Content-Security-Policy (A-08). Fixes listed in §7.                                                                                           |
| 7 Testing          | 115 → 186 tests. [TESTING.md](../TESTING.md).                                                                                                                                                                |
| 8 Infrastructure   | Clean worker stop (A-10), a Docker CI workflow (A-16), a production overlay with Caddy and HSTS ([DEPLOYMENT.md](../DEPLOYMENT.md)).                                                                         |
| 9 Accessibility    | Lighthouse 100 on four pages. Keyboard order checked. A screen-reader procedure ([ACCESSIBILITY.md](../ACCESSIBILITY.md), A-12).                                                                             |
| 10 Performance     | `npm run bench`, two dashboard fixes, new indexes and statement reuse ([PERFORMANCE.md](PERFORMANCE.md), A-13).                                                                                              |
| 11 Documentation   | Guides for configuration, deployment, security, testing, troubleshooting and accessibility, plus CONTRIBUTING and SECURITY policy (A-14). A-15 is explained in the README, under "Private files".            |
| 12 Acceptance      | Two independent code reviews (§7), the full gates (§6), this report.                                                                                                                                         |

## 4. Major changes

- `packages/core/src/llm/providers.ts`:
  - retries with back-off and `Retry-After`;
  - answers cut off at the token limit are detected;
  - `FallbackProvider`;
  - `TEND_LLM_MAX_RETRIES` and `TEND_LLM_FALLBACK_*`.
- `packages/core/src/github/octokit.ts`:
  - a 30 s time limit per request;
  - the guard and the retries run in one request hook;
  - paging up to 1,000 issues or 30 pages;
  - the guard covers full URLs;
  - `TEND_GITHUB_API_URL`.
- Retrying a failed action: `retryFailedAction`, a "Try again" button, and a new branch for a
  retried pull request.
- Server-side sessions (migration 3, `sessions.ts`). The cookie signature includes a scrypt
  fingerprint of the password, so changing the password ends every session.
- `apps/web/proxy.ts`: a Content-Security-Policy with a per-request nonce. Inline styles were
  removed. COOP and Permissions-Policy headers were added.
- The worker stops cleanly: it checks `shouldStop` before each step, waits up to 25 s, and the
  Compose file sets `init: true` and a 30 s grace period.
- Dashboard: keyset paging, a single query with a join, and counts instead of whole lists.
  Migration 4 adds indexes. `db/statements.ts` reuses prepared statements.

## 5. Files

`git diff --name-status 4d33fdd..HEAD`: 33 files added and 37 changed. None were removed.

- **Added:**
  - code: `apps/web/proxy.ts`, `apps/web/app/icon.svg`, `packages/core/src/sessions.ts`,
    `packages/core/src/db/statements.ts`;
  - tests: 7 new test files;
  - scripts: `validate-github.ts`, `validate-llm.ts`, `sim/fake-github.ts`, `bench.ts`,
    `eval-gpu.sh`, `tsconfig.json`;
  - Docker and CI: `deploy/Caddyfile`, `deploy/docker-compose.prod.yml`,
    `.github/workflows/docker.yml`;
  - documentation: `CONTRIBUTING.md`, `SECURITY.md`, 7 guides in `docs/`, 5 files in
    `docs/completion/`.
- **Changed:** the store, executor, worker, triage, config, runtime and migrations in core; the
  web app's actions, pages, auth, session, CSS and config; `docker-compose.yml`,
  `.env.example` and `package.json`; README, STATUS, ARCHITECTURE, OPERATIONS, EVALUATION and
  BLOCKERS.

## 6. Tests and checks, with exact commands

**Full gates.** Run once on `27ba9ac`, from a fresh `npm ci`
(scratch log, 2026-12-11 12:42–12:47):

| Command                                            | Result                                                                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `npm ci`                                           | exit 0, 0 vulnerabilities                                                                                                            |
| `npm run lint`                                     | exit 1: one doc not formatted; fixed, then exit 0                                                                                    |
| `npm run typecheck`                                | exit 0                                                                                                                               |
| `npm test`                                         | core 156/156 (17 files), web 28/28 (3 files)                                                                                         |
| `npm run build -w @tend/web`                       | exit 0                                                                                                                               |
| `npm audit`                                        | 0 vulnerabilities                                                                                                                    |
| `gitleaks git --no-banner .`                       | 41 commits, no leaks                                                                                                                 |
| `gitleaks dir --redact .` (includes ignored files) | 10 findings, all in git-ignored files: `.next/` build output (Next.js preview keys) and the throwaway local `.env`. Nothing tracked. |

**After the second review's fixes.** These changes touched only the executor, tests and
documents. Rerun on the final tree:

- `npm run lint`: exit 0.
- `npm run typecheck`: exit 0.
- `npm test`: core 157/157, web 29/29.

**Checks against real services or the running app:**

| Command or action                                                                                           | Result                                                                                                       |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run validate:llm` (Ollama, qwen2.5:7b-instruct, CPU)                                                   | ALL PASSED: plain answer 14 s, JSON schema 89 s, Greek triage 620 s                                          |
| `TEND_LLM_MODEL=qwen2.5:7b-instruct npm run eval`                                                           | exit 0, 13 cases. Category 13/13, language 13/13, duplicates 1/4                                             |
| `npm run validate:github -- --write` against `scripts/sim/fake-github.ts`                                   | ALL PASSED, 10 steps. **A simulation, not GitHub.** With a wrong token, 5 steps fail with "Bad credentials". |
| `npm run bench`                                                                                             | See [PERFORMANCE.md](PERFORMANCE.md)                                                                         |
| `docker compose -p tend-cp build`, `up -d`                                                                  | Built; web `healthy`; both containers run as uid 1000                                                        |
| `curl -sI http://127.0.0.1:3000/report`                                                                     | CSP with a nonce, X-Frame-Options, COOP, Permissions-Policy                                                  |
| In a browser, on the Docker build: report, sign-in, dashboard, triage by the worker, approve, audit log     | Every step worked. No CSP errors in the console. The audit log shows `session.started` as "Sign-in".         |
| `docker compose stop worker`                                                                                | "stopped cleanly", exit code 0, about 1 s                                                                    |
| `docker compose exec web npm run backup`                                                                    | "Backup written and checked"                                                                                 |
| Lighthouse through Chrome DevTools, on four pages                                                           | Accessibility 100 on each. See [ACCESSIBILITY.md](../ACCESSIBILITY.md).                                      |
| Rebuilt image with the final code (`docker compose -p tend-cp up -d --build`), then Lighthouse on `/report` | Web `healthy`; `/report` 100 in every category, 0 failed audits                                              |

## 7. Security findings and fixes

| Finding                                                                                  | Source                    | Fix                                                                          |
| ---------------------------------------------------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------- |
| A copied session cookie kept working after sign-out; a new password did not end sessions | A-07                      | Sessions stored on the server; password fingerprint in the signature         |
| No Content-Security-Policy                                                               | A-08                      | Nonce-based CSP; inline styles removed                                       |
| Full next-page URLs could point at another host for GET requests                         | Found while adding paging | The guard checks the host and refuses `..`, `%2e` and `%2f` in every request |
| A retried pull request always failed ("branch exists")                                   | First review              | A new `-retry-N` branch, kept within the guard's length limit                |
| PRs counted toward the 1,000-issue limit of the duplicate check                          | First review              | Only issues count; a 30-page limit bounds the requests                       |
| The fallback session secret could differ between module copies                           | First review              | Kept on `globalThis`                                                         |
| The production overlay sent Anthropic requests to the `ollama` host                      | Second review             | The base-URL default was removed                                             |
| The Secure-cookie and health-check paths had no tests                                    | Second review             | Tests added                                                                  |

**Accepted and documented** ([SECURITY.md](../SECURITY.md), "Limits"):

- A sign-in lockout can be caused on purpose. It is the cost of the global limit against
  password guessing.
- One shared maintainer account.
- Data at rest is not encrypted.
- Approval quality depends on the reviewer.

## 8. Performance

Measured at 10,000 reports:

| Path                        | Before  | After   |
| --------------------------- | ------- | ------- |
| Dashboard queries           | 123 ms  | 2.9 ms  |
| Audit page                  | 113 ms  | 4.2 ms  |
| Saving one report           | 5.1 ms  | 3.0 ms  |
| Resident memory, end of run | 1.65 GB | 0.38 GB |

Idle containers: web 132 MiB, worker 38 MiB. Details are in [PERFORMANCE.md](PERFORMANCE.md).
The language model dominates real latency: a median of 55 s per report for 7B on a CPU.

## 9. Infrastructure

- **Worker:** the container runs `node --import tsx` with `init: true` and a 30-second grace
  period.
- **CI:**
  - `ci.yml`: lint, typecheck, tests and the build. It runs on pull requests and on pushes to
    `main`.
  - `docker.yml` (new): runs when the image files or `deploy/` change. It validates the
    overlay, builds the image and checks health, non-root users and the CSP. It also checks
    that the worker starts and stops cleanly.
- **Production:** the `deploy/` overlay (Caddy, HSTS, `TEND_TRUST_PROXY`) passes
  `docker compose config`. It needs Compose 2.24.4 or later. It has not been deployed.
- **Image size:** 1.4 GB. A slimmer multi-stage build is a follow-up.

## 10. Accessibility

Lighthouse accessibility scored 100 on `/report`, the sign-in page, the dashboard and a report
page.

- The only failed audit was "errors in console" on `/report`: `favicon.ico` returned 404. An
  icon was added. After rebuilding the image, Lighthouse on `/report` (navigation, mobile) gave
  100 in every category, with 0 failed audits.
- Keyboard order and the 3 px focus outline were checked on a report page.
- Secondary text is 13.6–16.2 px. It is recorded as a point to review.
- The screen-reader pass is X5.

## 11. External blockers

| #   | Blocked            | Procedure                                                 |
| --- | ------------------ | --------------------------------------------------------- |
| X1  | Real GitHub API    | `npm run validate:github -- --write` on a test repository |
| X2  | Real Anthropic API | `TEND_LLM_PROVIDER=anthropic … npm run validate:llm`      |
| X3  | 7B on a GPU        | `scripts/eval-gpu.sh`                                     |
| X4  | Native Linux       | Push the branch; `docker.yml` runs on the pull request    |
| X5  | Screen reader      | [ACCESSIBILITY.md](../ACCESSIBILITY.md), manual check     |

Causes and owners are in [execution/BLOCKERS.md](../execution/BLOCKERS.md).

## 12. Remaining actions

- **Owner decisions:**
  - push this branch and open a pull request;
  - turn on GitHub's private vulnerability reporting (it was off on 2026-12-11; SECURITY.md
    points to it);
  - decide whether to trade the sign-in lockout for weaker guessing protection.
- **Follow-ups:**
  - a multi-stage Docker image;
  - a page test for the public dashboard's hidden fields (R21);
  - review the secondary text sizes;
  - model quality: duplicates, over-asked follow-ups, Greek replies.

## 13. Verified completion percentage

| Measure                | Percentage |
| ---------------------- | ---------- |
| Implementation         | 100 %      |
| Automated verification | 95 %       |
| External validation    | 0 %        |
| Production deployment  | 0 %        |

These are not combined into one number on purpose: each answers a different question.

## 14. Exact git state

See the session's closing report for the final commit hash, which this file cannot contain.

- Branch: `completion/phases-0-12`, local only, 14 commits on top of `4d33fdd`.
- `main` is unchanged, and nothing was pushed.
- Git identity on every commit: "Alexandros Kaisis" `<change-me@example.invalid>`, as instructed.
- Commit `43d38a2` does not build on its own: its `retryAction` import is exported only in the
  next commit, `b7e62c7`. The commit was left as it is, not rewritten.

## 15. Next steps

1. Review this branch, then push it and open a pull request. `docker.yml` will then run on
   Linux (X4).
2. Create the demo repository and a fine-grained token, then run `validate:github --write` (X1).
3. If wanted, run `validate:llm` with an Anthropic key (X2), and `eval-gpu.sh` on a GPU (X3).
4. A 15-minute screen-reader pass (X5).
