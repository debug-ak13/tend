# Decisions

Choices made while building the MVP, when the brief left something open. Each one is the
simplest option that keeps the project's principles. Any of them can be revisited.

## D1. No build step for `packages/core`

`@tend/core` is consumed as TypeScript source. The worker runs it with `tsx`, the web app
compiles it with Next.js `transpilePackages`, and tests use vitest. This avoids a separate
build and keeps one source of truth. Type checking runs with `tsc --noEmit`.

## D2. TypeScript 6.0, not 7

TypeScript 7 is the latest release, but `typescript-eslint` supports TypeScript up to 6.0.
We pin `~6.0.3` so the linter works.

## D3. The worker polls the database; there is no separate job table

New reports have status `new`; approved actions have status `approved`. The worker looks for
both every few seconds. This is enough for one small server and needs no queue service.
Run exactly one worker per database.

## D4. Triage gives up after 3 failed attempts

If the model is unreachable or keeps returning invalid data, the report stays `new` with the
error shown in the dashboard. A maintainer can press "Retry triage" after fixing the settings.
The `reports` table has two extra columns for this (`triage_attempts`, `last_error`); the
shared `Report` type is unchanged.

## D5. An interrupted action is marked failed, never re-run

If the worker stops while running an approved action, on restart that action is marked
`failed` with the message "check GitHub by hand". Running it again could create a duplicate
issue or pull request.

## D6. GitHub mode is explicit: `TEND_GITHUB_MODE=local|github`

`local` is the default and makes no network calls to GitHub: files come from the `demo-app`
folder and created issues and pull requests are stored in Tend's own database (and shown in
the dashboard). `github` uses the real API and needs `TEND_GITHUB_TOKEN` and
`TEND_TARGET_REPO`. An explicit switch makes it impossible to call GitHub by accident.

## D7. One triage call, then separate small calls for drafts

The first call returns language, category, confidence, summary, a suggested issue title,
the duplicate check and missing-information questions. Issue drafts and replies are
separate calls. Small local models do better with short, single-purpose prompts.

## D8. Language detection is done by the model

No extra language-detection library. The model returns an ISO 639-1 code, validated by a
regular expression.

## D9. The original report text is not copied into the public GitHub issue

Reports can contain personal details. The issue contains an English summary, steps,
expected and actual behaviour. The maintainer can add more before approving.

## D10. Spam gets no actions

When the model says a report is spam, Tend proposes nothing. The report stays visible in the
dashboard with a "Reject report" button. Tend never deletes or hides reports on its own.

## D11. Questions get a reply draft that does not answer

Tend does not know the project well enough to answer questions reliably. It drafts a short
acknowledgement that the maintainer edits into a real answer before approving.

## D12. Follow-ups: the report stays `needs_info`

When Tend asks the reporter for more information, the report stays `needs_info` after the
question is sent. Receiving the reporter's answer is not in the MVP; they can send a new
report.

## D13. Draft PRs reference the issue with "Refs #n", not "Fixes #n"

"Fixes" would close the issue automatically when a human merges. "Refs" keeps every close a
deliberate human decision.

## D14. Git commit identity in this repository

The local git identity is set to a placeholder e-mail (`change-me@example.invalid`) so no
work e-mail ends up in the history. Before pushing, set your own e-mail and rewrite the
author on the existing commits (see the final message in docs/STATUS.md).

## D15. Fixes are proposed as exact find-and-replace edits, not as a raw diff

The brief asks for "a minimal unified diff". Small models often produce diffs with wrong line
numbers that do not apply. Tend asks for edits ("replace this exact text with that"), applies
them in memory, generates the unified diff itself, and checks the diff applies cleanly. The
maintainer still reviews a normal diff. An edit whose text is missing or appears more than
once is refused, and no PR is proposed.

## D16. Tend never writes to `.github/`

A pull request that changes CI workflows can run code with the repository's secrets. Tend
refuses to write there, and also refuses `.git/`, absolute paths and `..`.

## D17. The web app only talks to the database

The web app never calls the model or GitHub. It writes reports and decisions; the worker does
the rest. A slow model can never block the web page, and only one process holds the token.

## D18. Replies are "sent" by storing them

E-mail is not in the MVP. Approving a reply marks it as sent and shows it in the dashboard,
with a note that the maintainer must copy it to the reporter. The UI says so before approval.

## D19. Public read-only dashboard

`TEND_PUBLIC_DASHBOARD=true` lets visitors read the dashboard (for a public demo). Visitors
never see reporter names or contact details and cannot approve anything; every server action
checks the maintainer session itself. Report texts are visible, so only use this with demo
data.

## D20. System fonts, no external assets

The UI uses the system font stack and no web fonts or CDNs, so a self-hosted Tend makes no
calls to other servers from the browser either.

## D21. Visual design is provisional

The interface is a deliberately plain "working document" style: dark text on white, one deep
green for approve and brick red for reject, status always written out in words. It was built
without a design-direction review; the project owner may want to choose a direction before
the public demo.

## D22. Docker image uses `npm ci --ignore-scripts`

`better-sqlite3` ships prebuilt binaries for Linux, macOS and Windows. Skipping install
scripts avoids a source build that would need Python and a C++ compiler in the image.

## D23. Rate limits do not trust forwarding headers by default

`X-Forwarded-For` is written by the client unless a proxy overwrites it, so trusting it lets
anyone pick a fresh "IP" per login attempt. Tend reads it only with `TEND_TRUST_PROXY=true`,
and then takes the right-most entry (the one your proxy added). Every request also counts
against a server-wide ceiling (30 sign-in attempts or 60 reports per window). The cost: an
attacker can temporarily block sign-in for everyone. For a one-maintainer tool we judged
that better than an unlimited password-guessing rate.

## D24. Rejecting a report cancels approved actions that have not started

A maintainer who rejects a whole report expects nothing more to happen for it. Approved
actions the worker has not picked up yet are therefore rejected too. Actions already running
or finished are left as they are and stay visible in the audit log.

## D25. The session cookie's Secure flag follows the page's scheme

The cookie is marked Secure when the browser's `Origin` header is `https://...`. A fixed
"Secure in production" rule made sign-in fail silently when the Docker image was opened over
plain HTTP on a private network. Over HTTPS the cookie is always Secure.

## D26. Triage, duplicate check and language check are separate model calls

One prompt with the report and every open issue was cheaper, but a measured 3B model mixed the
issues into its answer: it labelled English reports as Greek and wrote summaries from issue
text (see EVALUATION.md). Separate, small prompts cost one or two extra short calls per report
and removed both problems in the next run. The follow-up checks are optional: if one fails, the
triage is kept and the maintainer sees a note.

## D27. The model's language is checked against the alphabet, not trusted

The reply to the reporter is written in the detected language, so a wrong answer is costly. The
alphabet of the text cannot tell English from German, but it can rule out "Greek" for a text
with no Greek letters. Tend then asks once more and, failing that, uses the script's only
common language or English. A script counts if it has 20% of the letters, because bug reports
often quote English error messages.

## D28. Fixes that only change tests are refused

In the evaluation a small model "fixed" a bug by changing a test's expected value. A fix that
touches only test files cannot repair the code, so Tend does not propose it. A fix that also
changes tests is allowed (adding a regression test is good practice) but carries a warning.

## D29. Install scripts are skipped everywhere, not only in Docker

D22 skipped install scripts in the Docker image. Outside Docker, `npm install` still ran
`node-gyp rebuild` for `better-sqlite3` and failed on machines without a C++ toolchain (seen on
Windows without Visual Studio). A project `.npmrc` with `ignore-scripts=true` makes every install
use the shipped binaries. The cost: on a platform `better-sqlite3` has no binary for, run
`npm rebuild better-sqlite3 --ignore-scripts=false` with a compiler installed. Skipping
third-party install scripts also narrows what a compromised dependency could run at install time.

## D30. Tend reads `.env` the way Docker Compose does

Without Docker, Tend loads `.env` itself. It used to keep everything after `=`, so a comment
after a value (as in the README's own example) became part of the value, while Docker Compose
dropped it. The loader now follows Compose for the cases that matter: quoted values are taken
as written, and in an unquoted value ` #` starts a comment. One difference remains: Compose
replaces `$NAME` in unquoted and double-quoted values and Tend does not, so `.env.example` asks
for single quotes around values containing `$`, which both read literally.
