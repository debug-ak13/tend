# Product requirements

Tend is a self-hosted helper for small public-interest software projects: civic tech, nonprofit
tools, small open-source libraries. People who do not use GitHub report problems in their own
language. Tend turns each report into work a maintainer can approve in a few clicks, and it
never acts on GitHub or contacts anyone without that approval.

## Users

- **Reporter.** A member of the public, often not technical and often not writing in English.
  Uses only the report form. Never signs in.
- **Maintainer.** One person, or a small team sharing one password. They review, edit, approve or
  reject what Tend proposes, and see the audit log.
- **Operator.** Installs Tend on a small server or laptop with Docker, chooses the model and
  connects one GitHub repository. Often the same person as the maintainer.
- **Visitor (optional).** Sees a read-only dashboard when `TEND_PUBLIC_DASHBOARD=true`, for demos.

## Sources

These requirements come from the following sources, re-checked against the code in
[PHASE-00-AUDIT.md](PHASE-00-AUDIT.md):

- `CLAUDE.md` (the demo story and the non-negotiable principles);
- `docs/DECISIONS.md` (D1–D30);
- `docs/ARCHITECTURE.md`;
- the existing tests;
- the Phase 0 findings.

## Scope

**In scope:** everything below. **Out of scope, by decision:**

- **Sending e-mail.** CLAUDE.md allows no external calls other than the model and GitHub.
- **Several maintainer accounts.**
- **More than one target repository per install.**
- **Reading reporters' answers back in.** There is no inbound channel.
- **Hosting Tend for others.**

These stay listed in [docs/STATUS.md](../STATUS.md) under "Not in MVP".

## Requirements and acceptance criteria

Each criterion can be checked by a test or a command. Its status and evidence are tracked in
[MASTER-ROADMAP.md](MASTER-ROADMAP.md).

### Reporting

| ID  | Requirement                                                  | Acceptance criteria                                                                                                                                                                             |
| --- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | A public form takes a report in any language.                | 1. Text of 10–5000 characters is accepted; name and contact are optional. 2. Wrong input shows an error next to the field, and focus moves to it. 3. A filled hidden field is treated as a bot. |
| R2  | Report flooding is limited.                                  | Reports: more than 5 per 10 minutes per client, or 60 overall, are refused. Sign-in: more than 10 per 15 minutes per client, or 30 overall, are refused.                                        |
| R3  | A stored report keeps personal details out of the audit log. | The `report.created` audit event holds only the length and whether contact details were given.                                                                                                  |

### Triage

| ID  | Requirement                                                         | Acceptance criteria                                                                                                                                                                                                                                         |
| --- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R4  | Each report is classified, and its language is detected.            | 1. Category is one of bug, question, feature or spam. 2. If the language code does not fit the text's alphabet, Tend asks the model a second time. 3. If the answers still disagree, Tend uses a fallback language code and adds a note for the maintainer. |
| R5  | Duplicates are found among the repository's open issues.            | 1. All open issues are read, across pages, up to 1,000. 2. Only an issue number that really is open is accepted. 3. Questions and spam are never marked as duplicates.                                                                                      |
| R6  | Missing information leads to follow-up questions, not a weak issue. | A bug with missing details and no duplicate gets status `needs_info` and one `ask_followup` action.                                                                                                                                                         |
| R7  | A bug gets an English issue, a fix where possible, and a reply.     | 1. A `create_issue` action is proposed, with an optional `open_draft_pr`. 2. A `reply_to_reporter` action is written in the reporter's language.                                                                                                            |
| R8  | Model output is never trusted.                                      | 1. Every model answer is checked against a zod schema before use. 2. Report text sits in delimited blocks, and the prompt says to ignore instructions inside them. 3. A proposed edit to `.github/`, to a lock file, or outside the repository is refused.  |
| R9  | Triage failures are retried and visible.                            | 1. Up to 3 attempts are made. 2. The last error is shown on the report. 3. A maintainer can start triage again.                                                                                                                                             |

### Approval and execution

| ID  | Requirement                                                 | Acceptance criteria                                                                                                                                                                         |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R10 | Every proposed action waits for a maintainer.               | 1. The executor runs only `approved` actions. 2. Approving, editing and rejecting all require a valid maintainer session.                                                                   |
| R11 | Maintainers can edit before approving.                      | 1. Only the editable fields change. 2. The edited payload must pass the schema again.                                                                                                       |
| R12 | Tend can never merge, close or write to the default branch. | 1. The GitHub client has no method for these. 2. The request hook blocks such calls, even if code tries to make them. 3. Pull requests are always drafts.                                   |
| R13 | A fix is committed only as it was reviewed.                 | 1. The edits are applied again to the current code. 2. If the diff differs, nothing is committed. 3. If the default branch moved while the branch was being prepared, nothing is committed. |
| R14 | A failed action can be retried by a maintainer.             | 1. A `failed` action can be set back to `approved` by a signed-in maintainer; this is audited, and the worker runs it again. 2. Its report moves back from `done` to `triaged` meanwhile.   |
| R15 | Replies are recorded for the maintainer to pass on.         | An approved reply is marked as delivered `stored`, and the dashboard shows its text. Sending e-mail is out of scope.                                                                        |

### Audit

| ID  | Requirement                    | Acceptance criteria                                                                                                                                          |
| --- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R16 | Every state change is audited. | 1. Each store function that changes state writes its audit event in the same transaction. 2. The audit page lists events newest first and filters by report. |

### Sign-in and security

| ID  | Requirement                                          | Acceptance criteria                                                                                                                                                                    |
| --- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R17 | Maintainer sign-in with one password.                | 1. The password is compared in constant time. 2. The session cookie is HTTP-only, SameSite=Lax, Secure over HTTPS, and lasts 12 hours. 3. With no password configured, sign-in is off. |
| R18 | Signing out really ends the session.                 | 1. After sign-out, the old cookie no longer works. 2. Changing `TEND_ADMIN_PASSWORD` ends every existing session.                                                                      |
| R19 | Browser hardening headers.                           | 1. Every page sends a Content-Security-Policy with a per-request nonce, `X-Content-Type-Options`, `Referrer-Policy` and `X-Frame-Options`. 2. Pages still work with the policy on.     |
| R20 | Secrets only in environment variables.               | 1. `.env` is git-ignored. 2. A gitleaks scan of the full history is clean. 3. No secret appears in logs or in the audit log.                                                           |
| R21 | A read-only public dashboard hides personal details. | 1. Visitors see no contact details and no edit or approve controls. 2. Server actions still refuse visitors.                                                                           |

### Model providers

| ID  | Requirement                                 | Acceptance criteria                                                                                                                                                                                                                                         |
| --- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R22 | One provider interface, two back ends.      | 1. `TEND_LLM_PROVIDER` selects `openai-compatible` or `anthropic`. 2. The default setup is local Ollama.                                                                                                                                                    |
| R23 | Providers survive short-lived failures.     | 1. Network errors, 408, 409, 429, 5xx and 529 are retried with exponential back-off and `Retry-After` support, up to `TEND_LLM_MAX_RETRIES`. 2. Other 4xx errors and timeouts are not retried. 3. An answer cut off at the token limit is reported as such. |
| R24 | An optional fallback provider.              | 1. With `TEND_LLM_FALLBACK_*` set, a failure of the main provider after its retries is followed by one try with the fallback. 2. Setting errors are not hidden by the fallback.                                                                             |
| R25 | Provider requests match the published APIs. | Contract tests check the method, path, headers and body fields of each request, and parse responses (success, error, stream) in each API's documented format.                                                                                               |

### GitHub

| ID  | Requirement                                      | Acceptance criteria                                                                                                                                                                                                                                       |
| --- | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R26 | One repository, guarded, with a local stand-in.  | 1. `TEND_GITHUB_MODE=local` works with no network. 2. Both clients sit behind the same guard.                                                                                                                                                             |
| R27 | The GitHub client copes with limits and outages. | 1. Reads are retried on 5xx. 2. Any request rejected for rate limits is retried after the reset time if it is within 60 s; otherwise it fails with a clear message. 3. Writes are not retried on 5xx, to avoid duplicates. 4. Each request has a timeout. |
| R28 | GitHub calls match the REST API.                 | Contract tests run the real Octokit client against a fake GitHub server that answers in GitHub's documented format. They cover every method Tend uses and every blocked call.                                                                             |

### Operations

| ID  | Requirement                            | Acceptance criteria                                                                                                                                                          |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R29 | `docker compose up` runs Tend.         | 1. The image builds from scratch. 2. The web container is reported healthy. 3. Containers run as a non-root user.                                                            |
| R30 | Safe database start-up and migrations. | Two processes migrating a new database at the same time both succeed.                                                                                                        |
| R31 | Backup and restore.                    | 1. `npm run backup` produces a single-file, integrity-checked copy, including changes still in the WAL. 2. `npm run restore` keeps the old database beside the restored one. |
| R32 | Health check.                          | `GET /health` returns 200 `{status:"ok"}` when the database answers, and 503 when it does not.                                                                               |
| R33 | Worker stops cleanly.                  | On SIGTERM or SIGINT the worker finishes the pass it is running, then exits, within the Compose stop grace period.                                                           |
| R34 | Continuous integration.                | 1. Lint, typecheck, tests and build run on every pull request and every push to `main`. 2. The Docker image is built when Docker-related files change.                       |

### Quality

| ID  | Requirement                     | Acceptance criteria                                                                                                                                                                                       |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R35 | Reproducible model evaluation.  | 1. `npm run eval` scores the cases and saves the raw answers. 2. A GPU script and the hardware needs are documented. 3. Every result says which model and which hardware produced it.                     |
| R36 | Accessibility.                  | 1. Keyboard use works on all pages. 2. Lighthouse accessibility shows no failed audits on the main pages. 3. A written screen-reader test procedure exists.                                               |
| R37 | Performance.                    | 1. A benchmark script measures the store and the dashboard queries at 10,000 reports. 2. The dashboard report list uses a bounded number of queries per page.                                             |
| R38 | Dashboard paging.               | Reports past the first page can be reached.                                                                                                                                                               |
| R39 | Documentation matches the code. | The documentation covers:<br>1. install;<br>2. configuration (every variable);<br>3. architecture;<br>4. API;<br>5. testing;<br>6. deployment;<br>7. security;<br>8. troubleshooting;<br>9. contributing. |
| R40 | Licence.                        | `LICENSE` is MPL-2.0, and every source file has an SPDX header.                                                                                                                                           |

## External validations

These need something this work does not have. Each has a script or procedure that can be run;
see [MASTER-ROADMAP.md](MASTER-ROADMAP.md).

| ID  | Validation                                  | Needs                                             |
| --- | ------------------------------------------- | ------------------------------------------------- |
| X1  | Real GitHub API: issue, branch and draft PR | A demo repository and a fine-grained token for it |
| X2  | Anthropic provider against the real API     | An Anthropic API key with credit                  |
| X3  | 7B evaluation at practical speed            | A GPU                                             |
| X4  | `docker compose up` on a native Linux host  | A Linux machine with Docker                       |
| X5  | Screen-reader pass                          | A person with NVDA, VoiceOver or Orca             |
