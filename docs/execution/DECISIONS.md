# Decisions made during the release-candidate work

Process and scope decisions for this piece of work. Product and design decisions go into
[../DECISIONS.md](../DECISIONS.md) as before (D29 onwards), and are only linked from here.

These decisions were made by the assistant doing the work, under the maintainer's instruction
to work autonomously within the rules in [../../CLAUDE.md](../../CLAUDE.md). The maintainer can
reverse any of them.

## E1. Fix what the audit found; do not rebuild what works

The audit found a small number of real defects and gaps (see the table in
[ROADMAP.md](ROADMAP.md)). Only those are worked on. Features from the README roadmap are not
started: a release candidate should change as little as possible.

## E2. Work in a clean public clone, never in the private working copy

All changes are made in a fresh clone of `debug-ak13/tend`. The maintainer's private working
copy, which holds unpublished work and private notes, is not read for content and not changed.

## E3. No paid or external calls beyond what the product already makes

Tests keep mocking the model and GitHub. The only real model used is a local Ollama on the
build machine. The Anthropic provider and the real GitHub API stay unverified (see
[BLOCKERS.md](BLOCKERS.md)).

## E4. One CI job, on pushes to `main` and on pull requests

`main` receives direct pushes, so the push run is the only check of what lands there; pull
requests get the same job. One job (lint, typecheck, test, build) on the lowest supported Node
version keeps the run short. The Docker image is not built in CI: it is checked by hand before
each release instead, to keep CI fast.

## E5. A real-model run is reported as one observation

One end-to-end triage with a local 7B model shows the pipeline works with a real model. It is
not an evaluation and is not reported as one; `docs/EVALUATION.md` stays the only measured
result.
