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
