# Deploying Tend on a server

Status: **prepared, not deployed.**

- The files in `deploy/` were checked with `docker compose config` (Docker Compose 5.7.1).
- The same images ran on Docker Desktop (Linux containers) on 2026-12-11.
- No public server has run them yet.

For a first try on your own machine, the README's quick start is enough. This page is for a
server that other people reach over the internet.

## What you need

- **A Linux server with Docker and Compose 2.24.4 or later** (the overlay uses `!reset`). Idle, the containers use about 130 MiB (web) and
  40 MiB (worker). The image is 1.4 GB.
- **A model.**
  - **A local model** needs much more than Tend does. The `qwen2.5:7b-instruct` download is 4.7 GB;
    loaded by Ollama on the build machine, it took 5.1 GB (`/api/ps`). On a CPU, one report takes minutes; see [EVALUATION.md](EVALUATION.md).
  - **A hosted, OpenAI-compatible endpoint, or Anthropic**, needs only its API key.
- **A domain name** pointing at the server, with ports 80 and 443 open.
- **A GitHub token**, only if Tend should act on a real repository. See
  [SECURITY.md](SECURITY.md#the-github-token).

## Steps

1. Copy `.env.example` to `.env` and set at least:
   - `TEND_ADMIN_PASSWORD`, a long passphrase;
   - `TEND_SESSION_SECRET`, from `openssl rand -hex 32`;
   - `TEND_LLM_*`, your model.

   Keep `TEND_GITHUB_MODE=local` until everything else works. Then follow the README section
   "Connecting a real GitHub repository".

2. Start Tend behind Caddy, which gets a TLS certificate by itself:

   ```sh
   TEND_DOMAIN=tend.example.org docker compose \
     -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build
   ```

   For a model in Docker too, add `--profile ollama`, set
   `TEND_LLM_BASE_URL=http://ollama:11434/v1` in `.env`, then run
   `docker compose exec ollama ollama pull qwen2.5:7b-instruct`.

   The overlay does three things:
   - It stops publishing the web app on port 3000, so only Caddy can reach it.
   - It sets `TEND_TRUST_PROXY=true`, so rate limits apply per client.
   - It adds a Strict-Transport-Security header.

3. Check:
   - `curl -fsS https://tend.example.org/health` answers `{"status":"ok"}`.
   - The response headers include `content-security-policy` and `strict-transport-security`.
4. Sign in at `/dashboard`. Send yourself a test report and watch it arrive.
5. Schedule backups, and keep copies off the server. See [OPERATIONS.md](OPERATIONS.md).

## With another reverse proxy

nginx, Traefik or a hosting platform work too, if the proxy does all of these:

- terminates TLS;
- passes the `Host` header unchanged. Next.js compares it with `Origin` on every server action;
- puts the client address last in `X-Forwarded-For`, appending it or replacing the header (Caddy replaces it for clients it does not trust). Tend reads the right-most entry;
- sets `Strict-Transport-Security` if you want it.

Set `TEND_TRUST_PROXY=true` only when such a proxy is the sole way in.

## Updating

```sh
git describe --tags --always        # note this: it is the version to go back to
git pull
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml up -d --build
```

Database migrations run when the containers start. Take a backup first. Stopping the worker is
safe: it finishes the step it is on (up to 25 seconds) and starts nothing new. To go back to the
version you noted, see **Rollback** in [OPERATIONS.md](OPERATIONS.md#rollback).

## Not covered

- Several web instances. Rate limits and the fallback session secret live in one process.
  SQLite is one file on one machine.
- Off-site backups, log shipping and uptime alerts. Use what your server already has. `/health`
  works for uptime monitors, and both containers log to standard output.
