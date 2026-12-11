# Phase 1: final review of the pull request

## Scope and method

The branch had two full independent code reviews before this phase (final report, §7). Reviewing
the whole 72-file diff a third time would repeat them, so this phase did three narrower things:

1. **An independent review of everything changed after the second review**
   (`git diff 27ba9ac..dd648db -- packages apps deploy .github docker-compose.yml`): the retry
   branch shortening, the new tests and the production overlay. The reviewer ran the affected
   tests (executor 7/7; report page, viewer and actions 18/18) and reported **no verified
   defects**. It confirmed: a shortened retry branch always fits the guard and never ends in
   `-`; retry branches cannot collide (drafted names are at most 56 characters and maintainers
   cannot edit `branchName`); the overlay no longer overrides the model URL, so it works for
   both Ollama and Anthropic.
2. **Every earlier fix is in the final tree** (checked with `grep` on `dd648db`):
   retry branch length (`executor.ts:77`), retry count from `action.retry_requested` audit events,
   fallback secret on `globalThis` (`session.ts`), `MAX_OPEN_ISSUES` and `MAX_ISSUE_PAGES`
   (`octokit.ts`), no `TEND_LLM_BASE_URL` override in `deploy/docker-compose.prod.yml`, the
   overlay check and `deploy/**` paths in `docker.yml`, the Secure-cookie test.
3. **Whole-diff checks:**
   - Dependencies: `package-lock.json` is unchanged; `package.json` only gains the
     `validate:github`, `validate:llm` and `bench` scripts and adds `scripts` to `typecheck`.
   - Secrets: no token-shaped string (`sk-ant-`, `ghp_`, `github_pat_`, `gho_`, AWS keys, PEM
     headers) in any added line; `gitleaks git` reports no leaks.

## Squash merge

`main` has not moved since the branch was cut (merge base `4d33fdd` = base head), and GitHub
reports the PR as `clean`. A squash merge therefore produces exactly the tree of the PR head, so
it cannot omit files. It also removes commit `43d38a2`, the one intermediate commit that does
not build on its own (final report, §16), from `main`'s history.

## Issues fixed in this phase

One, found while checking the GPU script (Phase 6): `scripts/eval-gpu.sh` had a shellcheck
warning (SC1007, an empty assignment written as `KEY= \`), and on a machine without an NVIDIA
GPU it left a stopped container behind with only Docker's error. Both are fixed; see
[PHASE-06-GPU.md](PHASE-06-GPU.md).
