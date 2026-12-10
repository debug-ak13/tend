# Release-candidate roadmap

Started 2026-12-10. This folder tracks one piece of work: taking Tend from the published
prototype (`0fc5a38` on `main`) to a stable, verified release candidate. It does not replace
the project's own documents. What works and what does not is still recorded in
[../STATUS.md](../STATUS.md); design decisions stay in [../DECISIONS.md](../DECISIONS.md).

| File                                 | What it holds                                          |
| ------------------------------------ | ------------------------------------------------------ |
| [PROGRESS.md](PROGRESS.md)           | Phase by phase: what was done, with the commit         |
| [DECISIONS.md](DECISIONS.md)         | Scope and process decisions made during this work      |
| [TEST_EVIDENCE.md](TEST_EVIDENCE.md) | Every check that was run, the command and its result   |
| [BLOCKERS.md](BLOCKERS.md)           | What could not be done, why, and what would unblock it |

## Objective

A release candidate that a small project could install and try from the README, where every
claim in the README and STATUS is backed by a check that was run, and where the safety model
(human approval for every external action) is covered by tests.

A release candidate is not a production release. Tend still has no users, has not been run
against the real GitHub API, and its quality with real models is only partly measured.

## Scope

In scope: defects found in the audit below, tests for the approval path, onboarding (install,
configuration), database reliability (migrations, backup and restore), container start-up,
continuous integration, and keeping the documents honest.

Out of scope (see [DECISIONS.md](DECISIONS.md)): new product features from the README roadmap
(e-mail, several maintainers, other forges), a public deployment, calls to paid model APIs,
calls to the real GitHub API, redesigning the web interface, and anything to do with the
separate Every Language Read project.

## Verified starting point (audit, 2026-12-10)

Checked in a fresh clone of `debug-ak13/tend` at `0fc5a38`, the head of `main` on GitHub
(`git ls-remote`). Commands and output are in [TEST_EVIDENCE.md](TEST_EVIDENCE.md).

| Area               | Finding                                                                                                                                                                                                                   |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baseline           | Clean tree, `main` only, no tags. 111 tracked files.                                                                                                                                                                      |
| Install            | **Defect.** `npm ci` fails on a machine without a C++ toolchain: npm runs `node-gyp rebuild` for `better-sqlite3`, although the package ships prebuilt binaries. The README says `npm install`.                           |
| Typecheck, lint    | Pass (after installing with `--ignore-scripts`).                                                                                                                                                                          |
| Tests              | 100 pass (core 89, web 11). Model and GitHub are mocked.                                                                                                                                                                  |
| Production build   | `next build` passes.                                                                                                                                                                                                      |
| `npm audit`        | 0 vulnerabilities.                                                                                                                                                                                                        |
| gitleaks (history) | 21 commits, no leaks.                                                                                                                                                                                                     |
| CI                 | **Gap.** No workflow; nothing checks a push.                                                                                                                                                                              |
| Configuration      | **Defect.** The README's `.env` example has a comment after a value. Docker Compose strips it; Tend's own `.env` loader (used without Docker) keeps it, so the model URL becomes invalid.                                 |
| Database           | **Defect (race).** Migrations read the applied versions outside the write lock. If the web app and worker migrate a new database at the same moment, one fails with "table already exists".                               |
| Operations         | **Gap.** No documented backup or restore, no health check for the container.                                                                                                                                              |
| Container          | **Gap.** Processes run as root inside the image.                                                                                                                                                                          |
| Human approval     | Holds in code: only approved actions are claimed by the executor; every mutating server action calls `requireMaintainer()`; there are no API routes. **Gap:** no test that the server actions refuse an anonymous caller. |
| GitHub guards      | Hold and are tested. Hardening: a path such as `./.github/x` passes the path check (not reachable today, because fix paths must come from the repository's own file list).                                                |
| Untrusted input    | Random-tag wrapping, schema validation, injection test present.                                                                                                                                                           |
| Privacy            | Reporter name and contact never reach the model, GitHub or the audit log (tested).                                                                                                                                        |
| TODO / FIXME       | None in tracked files.                                                                                                                                                                                                    |
| Docs               | README and STATUS are honest about limits. STATUS predates the publication.                                                                                                                                               |
| AI quality         | One real model measured (3B). The suggested default (7B) is not evaluated. A local Ollama with `qwen2.5:7b-instruct` is available on the build machine.                                                                   |

## Phases

Each phase: inspect, define tasks, implement in small commits, add tests, run the narrowest
check, review the diff, update these documents, commit, push once checks pass.

| #   | Phase                        | Depends on | Acceptance criteria                                                                                                                                        | Evidence required                                      |
| --- | ---------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| P0  | Audit and roadmap            | —          | This file, with every finding traced to a command or file.                                                                                                 | TEST_EVIDENCE baseline section                         |
| P1  | Install and configuration    | P0         | `npm ci` works without a C++ toolchain; `.env` comments are handled the same way with and without Docker; README example is unambiguous.                   | Clean `npm ci`; unit test for the `.env` parser        |
| P2  | Database reliability         | P0         | Concurrent first start cannot fail on migrations; a documented, tested backup and restore; a health check the container can use.                           | Regression test that fails before the fix; backup test |
| P3  | Approval and guard hardening | P0         | Tests prove every mutating server action refuses an anonymous caller and changes nothing; the path guard rejects `.` segments; container runs as non-root. | New tests; Docker start-up check                       |
| P4  | Continuous integration       | P1         | A workflow runs lint, typecheck, tests and the build on every push to `main` and every pull request.                                                       | First green run on GitHub                              |
| P5  | Real local model check       | P1         | One report triaged end to end by the worker with the local 7B model, result recorded as a single observation, not as an evaluation.                        | Worker log and stored actions                          |
| P6  | Documents                    | P1–P5      | STATUS, README and these files match what was run.                                                                                                         | Diff review                                            |
| P7  | Release gates and push       | P1–P6      | All gates in TEST_EVIDENCE run once on the final tree; `main` pushed without force.                                                                        | Gate table                                             |

## Risks

- **Overclaiming.** The biggest risk to this project is a document that says more than was
  checked. Every claim added here names its check, and mock-only results are labelled as such.
- **Local machine differences.** Checks run on Windows with Node 26 and Docker 29. CI adds a
  Linux run with Node 22, the lowest supported version.
- **Real-model check is one observation.** P5 shows the pipeline runs with a real model; it
  does not measure quality.
- **Shared folders.** The private working copy `C:\self\tend` is never touched; all work is in
  the public clone.
