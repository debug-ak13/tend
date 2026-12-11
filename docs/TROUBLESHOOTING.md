# Troubleshooting

Start with the logs: `docker compose logs worker` and `docker compose logs web`. Without Docker,
look in the terminals running `npm run dev:worker` and `npm run dev:web`. Each worker line
starts with a time and `[tend-worker]`. Every decision and outside action is also in the
dashboard's **Audit log**.

## Installing and starting

| What you see                                                 | Cause and fix                                                                                                                                                                            |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci` tries to compile `better-sqlite3` and fails.        | Install scripts were turned back on. The repository's `.npmrc` skips them on purpose: `better-sqlite3` ships prebuilt binaries. Keep `.npmrc` and run `npm ci` from the repository root. |
| The worker exits at once with `TEND_LLM_MODEL is not set.`   | Set `TEND_LLM_MODEL` in `.env` (see [CONFIGURATION.md](CONFIGURATION.md)).                                                                                                               |
| `TEND_GITHUB_MODE=github needs TEND_GITHUB_TOKEN to be set.` | Either set the token and `TEND_TARGET_REPO`, or go back to `TEND_GITHUB_MODE=local`.                                                                                                     |
| The containers cannot write to `/data` after an upgrade.     | The volume was created by an older image that ran as root. Run the one-line fix in [OPERATIONS.md](OPERATIONS.md#volumes-created-before-the-image-ran-as-a-normal-user).                 |
| A password with `$` or `#` does not work.                    | Put the value in single quotes in `.env`: `TEND_ADMIN_PASSWORD='pa$$#word'`.                                                                                                             |

## Signing in

| What you see                                                           | Cause and fix                                                                                                                                                                                                                     |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| "Sign-in is turned off: TEND_ADMIN_PASSWORD is not set on the server." | Set `TEND_ADMIN_PASSWORD` and restart the web app.                                                                                                                                                                                |
| Everyone is signed out after each restart.                             | `TEND_SESSION_SECRET` is not set, or is shorter than 16 characters, so a random secret is made at each start. Set it.                                                                                                             |
| "Too many attempts. Please wait 15 minutes."                           | The sign-in limit was reached. Without `TEND_TRUST_PROXY` all visitors share it, so someone else's attempts count too. Wait, or restart the web app to clear the limits. See [SECURITY.md](SECURITY.md#limits-risks-that-remain). |
| Signed out right after changing the password.                          | Expected: a new password ends every session.                                                                                                                                                                                      |

## Triage

| What you see                                                                  | Cause and fix                                                                                                                                                                                                                     |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A report stays "New, waiting for triage".                                     | Is the worker running? Its log says `started.` and then one line per pass with work. On a CPU, a 7B model takes minutes per report.                                                                                               |
| `Could not reach the language model at …: fetch failed` (or `ECONNREFUSED`)   | Wrong `TEND_LLM_BASE_URL`, or the model server is down. Inside Docker, Ollama on the host is `http://host.docker.internal:11434/v1`, and the bundled Ollama service is `http://ollama:11434/v1`. Short outages are retried twice. |
| `…: no answer within 600000 ms`                                               | The model is too slow for `TEND_LLM_TIMEOUT_MS`. Use a smaller or faster model, or raise the limit. A timed-out call is not retried.                                                                                              |
| `The language model stopped at its token limit, so the answer is incomplete.` | The model's context or output limit is too small. With Ollama, use a model with a larger context.                                                                                                                                 |
| `The language model returned a response that is not JSON.`                    | The model did not follow the format. Small models do this sometimes; the attempt counts, and the worker tries again. Try a larger model.                                                                                          |
| "Triage failed" on a report, with a **Retry triage** button.                  | Three attempts failed. Fix the cause shown, then press the button.                                                                                                                                                                |
| Wrong category, missed duplicates, poor replies in some languages.            | Model quality, not a bug: see [EVALUATION.md](EVALUATION.md). Edit the draft or reject it. A larger model helps.                                                                                                                  |

## Approved actions

| What you see                                                     | Cause and fix                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| An action is "failed" with "GitHub's rate limit was reached".    | Nothing was changed. Wait for the time shown, then press **Try again**.                                                                                                                                                                          |
| "The code changed since this fix was drafted".                   | The file changed on the default branch after the fix was drafted, so Tend refused to commit an old version. Reject this action. Make the fix by hand, or submit the report again to get a fresh draft.                                           |
| An action failed with a 5xx error or a timeout.                  | The request may still have been carried out. **Check GitHub first**, then press **Try again** only if nothing was created. A retried pull request uses a new branch (`…-retry-1`); the branch left by the failed attempt can be deleted by hand. |
| "Tend only writes to its own branches" or another guard message. | The guard refused a request Tend must never make. This should not happen; please report it (see [SECURITY.md](../SECURITY.md)).                                                                                                                  |
