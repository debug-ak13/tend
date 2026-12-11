# Configuration reference

Tend reads its settings from environment variables. When it starts, it also loads `.env` from
the repository root; a variable that is already set in the environment wins. Docker Compose
reads the same file. `.env.example` lists every setting, with comments.

`.env` is read the way Docker Compose reads it:

- `KEY=value`, optionally starting with `export `.
- A value in single or double quotes is taken exactly as written.
- In an unquoted value, ` #` starts a comment.

One difference: Compose expands `$NAME` inside values and Tend does not. So put any value that
contains `$` or `#` in single quotes.

## Language model

| Variable                     | Default                     | Meaning                                                                                                                                                                                                                     |
| ---------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEND_LLM_PROVIDER`          | `openai-compatible`         | `openai-compatible` for Ollama, llama.cpp, vLLM, LM Studio or a hosted OpenAI-style API. `anthropic` for Anthropic's Messages API.                                                                                          |
| `TEND_LLM_MODEL`             | none, **required**          | The model name, for example `qwen2.5:7b-instruct` (Ollama) or an Anthropic model id. The worker does not start without it.                                                                                                  |
| `TEND_LLM_BASE_URL`          | `http://localhost:11434/v1` | Server address. For Anthropic the default is `https://api.anthropic.com`; set it only for a proxy.                                                                                                                          |
| `TEND_LLM_API_KEY`           | empty                       | Sent as `Authorization: Bearer` for OpenAI-style servers and as `x-api-key` for Anthropic. Required for Anthropic.                                                                                                          |
| `TEND_LLM_TIMEOUT_MS`        | `600000` (10 min)           | Time limit for one model call, including a streamed answer. A timed-out call is not retried.                                                                                                                                |
| `TEND_LLM_MAX_RETRIES`       | `2`                         | Extra attempts after a short-lived failure: a dropped connection, HTTP 408, 409, 425, 429, 5xx or 529. Allowed values are 0–10; empty or invalid means 2. The wait doubles from 1 s, or follows `Retry-After` (up to 60 s). |
| `TEND_LLM_FALLBACK_PROVIDER` | `openai-compatible`         | Optional second model, tried once when the first one still fails after its retries. Same meanings as above.                                                                                                                 |
| `TEND_LLM_FALLBACK_MODEL`    | empty                       | Setting this turns the fallback on.                                                                                                                                                                                         |
| `TEND_LLM_FALLBACK_BASE_URL` | as above                    |                                                                                                                                                                                                                             |
| `TEND_LLM_FALLBACK_API_KEY`  | empty                       |                                                                                                                                                                                                                             |

## GitHub

| Variable              | Default               | Meaning                                                                                                                                                                   |
| --------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEND_GITHUB_MODE`    | `local`               | `local` makes no GitHub calls. Files come from `TEND_LOCAL_REPO_DIR`, and "created" issues and pull requests are recorded in Tend's database. `github` uses the real API. |
| `TEND_TARGET_REPO`    | `local/tend-demo-app` | `owner/name` of the one repository Tend may use. Required in `github` mode.                                                                                               |
| `TEND_GITHUB_TOKEN`   | empty                 | Required in `github` mode: a fine-grained token for that one repository, with Contents, Issues and Pull requests set to read and write. See [SECURITY.md](SECURITY.md).   |
| `TEND_GITHUB_API_URL` | empty (github.com)    | Only for GitHub Enterprise Server, for example `https://github.example.org/api/v3`.                                                                                       |
| `TEND_LOCAL_REPO_DIR` | `./demo-app`          | The folder read in `local` mode, relative to the repository root.                                                                                                         |

Every GitHub request has a 30-second time limit:

- **Reads** are tried again after a 5xx answer, a dropped connection or a timeout, up to 2 more
  times, so one read can take up to about 90 seconds before it fails.
- **Rate limits:** a request refused for a rate limit is sent again after the reset, but only if
  the reset is within 60 seconds. Otherwise it fails with a message saying when the limit resets.
- **Writes** are never sent twice after a 5xx answer, because that could create a duplicate.

## Storage and the worker

| Variable              | Default  | Meaning                                                                            |
| --------------------- | -------- | ---------------------------------------------------------------------------------- |
| `TEND_DATA_DIR`       | `./data` | Folder for `tend.sqlite` and its backups. In Docker it is `/data`, a named volume. |
| `TEND_WORKER_POLL_MS` | `3000`   | How often the worker looks for new reports and approved actions.                   |

## Maintainer dashboard

| Variable                | Default            | Meaning                                                                                                                                                                                                                                                                                                                                            |
| ----------------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `TEND_ADMIN_PASSWORD`   | empty: sign-in off | The one maintainer password. Without it nobody can approve anything. Changing it ends every open session.                                                                                                                                                                                                                                          |
| `TEND_SESSION_SECRET`   | random per process | At least 16 characters, for example from `openssl rand -hex 32`. Signs the session cookie. Without it, a random secret is made at start, and every restart signs everyone out.                                                                                                                                                                     |
| `TEND_PUBLIC_DASHBOARD` | `false`            | `true` lets anyone read the dashboard, for a public demo. Visitors do not see reporters' names or contact details, and cannot change anything. They do see the text of each report.                                                                                                                                                                |
| `TEND_TRUST_PROXY`      | `false`            | `true` only behind a reverse proxy you control that sets `X-Forwarded-For`. The limits are 5 reports per 10 minutes and 10 sign-in attempts per 15 minutes per client, and 60 reports and 30 sign-in attempts across all clients. Without this setting every visitor counts as the same client, so the whole server gets 5 reports per 10 minutes. |

## Read by scripts only

| Variable   | Used by        | Meaning                                                                                                          |
| ---------- | -------------- | ---------------------------------------------------------------------------------------------------------------- |
| `PORT`     | `next start`   | Web port. The Docker image sets 3000.                                                                            |
| `NODE_ENV` | Next.js, proxy | `production` in the Docker image. `development` relaxes the Content-Security-Policy for React's debugging tools. |
