# Testing

## The automatic checks

None of these call a model or GitHub. They need no network and no secrets.

```sh
npm test            # vitest in packages/core and apps/web
npm run lint        # ESLint, then Prettier --check
npm run typecheck   # tsc for every package, eval/ and scripts/
npm run build -w @tend/web
```

CI runs all four on every push to `main` and on every pull request
(`.github/workflows/ci.yml`). The Docker workflow (`.github/workflows/docker.yml`) builds and
starts the image only when the Dockerfile, the compose file or the dependencies change.

While working on one area, run only its file:

```sh
cd packages/core && npx vitest run test/executor.test.ts
```

## What the tests cover

| Area                    | Files (`packages/core/test` unless noted)                                       | How                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Triage pipeline         | `triage.test.ts`, `language.test.ts`, `fix.test.ts`, `integration.test.ts`      | The model is a fake that returns recorded answers. The integration test runs report → triage → approve → execute on the local GitHub.                   |
| Model providers         | `llm.test.ts`, `llm-resilience.test.ts`, `llm-contract.test.ts`                 | A fake `fetch`. The request shapes are checked against the providers' documented APIs, and so are retries, `Retry-After`, cut-off answers and fallback. |
| GitHub client and guard | `guards.test.ts`, `github-resilience.test.ts`, `local-github.test.ts`           | A fake GitHub REST API built from GitHub's documented responses. Covers paging, rate limits, 5xx, timeouts and refused requests.                        |
| Executor                | `executor.test.ts`                                                              | The approved diff must be the committed diff. Also covers failures and retries.                                                                         |
| Storage                 | `store.test.ts`, `store-paging.test.ts`, `database.test.ts`, `sessions.test.ts` | Real SQLite in memory: migrations, the audit log, paging, sessions, backup and restore.                                                                 |
| Worker                  | `worker.test.ts`                                                                | Runs one pass, and stops cleanly.                                                                                                                       |
| Web app                 | `apps/web/test/web.test.ts`, `apps/web/test/actions.test.ts`                    | Form validation, rate limits, session tokens, the CSP, and every server action with and without a valid session.                                        |

## Checks that call real services

These are not run in CI. Each prints PASS or FAIL per step.

| Command                   | What it checks                                                                                                                                                   | Needs                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `npm run validate:llm`    | The configured model: a plain answer, an answer that follows a JSON schema, and a full Greek triage against the local demo app.                                  | The `TEND_LLM_*` settings. With Anthropic or a hosted endpoint, each run makes a few paid calls.             |
| `npm run validate:github` | Reading the target repository, and that the guard refuses forbidden requests. With `-- --write`: creating an issue, a branch, a commit and a draft pull request. | `TEND_GITHUB_TOKEN` and `TEND_TARGET_REPO`. Use `--write` only on a test repository.                         |
| `npm run eval`            | Scores the model on 13 labelled reports in 7 languages.                                                                                                          | A model. With a 7B model on a CPU it takes about 20 minutes. `scripts/eval-gpu.sh` runs it on an NVIDIA GPU. |
| `npm run bench`           | The database paths and the pipeline overhead, with 10,000 reports.                                                                                               | Nothing.                                                                                                     |

To try `validate:github` without GitHub, start the local simulator:

```sh
npx tsx scripts/sim/fake-github.ts       # terminal 1: listens on 127.0.0.1:4010
TEND_GITHUB_API_URL=http://127.0.0.1:4010 TEND_GITHUB_TOKEN=sim-token \
  TEND_TARGET_REPO=sim/demo npm run validate:github -- --write   # terminal 2
```

The simulator follows GitHub's documentation, but it is not GitHub. A pass against it does not
show that the real API behaves the same way.

## Manual checks

- The screen-reader procedure in [ACCESSIBILITY.md](ACCESSIBILITY.md).
- The demo walk-through in [DEMO_SCRIPT.md](DEMO_SCRIPT.md).

Record what you ran, and the result, in [execution/TEST_EVIDENCE.md](execution/TEST_EVIDENCE.md).
