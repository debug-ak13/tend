# Final acceptance

Date: 2026-12-11. Tree: `dd648db` plus the finalization commit (these documents, the updated
report, roadmap, BLOCKERS and STATUS, and the `scripts/eval-gpu.sh` fix).

## Gates on the finalization tree (13:18–13:19 +02:00, local)

| Command                                      | Result                                       |
| -------------------------------------------- | -------------------------------------------- |
| `npm run lint`                               | exit 0                                       |
| `npm run typecheck`                          | exit 0                                       |
| `npm test`                                   | core 157/157 (17 files), web 34/34 (5 files) |
| `npm run build -w @tend/web`                 | exit 0                                       |
| `npm audit`                                  | 0 vulnerabilities                            |
| `gitleaks git`                               | no leaks                                     |
| `gitleaks dir` on every changed and new file | no leaks                                     |
| `shellcheck scripts/eval-gpu.sh`             | exit 0                                       |

CI and Docker on GitHub for this tree: required before the merge, recorded in
[FINAL-HANDOVER.md](FINAL-HANDOVER.md).

## Checklist

| Item                                | State                                                                 | Evidence                                                           |
| ----------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------ |
| All 40 requirements satisfied       | Yes                                                                   | [MASTER-ROADMAP.md](../MASTER-ROADMAP.md); tests above             |
| All automated tests pass            | Yes, locally                                                          | Gates above; CI on `dd648db` ([PHASE-02](PHASE-02-CI.md))          |
| CI and Docker workflows pass        | Yes on `dd648db`; the final head is checked before merging            | [PHASE-02](PHASE-02-CI.md), [FINAL-HANDOVER](FINAL-HANDOVER.md)    |
| Security findings addressed         | Yes; accepted limits documented                                       | Final report §7; [SECURITY.md](../../SECURITY.md) "Limits"         |
| Private vulnerability reporting     | Enabled                                                               | [PHASE-04](PHASE-04-GITHUB-SECURITY.md)                            |
| Lost `.env` assessed                | Yes; contents unknown, no exposure route found, rotation advice given | [PHASE-03](PHASE-03-SECURITY-INCIDENT.md)                          |
| API validation recorded             | GitHub passed; Anthropic blocked (no key)                             | [PHASE-05](PHASE-05-API-VALIDATION.md)                             |
| GPU limitation documented           | Yes; no NVIDIA GPU                                                    | [PHASE-06](PHASE-06-GPU.md)                                        |
| Accessibility limitation documented | Yes; no screen reader heard                                           | [PHASE-07](PHASE-07-ACCESSIBILITY.md)                              |
| Docs match the repository           | Claims in these files checked against code and commands while writing | —                                                                  |
| No secrets in the changes           | Yes                                                                   | gitleaks, above                                                    |
| Branch consistent and recoverable   | Yes                                                                   | `checkpoint/pre-finalization` at `093480b`; every commit on GitHub |

## Completion

| Measure                | Result                                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Implementation         | 40 of 40 (100 %)                                                                                                               |
| Automated verification | 40 of 40 (100 %)                                                                                                               |
| External validation    | 2 of 5 (40 %): X1 GitHub and X4 Linux passed; X2 Anthropic (no key), X3 GPU (no NVIDIA GPU), X5 screen reader (no person) open |
| Production deployment  | 0 %: not deployed, by instruction                                                                                              |

**Accepted** for merging, subject to CI and Docker passing on the final head. The open external
checks limit what can be claimed (Anthropic in real use, GPU speed and quality, screen-reader
use); they do not block the merge.

## Remaining local work (after the merge)

Date: 2026-12-11, about 13:30–14:05 +02:00. Branch `completion/remaining-local`, cut from `main` at
`43edc0a`; committed as `20c7a7e` and opened as PR #2 on the owner's instruction. Scope: everything still open that needs no Anthropic
key, no money, no new hardware and no person. No Anthropic endpoint was called.

### What was done

- **Accessibility, second automated pass:** every page and report state, signed out and signed
  in. Two defects found and fixed, each with a regression test
  ([PHASE-07](PHASE-07-ACCESSIBILITY.md)).
- **GPU:** hardware re-checked; still no NVIDIA GPU; `scripts/eval-gpu.sh` again fails cleanly
  with exit 2 ([PHASE-06](PHASE-06-GPU.md)).
- **`ollama` compose profile, end to end** (BLOCKERS B4), on Docker Desktop with Linux containers
  in WSL 2: `docker compose --profile ollama up -d --build` under a separate project name, with
  an override that ignored `.env` and set local GitHub mode and a throwaway password; nothing
  else running was touched.
  - All three services started; `web` reported healthy.
  - With `qwen2.5:0.5b` the model's answer failed schema validation
    (`missingInfoQuestions.0: … expected string, received object`). Nothing was saved from it;
    the report page showed the error, retried on its own ("attempt 2"), then marked
    triage failed and offered "Retry triage".
  - With `qwen2.5:7b-instruct` (pulled into the `ollama` container), "Retry triage" on the same
    Greek report: triaged in 319 s on this CPU, `bug`, language `el`, no duplicate, three
    proposed actions (issue, draft pull request touching `src/events.js`, reply). The summary
    came back in Greek rather than English.
  - Approving the issue: the worker ran it and local GitHub recorded issue #5 "Event list
    displays events in wrong order".
  - In the same container build, the fixed code change showed `role="presentation"` and the
    Greek reply editor `lang="el"`.
  - Afterwards `docker compose down -v --rmi local` removed that project's containers, volumes
    (including the 5 GB of models) and images.

### Gates on the changed tree

| Command                                       | Result                                       |
| --------------------------------------------- | -------------------------------------------- |
| `npm run lint`                                | exit 0                                       |
| `npm run typecheck`                           | exit 0                                       |
| `npm test`                                    | core 157/157 (17 files), web 35/35 (5 files) |
| `npm run build -w @tend/web`                  | exit 0                                       |
| `prettier --check` on the changed files       | clean                                        |
| `gitleaks dir` on every changed file          | no leaks                                     |
| Code review of the `apps/web` diff (an agent) | no issues                                    |

Not re-run, because nothing they cover changed: `npm audit` (no dependency change),
`shellcheck` (no script change).

On GitHub, PR #2 at `20c7a7e`: the CI workflow passed (run 48778555394). The Docker workflow did
not run, because its path filter covers only image inputs (`Dockerfile`, compose files,
`package.json`, lockfile, `.npmrc`, `deploy/**`) and this change touches none of them. The
changed components were checked in a Docker build locally (above).

### What is still open

| Class                                     | Item                                                                                                    | Why it is not done here                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Completed and verified                    | Accessibility pass and two fixes; GPU re-check; `ollama` profile end to end on Docker Desktop           | Evidence above                                                         |
| Not applicable on this machine (hardware) | X3: `scripts/eval-gpu.sh` on an NVIDIA GPU                                                              | There is no NVIDIA GPU; none was bought, rented or emulated            |
| Needs a person                            | X5: a screen-reader pass ([PHASE-07](PHASE-07-ACCESSIBILITY.md))                                        | Speech cannot be heard or captured by the tools used; nobody listened  |
| Needs a person                            | Rotating any credential the lost `.env` held ([PHASE-03](PHASE-03-SECURITY-INCIDENT.md))                | Only the owner knows what it held                                      |
| Needs a person                            | Deleting the archived `debug-ak13/tend-write-validation`; a fine-grained one-repository token test (X1) | Repository deletion and token creation are the owner's account actions |
| Needs a person                            | The `ollama` profile on a Linux host, and a long-running server (B4)                                    | No Linux host is available here; Docker Desktop is not one             |
| Excluded by instruction                   | X2: `validate:llm` against Anthropic                                                                    | No key may be requested, searched for, generated or used               |

### Completion, excluding Anthropic

Implementation 40 of 40 and automated verification 40 of 40, as above. External checks that
were possible here are done (X1 GitHub, X4 Linux CI). Of the remaining external checks, X3 needs
hardware this machine lacks and X5 needs a person; X2 is excluded.

## Closure check after both merges

Date: 2026-12-11, 14:50 +02:00. Read-only checks, plus these notes.

- `main` is `d579c7d` (PR #2, squash). Its tree equals PR #2's head `d89a3bd`, which in turn
  contains PR #1 (`43edc0a`, tree equal to PR #1's head `a91b389`).
- CI on `d579c7d` (push): success. CI on `d89a3bd` (pull request): success (run 48785414332).
  Docker last ran on `main` at `43edc0a`: success. It did not run for PR #2 because of its path
  filter (above).
- GitHub settings: re-checked in [PHASE-04](PHASE-04-GITHUB-SECURITY.md#re-check-after-both-merges-2026-12-11-1450-0200).
- The lost `.env`: follow-up and a rotation checklist in
  [PHASE-03](PHASE-03-SECURITY-INCIDENT.md#follow-up-2026-12-11-1450-0200).
- **Linux:** WSL has only Docker Desktop's internal `docker-desktop` distribution, with no general
  Linux distribution and no native Linux machine. B4 therefore stays at "Docker CI on
  `ubuntu-latest` passed; `ollama` profile run on Docker Desktop".
- **Screen reader:** Windows Narrator is installed (`C:\Windows\System32\Narrator.exe`); NVDA is
  not. The procedure in [ACCESSIBILITY.md](../../ACCESSIBILITY.md) can be followed with Narrator
  (Ctrl+Win+Enter). Nobody has done it yet.
- **GPU:** the only adapter is an AMD Radeon; there is no `nvidia-smi`. X3 stays hardware-blocked.
- **Leftovers:** none from this work. The `tend` Compose project (container `tend-ollama-1`,
  images `tend-web` and `tend-worker`, volume `tend_ollama-models`, all from 2026-12-09) belongs to
  the private checkout and was left alone.
