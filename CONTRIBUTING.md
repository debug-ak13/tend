# Contributing to Tend

Thank you for helping. Tend is small on purpose, and some of its rules are the point of the
project, so please read this page before opening a pull request.

## Rules that do not change

These come from [CLAUDE.md](CLAUDE.md). A change that breaks one of them will not be merged:

- **A human approves every outside action.** Tend never merges, never pushes to the default
  branch, and never closes issues on its own.
- **No vendor lock-in.** Models are reached through one provider interface. Local, open-weight
  models must keep working.
- **Self-hosted.** It must run with `docker compose up` and SQLite. No paid service may become
  required.
- **Reports are untrusted input.** They are kept in delimited blocks in prompts, and every model
  answer is validated with a zod schema before use.
- **Secrets only in environment variables.** No telemetry, and no outside calls other than the
  configured model and GitHub.

## Getting started

```sh
npm ci
cp .env.example .env        # local mode needs no GitHub token
npm test && npm run lint && npm run typecheck
```

How the code fits together is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and why it is
that way is in [docs/DECISIONS.md](docs/DECISIONS.md). How to test is in
[docs/TESTING.md](docs/TESTING.md).

## Pull requests

- Keep each one small and about one thing.
- Add or change tests with the code. Tests must not call a real model or GitHub: use the fakes in
  `packages/core/test/helpers.ts`.
- New files start with `// SPDX-License-Identifier: MPL-2.0`. Contributions are accepted under
  the [MPL-2.0](LICENSE).
- A new setting goes in `.env.example` and [docs/CONFIGURATION.md](docs/CONFIGURATION.md).
- Update [docs/STATUS.md](docs/STATUS.md) when you change what works. Never claim a feature works
  unless a test or a recorded check shows it.
- Write code comments, interface text and docs in plain English.
- Any Greek text should read as natural Greek; see [docs/greek-glossary.md](docs/greek-glossary.md).

## Security problems

Please do not open a public issue. See [SECURITY.md](SECURITY.md).
