# Final operational verification

Date: 2026-12-11, 15:29–15:45 +02:00. Commit: `608fe30` (`main`, equal to `github/main`).
Machine: Windows 11, Node 26.15.0 locally (CI uses Node 22), Docker Desktop.

This started as a verification pass on `608fe30`. It found one accessibility defect (§8a). At
the owner's request it was fixed, and the fix was committed with this report as `5f9cf20` and
pushed to `main`; CI passed on it. No configuration, branch or GitHub setting was changed.

Status words: **PASS** means verified with evidence named here. **FAIL** means a real defect or
unmet requirement. **BLOCKED** means an outside resource is missing. **NOT TESTED** means there
is no valid evidence. **N/A** means not relevant to this release.

## 1. Repository and release integrity

| Check                      | Command                                                    | Result                                                                                                   |
| -------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Branch, HEAD, working tree | `git branch --show-current`, `git rev-parse`, `git status` | `main`, `608fe30`, clean before this file                                                                |
| Remote                     | `git remote get-url github`                                | `https://github.com/debug-ak13/tend.git`                                                                 |
| `main` on GitHub           | `git fetch --prune`                                        | `608fe30`                                                                                                |
| Remote branches            | `gh api repos/debug-ak13/tend/branches`                    | only `main`; `completion/phases-0-12`, `completion/remaining-local` and `completion/closure` are deleted |
| Pull requests              | `gh pr view 1..3`                                          | #1 merged as `43edc0a`, #2 as `d579c7d`, #3 as `608fe30`                                                 |
| Tag `v0.1.0-rc.1`          | `git cat-file -t`, `git rev-parse v0.1.0-rc.1^{}`          | annotated tag on `4d33fdd`, an ancestor of `main`; GitHub pre-release, not a draft                       |

**Discrepancy, not a defect:** the tag and its pre-release point at `4d33fdd`, before the three
merged pull requests. `main` is three squash commits ahead. Users who download the
`v0.1.0-rc.1` archive do not get the work of PRs #1–#3. A new tag would fix this, if the owner
wants one; nothing was tagged here.

## 2. Credentials and the lost `.env`

Values were never printed. Only key names and "populated / empty / absent" were read.

| Item                                                                  | Result                                                                                                                      |
| --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Secret-type keys the app expects (`.env.example`)                     | `TEND_GITHUB_TOKEN`, `TEND_LLM_API_KEY`, `TEND_LLM_FALLBACK_API_KEY`, `TEND_ADMIN_PASSWORD`, `TEND_SESSION_SECRET`          |
| Values in `.env.example`                                              | all five empty (placeholders only)                                                                                          |
| Ignore rules                                                          | `.gitignore` line 2 `.env`, line 3 `.env.*`, line 5 `data/`                                                                 |
| Env files ever tracked                                                | only `.env.example` (`git log --all --name-only`)                                                                           |
| `C:\self\tend-public\.env` (not tracked)                              | admin password and session secret populated; GitHub token and both model keys absent                                        |
| `C:\self\tend\.env` (not tracked; checked earlier today, same method) | GitHub token and both model keys empty; admin password and session secret populated                                         |
| History scan                                                          | `gitleaks git --redact .`: about 1.24 MB scanned, **no leaks**                                                              |
| Working-tree scan                                                     | `gitleaks dir --redact .`: 10 `generic-api-key` hits, all in untracked, ignored files: `.env` (2) and `apps/web/.next/` (8) |

The `.next/` hits are the keys Next.js generates for each build (preview mode and server-action
encryption). They are build output, ignored by Git and Docker, and regenerated on every build.
They are not an exposure.

**Limits.** A clean scan says nothing about what the lost file held. Its contents are unknown
([PHASE-03](../completion/FINALIZATION/PHASE-03-SECURITY-INCIDENT.md)). No route by which it
left the machine was found. No credential was revoked or rotated.

**Credential audit (2026-12-11, 16:25–16:35 +02:00).** Only metadata was read: token names,
counts and "last used". No token or key value was displayed or copied.

| Account or place                                | How it was read                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `debug-ak13/tend`: who can write                | `gh api repos/debug-ak13/tend/collaborators`, `keys`, `hooks` | one collaborator, `debug-ak13`; 0 deploy keys; 0 webhooks                                                                                                                                                                                                                                                                                                                                                                                             |
| `gh` CLI logins                                 | `gh auth status` (token hidden)                               | `debug-ak13` (active) and `akaisis-adv`, both in the Windows keyring, not in any `.env`                                                                                                                                                                                                                                                                                                                                                               |
| GitHub `akaisis-adv`: personal access tokens    | the owner's signed-in Chrome, Settings → Developer settings   | 0 fine-grained, 0 classic. Authorized OAuth apps: GitHub CLI, Visual Studio Code (used recently), Context7, Git Credential Manager, Sourcetree (never used)                                                                                                                                                                                                                                                                                           |
| GitHub `debug-ak13`: personal access tokens     | the owner's Chrome, signed in as `debug-ak13` (16:50)         | 0 classic. 2 fine-grained, `webkit-token` and `marketplace`, **both expired**, so they no longer work. The security log shows no other token created                                                                                                                                                                                                                                                                                                  |
| GitHub `debug-ak13`: other access               | same session: Applications, SSH keys, security log            | OAuth apps: GitHub CLI (last week), Git Credential Manager, Sourcetree, Neon Console, Supabase. One SSH key, "DESKTOP-BSE7A7J - Personal" (read/write, last used within 2 months; not this machine; the owner confirmed it is theirs on 11 Dec). GitHub Apps lovable.dev, Supabase and Vercel had access to every repository, `debug-ak13/tend` included; limited on 11 Dec (below). Token and OAuth events in the log all come from Athens addresses |
| Anthropic, "Alexandros Kaisis's Individual Org" | the owner's signed-in Chrome, platform.claude.com → API keys  | **0 API keys**, evaluation (free) plan, no billing set up. Nothing to revoke                                                                                                                                                                                                                                                                                                                                                                          |

No unknown or live leaked credential was found: nothing that the lost `.env` could have held
still works. Nothing was revoked.

**GitHub Apps, limited on 11 Dec 2026 with the owner's approval.** All three had "All
repositories", so they reached `debug-ak13/tend` and were added to every new repository. Tend uses
none of them. Each was set to "Only select repositories", keeping the repositories where it was
seen working (bot commits, check runs or deployments on the account's 23 repositories):

| App         | Permissions (unchanged)                                                                                                       | Before           | After                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------- | -------------------------------------------------------------------- |
| lovable.dev | read metadata; read/write administration, code, workflows                                                                     | all repositories | purple-potion-website, purple-liquid-lounge, cocktail-catering-craft |
| Supabase    | read code, metadata; read/write actions, checks, pull requests, workflows                                                     | all repositories | bizmentor-ai                                                         |
| Vercel      | read metadata; read/write administration, checks, code, commit statuses, deployments, issues, pull requests, repository hooks | all repositories | cocktail-catering-craft                                              |

Read back from GitHub after saving: each installation lists only those repositories, and
`debug-ak13/tend` → Settings → GitHub Apps shows none installed. Vercel's pending request for more
permissions was left unanswered. If one of these services later needs another repository, it has
to be added on the app's page.

The SSH key "DESKTOP-BSE7A7J - Personal" is from another computer; the owner confirmed on 11 Dec
2026 that it is theirs. Left for the owner, optional: the two expired tokens can be deleted for
tidiness; they cannot be used.

## 3. Gates on `608fe30`, run once

| Gate                | Command                      | Result                                                                        |
| ------------------- | ---------------------------- | ----------------------------------------------------------------------------- |
| Lint and formatting | `npm run lint`               | exit 0 (37 s)                                                                 |
| Typecheck           | `npm run typecheck`          | exit 0 (31 s)                                                                 |
| Tests               | `npm test`                   | core 157/157, web 35/35                                                       |
| Production build    | `npm run build -w @tend/web` | exit 0 (19 s)                                                                 |
| Dependency audit    | `npm audit`; `--omit=dev`    | 0 vulnerabilities; 0 vulnerabilities                                          |
| CI on GitHub        | `gh run list -b main`        | `608fe30` CI success; `d579c7d` CI success                                    |
| Docker workflow     | `gh run list`                | last run on `main` at `43edc0a`: success. Later merges changed no image input |

After the §8a fix, on `608fe30` plus the fix (the code later committed as `5f9cf20`): `npm run lint` and `npm run typecheck`
exit 0; `npm test` core 162/162, web 38/38; `npm run build -w @tend/web` exit 0; both Docker
images rebuilt from the working tree for the test stack, web `healthy`. Re-run at 16:20, no
code change since: `npm audit` 0 vulnerabilities; `gitleaks git --redact .` no leaks;
`/health` 200. CI on GitHub for `5f9cf20`: success (11 steps).

## 4. GitHub security settings

| Setting                          | State                                    |
| -------------------------------- | ---------------------------------------- |
| Private vulnerability reporting  | enabled                                  |
| Dependabot alerts                | enabled today (owner's approval); 0 open |
| Dependabot security updates      | disabled (not approved; left as is)      |
| Secret scanning, push protection | enabled, enabled; 0 open alerts          |
| Branch protection, rulesets      | none (by design, DECISIONS E4)           |
| Security policy                  | `SECURITY.md` and `docs/SECURITY.md`     |

## 5. Deployment readiness (read from the docs and config; nothing deployed)

| Area                        | Finding                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Production configuration    | `deploy/docker-compose.prod.yml` with Caddy for HTTPS; requires `TEND_DOMAIN`; sets `TEND_TRUST_PROXY`                                                                          |
| Required variables          | listed in `docs/CONFIGURATION.md`                                                                                                                                               |
| Database                    | SQLite in the data volume; migrations run on start, locked against a race                                                                                                       |
| Authentication and sessions | one shared maintainer password; signed `HttpOnly` cookies, server-side sessions, rate-limited sign-in (`docs/SECURITY.md`, T6–T7)                                               |
| Backup and restore          | `npm run backup` / `restore`, documented in `docs/OPERATIONS.md`, run through in Docker on 2026-12-10 (TEST_EVIDENCE, P2)                                                       |
| Health and logging          | `GET /health` (200/503); both containers log to standard output. No metrics or alerting: left to the server (`DEPLOYMENT.md`, "Not covered")                                    |
| Deployment instructions     | `docs/DEPLOYMENT.md`, `docs/TROUBLESHOOTING.md`                                                                                                                                 |
| Rollback                    | **Gap:** no rollback steps are written. "Upgrade" says to back up first. Restoring that backup and checking out the previous tag would work, but the steps are not written down |

## 6. AI and Ollama (existing evidence, not re-run)

| Item                                | Evidence                                                                                                | Scope                                  |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| `ollama` Compose profile end to end | [FINAL-ACCEPTANCE](../completion/FINALIZATION/FINAL-ACCEPTANCE.md#remaining-local-work-after-the-merge) | Docker Desktop on Windows, CPU only    |
| Invalid small-model output          | `qwen2.5:0.5b`: rejected by the schema, shown as an error, retried, then "Retry triage"                 | same                                   |
| 7B triage                           | `qwen2.5:7b-instruct`: Greek report triaged in 319 s, `bug`, `el`, three proposed actions               | same; one observation, not a benchmark |
| 7B evaluation, 13 cases             | `docs/EVALUATION.md`, run 4: category and language 13/13, duplicates 1/4, too many follow-up questions  | CPU                                    |
| Approval and local GitHub mode      | approved issue created as local issue #5                                                                | local mode only                        |

None of this says how fast it runs or how good its answers are on a production server.

## 7. Readiness classification

| Area                             | Status         | Evidence                                                          | Remaining action                                  |
| -------------------------------- | -------------- | ----------------------------------------------------------------- | ------------------------------------------------- |
| Implementation (40 requirements) | PASS           | MASTER-ROADMAP; tests in §3                                       | none                                              |
| Automated tests, lint, types     | PASS           | §3                                                                | none                                              |
| Production build                 | PASS           | §3                                                                | none                                              |
| CI on `main`                     | PASS           | §3                                                                | none                                              |
| Docker image build and start     | PASS           | Docker workflow at `43edc0a`; P2 run                              | none                                              |
| Dependency vulnerabilities       | PASS           | `npm audit` 0; Dependabot 0 open                                  | none                                              |
| Secrets in Git                   | PASS           | gitleaks, full history                                            | none                                              |
| Lost `.env` credentials          | PASS           | §2: no live token or key on either GitHub account or at Anthropic | none; the three GitHub Apps no longer reach Tend  |
| GitHub security settings         | PASS           | §4                                                                | optional: Dependabot security updates             |
| Release tag matches `main`       | FAIL (minor)   | §1: tag is 3 merges behind                                        | owner decides on a new tag                        |
| Real GitHub API                  | PASS (partial) | PHASE-05: 10/10 writes, broad `gh` token                          | a fine-grained one-repository token test          |
| Anthropic provider               | BLOCKED        | excluded by instruction; no key                                   | owner supplies a key, runs `npm run validate:llm` |
| GPU evaluation                   | BLOCKED        | only an AMD Radeon; no `nvidia-smi`                               | run `scripts/eval-gpu.sh` on an NVIDIA machine    |
| Linux host                       | BLOCKED        | WSL has only `docker-desktop`; CI on `ubuntu-latest` passed       | `ollama` profile on a real Linux server           |
| Automated accessibility          | PASS           | §8b: Lighthouse 100 on 3 pages; UI Automation languages right     | none                                              |
| Human screen-reader test         | NOT TESTED     | §8b: what Narrator receives is right; nobody has listened         | a person listens (§8)                             |
| Rollback procedure               | FAIL (docs)    | §5                                                                | write the steps (documentation only)              |
| Monitoring and alerting          | N/A            | left to the host by design                                        | the operator adds an uptime monitor on `/health`  |
| Production deployment            | NOT TESTED     | not deployed, by instruction                                      | a controlled pilot                                |

**Answers:**

1. **Is the implementation complete?** Yes: 40 of 40 requirements, and the tests pass.
2. **Do the automated tests pass?** Yes: 157 and 35 locally, and CI is green on `608fe30`.
3. **Is the repository in a clean, stable release state?** `main` is clean and green. The one
   flaw is that the RC tag predates the three merges.
4. **Are there known security issues?** No open security defects. (One accessibility defect,
   §8a, is fixed in `5f9cf20`.) There are documented limits: one
   shared password; the global sign-in limit can lock the maintainer out for 15 minutes; rate
   limits live in memory; a malicious proposed diff depends on the maintainer reading it.
5. **Could the lost `.env` have affected credentials?** Its contents are still unknown, but no
   live credential it could have held was found: the Anthropic organization has no API keys and
   neither `akaisis-adv` nor `debug-ak13` has a personal access token that still works (§2).
6. **Has a human screen-reader test passed?** No. What Narrator receives was checked by
   machine (§8b); nobody has listened.
7. **Is it ready for a controlled pilot?** Yes, with conditions: local mode first, or a
   fine-grained token for one repository; one maintainer; a backup before each upgrade; and
   the Narrator check done first if reporters will use screen readers.
8. **Is it ready for unrestricted production use?** No. AI drafting quality is weak with the
   tested local models. There is no real-server, GPU or Anthropic run. There is no rollback
   procedure and no second maintainer account.
9. **What remains before it can be called fully verified?** A
   person listening with Narrator, a fine-grained token run, a Linux-server run, and optionally the GPU and
   Anthropic runs. Writing the rollback steps and a new tag are owner decisions about
   documentation and release, not development work.

## 8. Narrator test (pending a person)

**The test stack is running** (started 2026-12-11 15:40 +02:00), so only the listening part is
left. It leaves `C:\self\tend` and `.env` untouched:

- Compose project `tend-narrator`, from this checkout at `608fe30`; web `healthy` on
  <http://localhost:3000>. It uses the `qwen2.5:7b-instruct` model already in the running
  `tend-ollama-1`.
- The maintainer password is a throwaway, in `C:\self\tend-public\.env.narrator` (ignored by
  Git). It is added through a Compose override outside the repository; `.env` is not changed.
  The override wins over `.env`; this was checked by comparing hashes only.
- `npm run seed` inserted the 4 example reports. The worker triaged all 4 by 15:55 ("triaged 4
  report(s)"), on CPU.
- What the model produced: the Greek report went to "Waiting for reporter" with **one** action,
  a follow-up question in Greek. The English search report has an issue, a draft pull request
  with a code change, and a reply. So the code change (step 6) is tested on the English search
  report, and the Greek editors (step 5) on the Greek follow-up.

Then follow the checklist in [TEST_EVIDENCE.md](TEST_EVIDENCE.md#narrator-check-pending).
Remove the stack afterwards:

```powershell
docker compose -p tend-narrator down -v
```

### 8a. Automated check on the running stack (not a screen-reader test)

These were read from the rendered pages of the running stack, signed in, with a script.

| Check                                                                                     | Result                                                                                                                                                                                                                                                                  |
| ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard table: caption and column headers                                               | PASS: "Reports, newest first"; Received, Report, Tend's triage, Status, Waiting                                                                                                                                                                                         |
| One `main` landmark                                                                       | PASS                                                                                                                                                                                                                                                                    |
| Greek report: headings                                                                    | PASS: H1 report; H2 "What the reporter wrote", "Tend's triage", "Proposed actions"; H3 per action                                                                                                                                                                       |
| Greek report text (`blockquote`)                                                          | PASS: `lang="el"`                                                                                                                                                                                                                                                       |
| Greek follow-up editors: labels and language                                              | PASS: "Message" and "Questions (one per line, for the record)", both `lang="el"`                                                                                                                                                                                        |
| Code change on the search report                                                          | PASS: `role="presentation"`                                                                                                                                                                                                                                             |
| **Greek text the model wrote where English was expected** (Language of Parts, WCAG 3.1.2) | **FAIL** before the fix: the summary (in the H1, the triage `dd` and the dashboard link), the three follow-up questions in the triage list (`li`), and the reporter's name "Μαρία" are Greek but inherit `lang="en"`. A screen reader reads them with the English voice |

The last row was a real, small defect. The triage summary is meant to be English; this model
wrote it in Greek, and the follow-up questions are in the reporter's language by design. The
page marked only the report text and the editors with the reporter's language.

**Fixed afterwards, at the owner's request (2026-12-11, 16:00–16:12); committed as `5f9cf20`
with the owner's approval.** A new
`textLanguage` in `packages/core/src/pipeline/language.ts` picks the `lang` for a piece of
model-written text from the script most of its letters use. The summary, the name, the
questions and the dashboard link use it. Regression tests: the Greek case in
`apps/web/test/report-page.test.ts` failed before the fix and passes after it; a visitor test
with a Greek name fails when the maintainer-only guard is removed (checked by removing it).
A QA review found two defects in the first version (languages missing from the script table
matched any text; untriaged reports were not marked); both were fixed, with tests, and a second
review found no defect. A final read of the complete diff (16:15) found no defect either; one
nit was left as is (a test comment says "before" about the first, uncommitted version). Gates
after the fix: `npm run lint` and `npm run typecheck` exit 0,
`npm test` core 162/162 and web 38/38, `npm run build -w @tend/web` exit 0. On the rebuilt
test stack, signed in: no Greek text on the Greek report is left without `lang="el"` (10
elements carry it, including the H1 summary), the Greek dashboard link has `lang="el"`, and the
English search report has no `lang="el"` (its single quoted Greek word stays in English text).

### 8b. What Narrator receives, checked by machine (16:20–16:35)

Narrator chooses its voice from the UI Automation **Culture** of each piece of text, and reads
the names and roles in the same tree. These were read directly, on the test stack, after the
fix:

| Check                                   | How                                                                                                                     | Result                                                                                                                                                                                                                                                                                    |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Greek voice installed                   | registry `Speech_OneCore\Voices\Tokens` (read only)                                                                     | **Microsoft Stefanos, el-GR** (0x408), besides David, Mark and Zira (en-US)                                                                                                                                                                                                               |
| Language per element, Greek report      | Windows UI Automation (`System.Windows.Automation`) on an isolated Edge window, its own profile, signed in to the stack | `culture=el` on the H1 summary text, the report text, the name, the summary, the three questions and the follow-up message; `culture=en` on every English label, heading, button and link                                                                                                 |
| Headings, table, landmarks, form fields | Chromium accessibility tree over CDP (the tree Edge passes to UI Automation), three pages                               | dashboard: `main`, H1, table "Reports, newest first" with 5 column headers; Greek link `lang=el`, English links `en`. Greek report: H1–H3 in order; text boxes "Message" and "Questions…" `lang=el`. Search report: H1–H4; no table role on the code change (`role="presentation"` works) |
| Automated audit after the fix           | Lighthouse (desktop), in a separate browser context                                                                     | Accessibility, Best Practices and SEO **100** on the dashboard, the Greek report and the search report; 0 failed audits                                                                                                                                                                   |

**The ten checklist steps, by machine (17:05).** On the Greek report, signed in, with every
"Edit before approving" panel open, each focusable control was focused by script:

| Step | What a machine can check             | Result                                                                                                                                                                                                                                                                       |
| ---- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | page title, `main` landmark          | PASS: "Report · Tend"; one `main`                                                                                                                                                                                                                                            |
| 2    | table headers                        | PASS: caption and 5 `th scope="col"` (dashboard)                                                                                                                                                                                                                             |
| 3    | heading order                        | PASS: H1, H2 ×3, H3 per action                                                                                                                                                                                                                                               |
| 4    | Greek report text                    | PASS: UI Automation `culture=el`; the Greek voice works on it                                                                                                                                                                                                                |
| 5    | text box labels and language         | PASS: "Message", "Questions (one per line, for the record)", both `lang=el`                                                                                                                                                                                                  |
| 6    | code change not a data table         | PASS: `role="presentation"`                                                                                                                                                                                                                                                  |
| 7    | "Saved." announced                   | PARTLY: the message goes into a `role="status"` element that is on the page before saving, the pattern screen readers announce. Not exercised: saving would change the test data                                                                                             |
| 8    | new status announced after approving | PARTLY, and the one real question for the listener: the Approve and Reject buttons are replaced by a new `role="status"` paragraph. A region added with its text already in it is not always read out, and the focused button disappears. Not exercised, for the same reason |
| 9    | every control has a name and role    | PASS: 16 of 16 focusable controls named (links, buttons, the disclosure, both text boxes); Lighthouse's name and label audits pass                                                                                                                                           |
| 10   | visible focus outline                | PASS: `3px solid` on all 16                                                                                                                                                                                                                                                  |

**Why the `lang` matters, measured (16:50).** The same Greek strings were synthesized with the
installed OneCore voices through the Windows speech API, to memory only (nothing was played):

| Text                                     | Microsoft Stefanos (el-GR) | Microsoft David (en-US) |
| ---------------------------------------- | -------------------------- | ----------------------- |
| Greek summary (126 characters)           | 8.4 s                      | 28.2 s                  |
| Greek follow-up question (59 characters) | 4.1 s                      | 13.8 s                  |
| English heading (37 characters)          | 3.4 s                      | 2.9 s                   |

The English voice takes about 3.4 times as long over Greek text, which is what spelling it out
letter by letter sounds like; the Greek voice reads it at normal speed. (Seconds assume the
voices' 16 kHz, 16-bit output; the ratio does not depend on it.) This shows the Greek voice is
installed and works on Tend's text. It does not show that Narrator switches to it on
`lang="el"`: that needs Narrator running and someone listening.

**Limits.** No sound was played or recorded: this checks what Narrator is given, not how the
Greek voice sounds or whether a listener can follow the page. Pronunciation, reading order as
heard, and announcements of changes (saving, approving) still need a person. UI Automation was
read in full on the Greek report page; afterwards Edge stopped exposing the page document to an
outside UI Automation client, so the other pages were read from Chromium's own accessibility
tree instead.

## 9. Recommendation

No security or functional defect remains. The one accessibility defect found (§8a) is fixed in
`5f9cf20`. Stop development. Move to a controlled pilot once a person has listened with
Narrator (§8). Two documentation and release items are the
owner's choice: the rollback steps, and a new tag that includes PRs #1–#3.
