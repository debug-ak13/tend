# Running Tend: health, backup, restore, upgrade

Tend keeps all of its state in one SQLite file, `tend.sqlite`, in the data folder
(`TEND_DATA_DIR`, `/data` in Docker). Back that file up and you have everything: reports,
triage results, proposed actions, decisions and the audit log. Secrets are not in it; they
stay in `.env`.

## Health check

`GET /health` answers `200 {"status":"ok"}` when the web app can read the database, and `503`
otherwise. It reveals nothing else. `docker-compose.yml` uses it as the web container's health
check, so `docker compose ps` shows `healthy` once Tend is up.

The worker has no health endpoint. Its log (`docker compose logs worker`) shows each pass that
did something and every error.

## Backup

A backup can be taken while Tend is running (SQLite's online backup). The copy is checked with
SQLite's integrity check before the command reports success, and an existing file is never
overwritten.

```sh
# Without Docker: writes <data folder>/backups/tend-<time>.sqlite
npm run backup
# or choose the file
npm run backup -- /somewhere/safe/tend-2026-12-10.sqlite

# With Docker: the backup is written inside the data volume, then copied out
docker compose exec web npm run backup
docker compose cp web:/data/backups/<file name printed above> ./
```

Keep backups somewhere other than the server. They contain reporters' names and contact
details if reporters gave them, so store them as carefully as the server itself.

## Restore

Stop Tend first: restoring under a running web app or worker can lose the newest changes.
Nothing is deleted: the current database is kept beside the restored one as
`tend.sqlite.before-restore-<time>`. If the backup is from an older version of Tend, its schema
is brought up to date on the next start.

```sh
# Without Docker (stop npm run dev:web and dev:worker first)
npm run restore -- /somewhere/safe/tend-2026-12-10.sqlite

# With Docker
docker compose stop web worker
docker compose cp ./tend-2026-12-10.sqlite worker:/data/restore.sqlite
docker compose run --rm --no-deps worker npm run restore -- /data/restore.sqlite
docker compose up -d
```

## Stopping

`docker compose stop` (or Ctrl+C without Docker) is safe. The worker finishes the step it is
on, waits up to 25 seconds for it, starts nothing new and logs `stopped cleanly`. Docker allows
it 30 seconds before forcing it. If it is killed during a GitHub action anyway, that action is
marked failed on the next start and never run twice: check GitHub, then use **Try again** on the
report page if nothing was created.

## Upgrade

```sh
npm run backup                      # or the Docker form above
git pull
docker compose up --build -d        # migrations run automatically on start
```

Each migration runs once, inside a transaction; take a backup before upgrading all the same. The web app and
the worker may both start at the same moment; whichever gets there first applies a migration
and the other skips it.

### Volumes created before the image ran as a normal user

Since the release-candidate work (December 2026) the containers run as the unprivileged
`node` user. A data volume created by an older image belongs to `root`, and the new containers
cannot write to it ("attempt to write a readonly database" or "permission denied" in the
logs). Give the volume to the `node` user once:

```sh
docker compose run --rm --no-deps --user root worker chown -R node:node /data
```

## On a server

HTTPS, the reverse proxy and the production settings are in [DEPLOYMENT.md](DEPLOYMENT.md).
When something goes wrong, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
