# Running Tend: health, backup, restore, upgrade, rollback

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
git describe --tags --always        # note this: it is the version to go back to
npm run backup                      # or the Docker form above; keep the file name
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

## Rollback

Use this when a new version misbehaves and you want the one you ran before. You need the
version you noted before upgrading and the backup you took then. On a server, add
`-f docker-compose.yml -f deploy/docker-compose.prod.yml` after `docker compose` in every
command below; that file first appeared in `v0.1.0-rc.2`, so a server set up with it cannot go
back further than that. In Git Bash on Windows, run `export MSYS_NO_PATHCONV=1` first, or it
rewrites paths such as `/data/restore.sqlite` into Windows paths and the restore fails.

**1. Keep the data, or restore the backup?** An older version applies only the migrations it
knows and leaves the rest alone, so it can keep running on the newer database as long as the
newer migrations only added tables or indexes. See what they did:

```sh
git diff <previous version> HEAD -- packages/core/src/db/migrations.ts
```

- Only `CREATE TABLE` and `CREATE INDEX`: keep the data (2a). Nothing written since the upgrade
  is lost. This is the case between `v0.1.0-rc.1` and `v0.1.0-rc.2`: migration 3 adds the
  sessions table and migration 4 adds indexes.
- Anything else, or a damaged database: restore the backup (2b). Reports, decisions and audit
  events written after the backup are lost.

**2a. Keep the data.**

```sh
docker compose stop
git checkout <previous version>
docker compose up --build -d
```

Maintainers may have to sign in again.

**2b. Restore the backup.**

```sh
docker compose stop
git checkout <previous version>
docker compose build
docker compose cp ./<backup file> worker:/data/restore.sqlite
docker compose run --rm --no-deps worker npm run restore -- /data/restore.sqlite
```

Before you start the worker, list the actions the backup holds as approved but not yet carried
out. The worker will carry them out, and some of them may already have been carried out on
GitHub after the backup was taken:

```sh
docker compose run --rm --no-deps worker node -e 'const db = require("better-sqlite3")("/data/tend.sqlite"); console.table(db.prepare("SELECT id, kind, report_id FROM proposed_actions WHERE status = ? AND execution_started_at IS NULL").all("approved"))'
```

For each one, look on GitHub for the issue or draft pull request it would create. If it is
already there, mark the action failed so it is not done twice (this writes no audit event, so
note it yourself):

```sh
docker compose run --rm --no-deps worker node -e 'require("better-sqlite3")("/data/tend.sqlite").prepare("UPDATE proposed_actions SET status = ?, error = ? WHERE id = ?").run("failed", "Already done before the rollback", process.argv[1])' <action id>
```

Then start Tend with `docker compose up -d`.

**3. Check it.** `docker compose ps` shows the web container `healthy`; sign in and open a
report. To upgrade again later, `git checkout main` first, then follow **Upgrade**.

## On a server

HTTPS, the reverse proxy and the production settings are in [DEPLOYMENT.md](DEPLOYMENT.md).
When something goes wrong, see [TROUBLESHOOTING.md](TROUBLESHOOTING.md).
