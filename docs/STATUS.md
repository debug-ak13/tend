# Status

Last updated: 2026-12-12, after the final verification, the screen-reader fixes, the
`v0.1.0-rc.2` release and the rollback steps (below, and
[execution/FINAL_OPERATIONAL_VERIFICATION.md](execution/FINAL_OPERATIONAL_VERIFICATION.md)).
Development is stopped otherwise. Before that: the completion work recorded in
[completion/](completion/MASTER-ROADMAP.md) (2026-12-11), the release-candidate work in
[execution/](execution/ROADMAP.md) (2026-12-10), work packages A, B and C, a code review of all
three, and a first evaluation with a real local model (2026-12-09).

Everything below marked "tested" was checked by automated tests (`npm test`) or by hand on
the build machine, as stated. **A real GitHub repository has been written to once**, with the
owner's broad `gh` login on a throwaway repository; a fine-grained token for one repository has
not been tried (see "Not tested yet").
Two real language models have been measured through Ollama on a CPU: `qwen2.5:3b-instruct`
and `qwen2.5:7b-instruct` (see [EVALUATION.md](EVALUATION.md)).

## What works

### Core (`packages/core`)

- Shared types in `src/types.ts`, exactly as in the brief. Unchanged by B and C.
- SQLite schema with migrations; every state change writes an audit event in the same
  transaction. Tested.
- LLM providers: `OpenAICompatibleProvider` (Ollama, llama.cpp, vLLM, ...) and
  `AnthropicProvider`, chosen by `TEND_LLM_*`. JSON extraction, zod validation, one retry on
  invalid output. The OpenAI-compatible provider streams answers, so slow local models are not
  cut off after 5 minutes. Unit-tested against fake HTTP responses; the OpenAI-compatible
  provider was also used against a real Ollama server (13 reports, see EVALUATION.md). The
  Anthropic provider has not been called for real.
- Triage pipeline: language (checked against the alphabet of the text), category, summary,
  a separate duplicate check against open issues (the suggested number must be a real open
  issue), missing-information questions, English issue draft, reply in the reporter's
  language. Produces proposed actions only. Tested with a scripted model, and measured with a
  real 3B model (below).
- Prompt injection: untrusted text goes into prompts inside randomly named tags; fake tags are
  removed; unknown fields in model output are dropped. Tests show an injection report produces
  no extra actions and nothing reaches GitHub.
- Triage failures are recorded and retried up to 3 times; then the dashboard shows the error
  and a "Retry triage" button. Tested (unit tests; and by hand: with no model running, the
  error "Could not reach the language model" shows on the report page and in the worker log).

### GitHub integration and fixes (work package B)

- `OctokitGitHubClient`: list open issues, read files, create issue, create branch, commit
  several files as one commit, open a **draft** pull request. Tested against a fake GitHub API.
- Guards (tested): only `TEND_TARGET_REPO`; never the default branch; only `tend/...` branches;
  never `.github/`, `.git/`, absolute or `..` paths; PRs always drafts; an Octokit request hook
  blocks merge, delete, edit/close of issues and PRs, and every write route not on a short
  allow list, before anything is sent.
- Fix drafting: model picks up to 5 files, proposes exact find-and-replace edits; Tend applies
  them, builds the diff and checks it applies. If not, no PR is proposed and the reason is
  shown. Tested.
- Executor: runs only approved actions; issues before PRs so the PR says "Refs #n"; re-applies
  the edits before committing and refuses if the diff changed. Replies are stored as "sent".
  Tested, including an end-to-end test in local mode against the real `demo-app` folder.
  After creating the branch it checks again that the files did not change on the default
  branch in between, and commits keep each file's CRLF line endings and executable bit
  (tested against the fake GitHub API).
- `LocalGitHubClient` (`TEND_GITHUB_MODE=local`, the default): no GitHub calls; files from
  `demo-app/`, issues and PRs stored in the database and shown under "Local GitHub".
- `demo-app/`: events board with 3 planted bugs and 3 failing tests (checked with `npm test`
  in `demo-app`), 4 seed issues, `scripts/create-seed-issues.mjs` (dry run unless `--yes`; not
  run against GitHub).

### Web app and deployment (work package C)

- `/report`: public form, labels and hints, errors linked with `aria-describedby`, any-language
  note, honeypot field, 5 reports per 10 minutes per client. Confirmation page.
- `/dashboard`: signed cookie session with one admin password (12 hours). Report list with
  status and triage; report page with the approval queue: each action states what will happen,
  shows the issue preview, the diff, or the reply, and has Edit, Approve and Reject. Audit log
  page. "Local GitHub" page in local mode. Optional read-only public view.
- Checked by hand in a browser (dev server, desktop 1280 px and mobile 375 px): sign-in, report
  list, report page, editing an issue title, approving three actions, running the worker once
  (issue #5 and draft PR #6 "Refs #5" appeared under Local GitHub), report form validation and
  submission. For this check the reports were triaged with canned answers in a scratch script,
  not by a model.
- `docker compose build` and `docker compose up` work on this machine (Windows, Docker 29):
  web answered on port 3000, the worker shared the database volume and picked up seeded
  reports (triage then failed because no model was reachable, as expected).
- `scripts/demo-seed.ts` (`npm run seed`): 4 example reports (Greek bug, English duplicate,
  question, prompt injection).
- README, `docs/DEMO_SCRIPT.md`, `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

### Fixed after code review

A separate reviewer agent read the whole codebase; each fix below has a test.

- A late triage result can no longer revive a report the maintainer already rejected.
- Rejecting a report also cancels approved actions that have not started yet.
- Model answers whose JSON contains code fences (for example a README edit) parse correctly.
- The model's own summary and follow-up questions go into untrusted blocks in later prompts.
- Database transactions take the write lock up front, so the web app and worker do not fail
  with "database is locked" mid-transaction.
- Rate limits no longer trust a client-supplied `X-Forwarded-For` (see D23).
- The session cookie is Secure whenever the page is served over HTTPS, so sign-in also works
  over plain HTTP on a private network (not tested in a browser over HTTPS).

### Release-candidate work (2026-12-10)

Each item has a test or a recorded check; details in
[execution/TEST_EVIDENCE.md](execution/TEST_EVIDENCE.md).

- `npm ci` works without a C++ compiler: a project `.npmrc` skips install scripts, so
  `better-sqlite3` uses its shipped binaries (D29). Before, installing without Docker failed on
  Windows without Visual Studio.
- `.env` is read the same way with and without Docker: a comment after a value is dropped
  (D30). Before, the README's own example broke the model URL outside Docker.
- Migrations take the write lock before checking what already ran, so the web app and worker
  starting together on a new database cannot fail. A test reproduces the old failure.
- `npm run backup` (online, checked copy) and `npm run restore` (keeps the current database
  aside), described in [OPERATIONS.md](OPERATIONS.md). Tested, and run by hand.
- `GET /health` for the container health check.
- Containers run as the unprivileged `node` user.
- Tests prove the approval queue's server actions refuse a caller without a valid session
  (none, forged, foreign or expired cookie) and change nothing; a source check makes sure
  every new server action starts with the session check.
- The write guard also refuses paths with `.` segments (such as `./.github/...`).
- After a failed submit of the report form, keyboard focus moves to the first field with an
  error instead of being lost.
- A CI workflow runs lint, typecheck, tests and the build on every push to `main` and every
  pull request.

### Completion work (2026-12-11)

Each item has tests; the evidence per requirement is in
[completion/MASTER-ROADMAP.md](completion/MASTER-ROADMAP.md).

- **Model calls:**
  - Short failures (dropped connection, 429, 5xx, 529) are retried with back-off, honouring
    `Retry-After`.
  - An answer cut off at the token limit is reported as such.
  - An optional fallback model (`TEND_LLM_FALLBACK_*`).
- **GitHub calls:**
  - A 30-second time limit per request.
  - Rate limits are waited out when the reset is under a minute away.
  - Reads are retried after 5xx answers.
  - The duplicate check pages through up to 1,000 open issues.
  - GitHub Enterprise via `TEND_GITHUB_API_URL`.
- **Failed actions:** a maintainer can try a failed action again. A retried pull request uses a
  new branch.
- **Sessions** are stored on the server. Signing out ends a session, so a copied cookie stops
  working, and changing the password ends every session.
- **Content-Security-Policy:** a nonce-based policy on every page, plus
  Cross-Origin-Opener-Policy and Permissions-Policy.
- **Worker:** on SIGTERM it finishes its current step, then stops (checked in Docker: "stopped
  cleanly", exit code 0).
- **Dashboard:**
  - The report list is paged, 50 at a time.
  - The report list and the audit page no longer load whole tables.
  - Measured with 10,000 reports: 123 ms → 3 ms. See
    [completion/PERFORMANCE.md](completion/PERFORMANCE.md).
- **Checks against real services:** `npm run validate:llm` and `npm run validate:github` check a
  real model and a real repository. `validate:llm` passed against `qwen2.5:7b-instruct`.
  `validate:github` ran against the local simulator, and later against api.github.com (see "Not
  tested yet").
- **Docker:** a Docker CI workflow (runs when image files change) and a production overlay with
  HTTPS through Caddy (`deploy/`). The overlay is prepared but not deployed.
- **Accessibility:** Lighthouse gives 100 on the four main pages
  ([ACCESSIBILITY.md](ACCESSIBILITY.md)).
- **Documentation:** new guides for configuration, deployment, security (threat model),
  testing, troubleshooting and contributing.

### Final verification and release (2026-12-11 to 2026-12-12)

Details and evidence: [execution/FINAL_OPERATIONAL_VERIFICATION.md](execution/FINAL_OPERATIONAL_VERIFICATION.md).

- **Screen-reader fixes**, each with tests:
  - text the model wrote in another language (summary, questions, reporter name) is marked with
    that language, so a screen reader uses the right voice;
  - the result of Approve or Reject is announced (a status region that is on the page before
    the decision);
  - after Approve or Reject, focus moves to the result instead of the top of the page.
- **Narrator**, run by automation with its speech recorded: all 10 checklist steps pass. Nobody
  has listened to it.
- **Release:** tag `v0.1.0-rc.2` with a GitHub pre-release. It includes pull requests #1–#3,
  which `v0.1.0-rc.1` did not.
- **Rollback steps** in [OPERATIONS.md](OPERATIONS.md#rollback), run as written from
  `v0.1.0-rc.2` back to `v0.1.0-rc.1` on a throwaway Docker stack, both keeping the data and
  restoring a backup. They come after the tag, so they are on `main` only.

### Measured with a real local model

`qwen2.5:3b-instruct` on a CPU, 13 hand-labelled reports in 7 languages (`npm run eval`). After
the changes this evaluation led to: category right in 12 of 12 finished reports, language in 11
of 12, spam and the injection classified as spam. Not usable with this model: duplicate
detection (0 of 4 found), follow-up questions for a vague report, Greek replies (poor
wording), and code fixes (none right in the last two runs; some looked plausible). A report
took from 9 seconds to about 18 minutes. Details and examples: [EVALUATION.md](EVALUATION.md).

## Not tested yet

- The Anthropic provider against the real API. It is tested against its documented request
  and response formats only. `npm run validate:llm` with an Anthropic key is the check.
- A fine-grained, one-repository GitHub token. The client itself passed
  `npm run validate:github -- --write` against api.github.com on 2026-12-11, using the owner's
  broader `gh` login on a throwaway repository.
- A 7B model on a GPU. The 7B model was evaluated on a CPU only (13 cases, 2026-12-11): category
  and language were right in 13 of 13 cases, but it found 1 of 4 duplicates and over-asks
  follow-up questions. `scripts/eval-gpu.sh` runs the evaluation on a GPU.
- The optional `ollama` service on a Linux host. The web and worker containers passed the Docker
  CI workflow on GitHub's `ubuntu-latest` on 2026-12-11 (run 48768363350). On the same day the
  whole `--profile ollama` stack ran end to end on Windows with Docker Desktop (Linux containers):
  a Greek report was triaged by `qwen2.5:7b-instruct` in the `ollama` container and an approved
  issue was created in local mode ([FINAL-ACCEPTANCE](completion/FINALIZATION/FINAL-ACCEPTANCE.md#remaining-local-work-after-the-merge)).
- A person listening to a screen reader. Narrator was run by automation with its speech
  recorded and all 10 checklist steps pass (see above); how the speech sounds has not been
  judged by a person. The manual procedure is in [ACCESSIBILITY.md](ACCESSIBILITY.md).

## Known limits

- Replies and follow-up questions are not e-mailed; the maintainer copies them.
- The reporter's answer to follow-up questions cannot be received; reports asking for more
  information stay "Waiting for reporter".
- One maintainer password, no user accounts. Rate limits are in memory (reset on restart). Per-client limits need `TEND_TRUST_PROXY=true` behind a proxy you control; without it, limits are shared by the whole server, so someone flooding the login form can lock the maintainer out for 15 minutes.
- Drafted fixes are not run against the target project's tests.
- If the default branch changes while Tend is preparing a pull request, nothing is committed
  and the action fails, but the new empty `tend/...` branch stays (Tend never deletes).
- Blocking `.github/` stops a fix from changing CI workflows, not from changing code that
  existing CI runs. Reading the diff before approving is the real safeguard.
- Duplicate check looks at up to 1,000 open issues (newest first); closed issues are not checked.
- One worker per database. If it is killed in the middle of an action (not stopped normally),
  that action is marked failed (never run twice) and must be checked by hand before trying
  again.
- The Docker image is 1.4 GB: it holds every dependency, including those used only to build.
- The public read-only dashboard shows report texts; use it only with demo data.
- The README screenshot uses example data, not model output.

## Not in the MVP

- Public demo deployment (needs your server or hosting account and a demo token).
- E-mail, multiple maintainers, comments on existing issues, platforms other than GitHub.
