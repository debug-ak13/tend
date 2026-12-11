# Phase 3: the overwritten `.env` in `C:\self\tend-public`

No secret value appears in this document. Where a file was examined, only key names, value
lengths or counts of matches were read.

## What happened

| Time (UTC)                          | Evidence                                                                    | Event                                                                                                                                                                                                                                                                                   |
| ----------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-10 17:21                    | session transcript                                                          | The release-candidate work created a test `.env`, guarded by `test ! -e .env` (it did not overwrite anything)                                                                                                                                                                           |
| 2026-12-10 17:35                    | transcript; shared hand-over note                                           | That test `.env` was deleted                                                                                                                                                                                                                                                            |
| 2026-12-10 17:35 → 2026-12-11 10:17 | all Claude Code transcripts under this user's `~/.claude/projects` searched | **No recorded tool call wrote `C:\self\tend-public\.env`**                                                                                                                                                                                                                              |
| 2026-12-11 10:17:15                 | transcript                                                                  | A command of the completion work ran `ls .env` (output: `.env`), then wrote a throwaway file over it. The original was never printed or read                                                                                                                                            |
| 2026-12-11 10:51:05                 | transcript                                                                  | The completion work deleted its throwaway `.env`                                                                                                                                                                                                                                        |
| 2026-12-11 10:51:52                 | another session's transcript                                                | `ls -la .env`: "No such file or directory"                                                                                                                                                                                                                                              |
| 2026-12-11 10:54:40                 | file timestamp                                                              | A new `.env` (279 bytes) appeared. No recorded tool call wrote it. It has the same six keys and value lengths as the throwaway file (admin password 24 characters, session secret 64; local model settings; `TEND_GITHUB_MODE=local`; no GitHub token, no API key). It is left in place |

**What cannot be established:** who created the original file, when, and what it contained.
Its contents are not reconstructed or guessed here.

## What could have depended on it

`.env` at the repository root is read by:

- `packages/core/src/config.ts` (`loadEnvFile`): every Tend process run from the checkout (web
  app, worker, `npm run eval`, `validate:llm`, `validate:github`) loads it, **without
  overwriting** variables already set;
- `docker-compose.yml` (`env_file`) for the `web` and `worker` containers;
- `npm run eval` also via `tsx --env-file-if-exists=.env`.

The keys it can hold are those in `.env.example`. The sensitive ones are `TEND_GITHUB_TOKEN`,
`TEND_LLM_API_KEY`, `TEND_LLM_FALLBACK_API_KEY`, `TEND_ADMIN_PASSWORD` and
`TEND_SESSION_SECRET`. Whether the original held any of them is unknown.

Other places checked: the private checkout `C:\self\tend` has its own `.env` (dated 2026-12-09);
it was not opened. The one running container with "tend" in its name, `tend-ollama-1`, belongs
to Compose project `tend` with working directory `C:\self\tend`, not this checkout.

## Could a credential have been exposed?

While the original file existed, two runs from this checkout loaded it: the 7B evaluation
(09:44 UTC) and `validate:llm` (10:05 UTC). Both set the provider, model URL and model on the
command line, and the loader does not overwrite set variables, so model requests went only to
Ollama on `localhost:11434`. If the file held `TEND_LLM_API_KEY`, the OpenAI-compatible
provider would have sent it as a Bearer header **to that local Ollama only**. The GitHub
validation at 10:00 UTC set its own (simulator) token on the command line, so a token in the file
was not used.

| Possible route out       | Checked                                                                                | Result                                                              |
| ------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Git history              | `gitleaks git` (2026-12-11); `.gitignore` line 2 ignores `.env`                        | No leaks                                                            |
| Docker images            | `.dockerignore` lines 5–6 exclude `.env` and `.env.*`                                  | Not in any image                                                    |
| Container environment    | `tend-cp` containers, images and volume                                                | Removed on 2026-12-11                                               |
| Tool output in this work | transcript; scratch files and `eval/results/` searched for token patterns (count only) | 0 files with token-shaped strings; the file's contents never appear |

**Assessment:** no route by which the original values left this machine was found. The loss is
an availability problem (values gone), not a confidentiality one, as far as the evidence goes.

## Rotation

Nothing was rotated, because no credential can be identified: there is nothing safe to revoke
without knowing what the file held. Recommended to the owner:

- If the file held a **GitHub token**: revoke it in GitHub settings (Developer settings →
  Personal access tokens) and issue a new one, scoped to the one target repository. The value is
  lost, and a live token nobody holds should not stay valid.
- If it held an **Anthropic or other model API key**: revoke it in the provider's console and
  issue a new one, for the same reason.
- `TEND_ADMIN_PASSWORD` and `TEND_SESSION_SECRET` are local to the deployment: set new values.
  Changing the password ends all existing sessions by design.
- The `gh` CLI login used in Phase 5 was not in that file and is unaffected.

Recovery was attempted but not possible without administrator rights: the Volume Shadow Copy
query failed ("Initialization failure"). A File History registry key exists; whether File History
covers `C:\self` was not checked.

## Services still configured correctly

Tend in this checkout runs from environment variables; every check in this finalization set
its own variables and passed (Phases 5–8). Nothing else on this machine was found to depend on
`C:\self\tend-public\.env`.

## Follow-up (2026-12-11, 14:50 +02:00)

- **File History:** the service is stopped and this user has no File History configuration
  (`%LOCALAPPDATA%\Microsoft\Windows\FileHistory\Configuration` does not exist). No backup of
  the original file exists through it.
- **The private checkout's `.env`** (`C:\self\tend\.env`, 2026-12-09), checked by key and value
  length only: `TEND_GITHUB_TOKEN`, `TEND_LLM_API_KEY` and `TEND_LLM_FALLBACK_API_KEY` are
  **empty**; `TEND_ADMIN_PASSWORD` (12 characters) and `TEND_SESSION_SECRET` (64) are set;
  `TEND_GITHUB_MODE=local`. So the one other `.env` on this machine holds no third-party
  credential. This does not prove the lost file held none.
- **The only third-party credential known to exist** for this work is the owner's `gh` CLI login
  (in the system keyring, never in a `.env`); it is unaffected.

**Rotation checklist for the owner**, in priority order:

1. **GitHub** (high, only if you ever put a token in `C:\self\tend-public\.env`): GitHub →
   Settings → Developer settings → Personal access tokens. Revoke any token you cannot place,
   especially one scoped to `debug-ak13/tend`.
2. **Model providers** (high, same condition): revoke any Anthropic or other API key you cannot
   place, in the provider's console.
3. **Local secrets** (low): new `TEND_ADMIN_PASSWORD` and `TEND_SESSION_SECRET` for any
   deployment that used that file. They never left this machine.

Nothing was rotated here: no credential could be identified, and revoking unknown tokens blindly
could break something else.
