# Status

Last updated: 2026-12-09, after work package A.

## What works (tested with mocked model and mocked GitHub)

- Monorepo skeleton: npm workspaces, TypeScript, ESLint, Prettier, vitest, MPL-2.0 license.
- `packages/core`
  - Shared types in `src/types.ts`, exactly as in the brief.
  - SQLite schema with migrations; data access with an audit event on every state change.
  - LLM providers: `OpenAICompatibleProvider` (Ollama, llama.cpp, vLLM, ...) and
    `AnthropicProvider`, chosen by `TEND_LLM_*` variables. JSON extraction, zod validation and
    one retry on invalid output.
  - Triage pipeline: language, category, summary, duplicate check against open issues,
    missing-information questions, English issue draft, reply in the reporter's language.
    Produces proposed actions only.
  - Prompt-injection handling: untrusted text in randomly named tags; tests show an injection
    report produces no extra actions.
  - `LocalGitHubClient`: a GitHub stand-in backed by the `demo-app` folder and the database.
- `packages/worker`: polls for new reports and triages them.

## What B and C can rely on

- `import { ... } from '@tend/core'` (see `packages/core/src/index.ts`).
- `createRuntimeFromEnv()` gives `{ db, config, llm, github }`.
- Store functions: `createReport`, `listReports`, `getReport`, `getTriage`, `listActions`,
  `getAction`, `editAction`, `approveAction`, `rejectAction`, `rejectReport`, `retryTriage`,
  `listAuditEvents`, `claimApprovedAction`, `markActionExecuted`, `markActionFailed`.
- Payload schemas per action kind in `schemas.ts` (`payloadSchemas`, `editableFields`).
- `GitHubClient` interface in `github/types.ts`; `FixDrafter` interface in `pipeline/triage.ts`.

## Not done yet

- Real GitHub client, fix drafting, executor (work package B).
- Web app, Docker, demo seed, README, demo script (work package C).

## Not tested

- No run against a real language model yet (no Ollama on the build machine, no API key).
