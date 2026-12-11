# Final completion report

Date: 2026-12-11. Branch `completion/phases-0-12`, cut from `main` at `4d33fdd` (tag
`v0.1.0-rc.1`). At the owner's request the branch was pushed at `093480b` and opened as
[pull request #1](https://github.com/debug-ak13/tend/pull/1); the finalization commit described
in §16 is local only. **Nothing was merged or deployed, and `main` is unchanged.** The evidence
for each requirement is in [MASTER-ROADMAP.md](MASTER-ROADMAP.md). This report summarises it and
does not repeat it.

## 1. Executive summary

All 40 product requirements are implemented, and all 40 now have a named test or a recorded
command that passed on this branch. The last two gaps were closed in the finalization (§16):

- R21: a render test of the report page as a visitor and as a maintainer, plus a test of who
  gets the visitor role.
- R34: both CI workflows passed on GitHub's `ubuntu-latest` for pull request #1.

Of the five external validations, one passed and one passed in part:

| Check              | State                                                         | Still needs                   |
| ------------------ | ------------------------------------------------------------- | ----------------------------- |
| X1 Real GitHub API | Read-only steps passed against api.github.com; writes not run | A disposable test repository  |
| X2 Real Anthropic  | Not run                                                       | A paid key                    |
| X3 7B on a GPU     | Not run; a CPU run exists (13 cases)                          | A GPU                         |
| X4 Native Linux    | **Passed** (Docker workflow on `ubuntu-latest`)               | —                             |
| X5 Screen reader   | Not run                                                       | A person with a screen reader |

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
| Automated verification | 40 of 40 (100 %)                           |
| External validation    | 1 of 5 (20 %); X1 read part passed         |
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
| 7 Testing          | 115 → 191 tests. [TESTING.md](../TESTING.md).                                                                                                                                                                |
| 8 Infrastructure   | Clean worker stop (A-10), a Docker CI workflow (A-16), a production overlay with Caddy and HSTS ([DEPLOYMENT.md](../DEPLOYMENT.md)).                                                                         |
| 9 Accessibility    | Lighthouse 100 on four pages. Keyboard order checked. A screen-reader procedure ([ACCESSIBILITY.md](../ACCESSIBILITY.md), A-12).                                                                             |
| 10 Performance     | `npm run bench`, two dashboard fixes, new indexes and statement reuse ([PERFORMANCE.md](PERFORMANCE.md), A-13).                                                                                              |
| 11 Documentation   | Guides for configuration, deployment, security, testing, troubleshooting and accessibility, plus CONTRIBUTING and SECURITY policy (A-14). A-15 is explained in the README, under "Private files".            |
| 12 Acceptance      | Two independent code reviews (§7), the full gates (§6), this report; finalization in §16.                                                                                                                    |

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

`git diff --name-status 4d33fdd..HEAD`: 35 files added and 37 changed. None were removed.

- **Added:**
  - code: `apps/web/proxy.ts`, `apps/web/app/icon.svg`, `packages/core/src/sessions.ts`,
    `packages/core/src/db/statements.ts`;
  - tests: 9 new test files;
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
| `npm run validate:github` (read-only) against api.github.com, on `debug-ak13/tend` and `vitest-dev/vitest`  | ALL PASSED, 6 of 6 on each; 396 open issues paged on the second. Write steps not run.                        |
| GitHub Actions on PR #1, head `093480b`: `ci.yml` run 48768363324, `docker.yml` run 48768363350             | Both succeeded on `ubuntu-latest`; every step green                                                          |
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

| #   | Blocked            | Procedure                                                                                                                                                                                                                                                        |
| --- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| X1  | GitHub writes      | Create a throwaway public repository, a fine-grained token for it only (Issues, Contents, Pull requests: read and write), then `TEND_GITHUB_TOKEN=… TEND_TARGET_REPO=owner/name npm run validate:github -- --write`. Delete the repository and token afterwards. |
| X2  | Real Anthropic API | `TEND_LLM_PROVIDER=anthropic TEND_LLM_API_KEY=… TEND_LLM_MODEL=… npm run validate:llm` (three short calls)                                                                                                                                                       |
| X3  | 7B on a GPU        | `scripts/eval-gpu.sh` on a machine with an NVIDIA GPU; add the result to EVALUATION.md                                                                                                                                                                           |
| X5  | Screen reader      | The 15-minute procedure in [ACCESSIBILITY.md](../ACCESSIBILITY.md), with NVDA or VoiceOver                                                                                                                                                                       |

X4 is done. The `ollama` profile on Linux is still unrun (BLOCKERS B4).

Causes and owners are in [execution/BLOCKERS.md](../execution/BLOCKERS.md).

## 12. Remaining actions

- **Owner decisions:**
  - review and merge pull request #1 (squash-merging also removes the non-building commit, §16);
  - turn on GitHub's private vulnerability reporting (it was off on 2026-12-11; SECURITY.md
    points to it);
  - decide whether to trade the sign-in lockout for weaker guessing protection.
- **Follow-ups:**
  - a multi-stage Docker image;
  - review the secondary text sizes;
  - model quality: duplicates, over-asked follow-ups, Greek replies.

## 13. Verified completion percentage

| Measure                | Percentage |
| ---------------------- | ---------- |
| Implementation         | 100 %      |
| Automated verification | 100 %      |
| External validation    | 20 %       |
| Production deployment  | 0 %        |

These are not combined into one number on purpose: each answers a different question.

## 14. Exact git state

See the session's closing report for the final commit hash, which this file cannot contain.

- Branch: `completion/phases-0-12`, 15 commits on top of `4d33fdd`. The first 14 (to
  `093480b`) are on GitHub as pull request #1; the 15th, the finalization, is local only.
- Local checkpoint: branch `checkpoint/pre-finalization` at `093480b`.
- `main` (local and GitHub) is unchanged at `4d33fdd`.
- Git identity on every commit: "Alexandros Kaisis" `<change-me@example.invalid>`, as instructed.

## 15. Next steps

1. Push the finalization commit to pull request #1 (CI runs again), review, and squash-merge.
2. Create a throwaway repository and a fine-grained token, then run `validate:github --write` (X1).
3. If wanted, run `validate:llm` with an Anthropic key (X2), and `eval-gpu.sh` on a GPU (X3).
4. A 15-minute screen-reader pass (X5).
5. Turn on private vulnerability reporting, and decide on the `.env` follow-ups in §16.

## 16. Finalization (2026-12-11, after the pull request was opened)

**Resolved**

- **R21.** `apps/web/test/report-page.test.ts` renders the report page as a visitor and as a
  maintainer. `apps/web/test/viewer.test.ts` checks that someone without a session is a visitor
  only when `TEND_PUBLIC_DASHBOARD=true`, and is sent to sign in otherwise. Each test was seen to
  fail when the code was broken on purpose (contact shown to visitors; dashboard always public),
  and the code was then restored. An independent review of the page test found no way for it to
  pass while the HTML leaks details, and two gaps: the role was mocked (fixed by `viewer.test.ts`)
  and props passed to client components are not checked (now a rule in the test's header).
- **R34 and X4.** Pushing the branch ran both workflows on GitHub's Linux runners; both passed.
- **X1, read part.** See §6. Writes need a repository Tend may write to; none was created, since
  that is an outward-facing action the owner has not asked for.

**Not possible here:** X2 (paid key), X3 (`nvidia-smi` is not present on this machine), X5 (needs
a person), X1 writes.

**Commit `43d38a2` does not build on its own.** Checked with `git grep`:
`apps/web/components/ActionProposal.tsx` imports `retryAction` from `@/app/actions` at
`43d38a2`, but `apps/web/app/actions.ts` first exports it at `b7e62c7`. (Found by reading the
code; that commit was not compiled on its own.) Fixing it means rewriting history on a branch
that is now on GitHub, which needs a force-push. That is not safe or justified for a
one-commit gap that every later commit fixes. Recommended instead: squash-merge pull request #1.

**The overwritten `.env` (security incident assessment).** What the evidence shows:

- The release-candidate work deleted its test `.env` on 2026-12-10 at 17:35 UTC (session
  transcript and shared hand-over note).
- On 2026-12-11 at 10:17 UTC a command of this work ran `ls .env`, which printed `.env`, then
  wrote a throwaway file over it. So a file existed and was replaced. Its contents were never
  printed or read by any recorded tool call; only its name was listed.
- No Claude session transcript under this user's projects records a write to that file between
  those two times. Who created it, and what it held, cannot be established. **Its contents are
  not reconstructed here.**
- Exposure: overwriting destroys data but does not disclose it. `.env` is git-ignored
  (`.gitignore` line 2) and excluded from Docker builds (`.dockerignore` lines 5–6), and
  `gitleaks git` found no leaks on 2026-12-11. No path by which its values left the machine was
  found. If it was loaded into the local `tend-cp` containers, those containers, their images and
  their volume were removed on 2026-12-11.
- Recovery: Volume Shadow Copy could not be queried without administrator rights ("Initialization
  failure"); a File History key exists, but whether it covers `C:\self` was not checked.
- **Rotation:** if that file held a GitHub token or a model API key, revoke it and issue a new
  one, not because it leaked, but because the value is lost and a live credential nobody holds
  should not stay valid. A local `TEND_ADMIN_PASSWORD` or `TEND_SESSION_SECRET` needs only a new
  value. The throwaway values this work generated were used only on this machine, against
  containers that no longer exist; they need no rotation.
- **A second `.env` appeared** after this work deleted its own at 10:51 UTC: another session
  saw no file at 10:51:52 UTC, and a file was written at 10:54:40 UTC. It has the same six keys
  and the same value lengths as this work's throwaway file (local settings, no GitHub token). No
  recorded tool call wrote it. It was left untouched, as instructed.

**Checks after the finalization:** see the commit message of the finalization commit for the
exact gate results on that tree.
