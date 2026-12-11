# Phase 5: real API validation

## GitHub: passed (read and write)

Credential: the repository owner's existing `gh` login (`debug-ak13`), passed to the script as
`TEND_GITHUB_TOKEN="$(gh auth token -u debug-ak13)"` and never printed. It is an OAuth token
with the `repo` scope, which is broader than the fine-grained, one-repository token the README
recommends. So this run validates Tend's client against the real API; it does not validate
fine-grained token permissions.

**Target.** There is no `tend-demo-app` repository yet, and writing validation issues and pull
requests into the real project would leave permanent noise there. So a private throwaway
repository was created for this run: `debug-ak13/tend-write-validation` (created with a README).

| Run                    | Command                                                                                | Result                                             |
| ---------------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------- |
| Read, own repository   | `TEND_TARGET_REPO=debug-ak13/tend npm run validate:github`                             | ALL PASSED, 6/6                                    |
| Read, large repository | `TEND_TARGET_REPO=vitest-dev/vitest npm run validate:github`                           | ALL PASSED, 6/6; 396 open issues read across pages |
| Read and write         | `TEND_TARGET_REPO=debug-ak13/tend-write-validation npm run validate:github -- --write` | **ALL PASSED, 10/10** at 2026-12-11T11:13:04Z      |

The write run covered authentication; reading the default branch, issues, files and a file; the
two guard refusals (default branch, `.github/`), which never reach GitHub; creating issue #1;
creating branch `tend/validate-2026-12-11t11-12-58-609z`; committing one file to it; and opening
pull request #2 as a draft.

**Responses checked afterwards** through the API: issue #1 open with the expected title; pull
request #2 `draft: true`, head = the new branch, base `main`, 1 changed file.

**Cleanup:** issue #1 closed (not planned), pull request #2 closed, the branch deleted (`204`),
the repository archived (still private). Deleting the repository needs the `delete_repo` scope,
which the login does not have; the owner can delete it with
`gh auth refresh -s delete_repo` then `gh repo delete debug-ak13/tend-write-validation --yes`.

**Note:** Octokit printed that `POST /repos/{owner}/{repo}/issues` in the current API version is
scheduled for removal on 2028-03-10. That is a future maintenance item, not a failure.

## Anthropic: blocked, no credential

No Anthropic API key exists for this project: none in the environment (only variable _names_
were checked), and this checkout's `.env` has none. The private checkout `C:\self\tend` was not
opened. This work does not use the coding assistant's own credentials for the project, and does
not buy credit.

What could be verified without a key, at no cost:

| Command                                                                                                                                                        | Result                                                                                       |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `TEND_LLM_PROVIDER=anthropic TEND_LLM_BASE_URL=https://api.anthropic.com TEND_LLM_API_KEY=not-a-real-key TEND_LLM_MODEL=claude-haiku-5-5 npm run validate:llm` | All 3 steps failed fast (203–316 ms) with `HTTP 401 authentication_error: invalid x-api-key` |

This shows the provider reaches the real endpoint with the expected headers, treats 401 as
final (no retries, by design), and reports the server's error plainly. Model availability,
response parsing, schema checks against real answers, timeouts and retries against the real
service are **not** verified. They are covered by contract tests against Anthropic's documented
formats (`packages/core/test/llm.test.ts`).

**To complete it** (owner, about three short requests):

```sh
TEND_LLM_PROVIDER=anthropic TEND_LLM_API_KEY=<key> TEND_LLM_MODEL=<model> npm run validate:llm
```

Expected: `ALL PASSED: 3 step(s)`.
