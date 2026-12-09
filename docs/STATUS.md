# Status

Last updated: 2026-12-09, after work package B.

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
- `packages/worker`: polls for new reports and triages them, and runs approved actions.
- GitHub integration (work package B)
  - `OctokitGitHubClient` (real GitHub): list open issues, read files, create issue, create
    branch, one commit with several files, open a DRAFT pull request.
  - Guards, tested: only `TEND_TARGET_REPO`; never the default branch; only `tend/...`
    branches; never `.github/` or `.git/` paths; pull requests are always drafts; an Octokit
    request hook blocks merge, delete, edit/close of issues and PRs, and every write route not
    on a short allow list, before the request is sent.
  - Fix drafting: the model picks up to 5 files, then proposes exact find-and-replace edits.
    Tend applies them in memory, builds the unified diff and checks it applies cleanly. If not,
    no PR is proposed and the reason is logged.
  - Executor: runs only approved actions. Issues are created before PRs so the PR can say
    "Refs #n". Before committing, the edits are re-applied to the current code and the diff
    must equal the approved one. Replies are stored as "sent" (no e-mail in the MVP).
- `demo-app/`: neighbourhood events board with 3 planted bugs (3 failing tests), 4 seed
  issues, and `scripts/create-seed-issues.mjs` (dry run unless `--yes`).
- An integration test runs the whole story in local mode against the real `demo-app` folder.

## What B and C can rely on

- `import { ... } from '@tend/core'` (see `packages/core/src/index.ts`).
- `createRuntimeFromEnv()` gives `{ db, config, llm, github }`.
- Store functions: `createReport`, `listReports`, `getReport`, `getTriage`, `listActions`,
  `getAction`, `editAction`, `approveAction`, `rejectAction`, `rejectReport`, `retryTriage`,
  `listAuditEvents`, `claimApprovedAction`, `markActionExecuted`, `markActionFailed`.
- Payload schemas per action kind in `schemas.ts` (`payloadSchemas`, `editableFields`).
- `GitHubClient` interface in `github/types.ts`; `FixDrafter` interface in `pipeline/triage.ts`.

## Not done yet

- Web app, Docker, demo seed, README, demo script (work package C).

## Not tested

- No run against a real language model yet (no Ollama on the build machine, no API key).
- The Octokit client is tested only against a fake GitHub API, not the real one (no token
  yet, and the brief says not to call GitHub until one is added).
