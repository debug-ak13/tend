# Performance

All numbers come from `npm run bench` (`scripts/bench.ts`) on the build machine, an AMD Ryzen 7
5700G with Node 26.15.0, on 2026-12-11. The benchmark fills a temporary SQLite database with
10,000 reports. Every report is triaged, with 3 proposed actions. It then times the queries
behind each page, the pipeline's own overhead and the executor, and deletes the database.
Compare runs on the same machine only.

The language model is not part of these numbers. It dominates the real cost of a report by
several orders of magnitude: see [EVALUATION.md](../EVALUATION.md).

## Dashboard, before and after

The "before" rows run the queries the pages used before this work, on the same database.

| Path (10,000 reports)              | Before (median / p95) | After, no new indexes | After, with migration 4 (final) |
| ---------------------------------- | --------------------- | --------------------- | ------------------------------- |
| Report list (dashboard)            | 123 / 148 ms          | 28 / 43 ms            | **2.9 / 5.0 ms**                |
| Report list filtered by status     | n/a                   | 39 / 59 ms            | **0.38 / 0.84 ms**              |
| A page deep in the list            | n/a (no paging)       | 24 / 38 ms            | **0.38 / 0.88 ms**              |
| Audit log page (newest 500 events) | 113 / 157 ms          | 2.9 / 8.4 ms          | **4.2 / 14 ms**                 |
| One report's page                  | 0.5 / 1.0 ms          | same                  | 0.30 / 0.76 ms                  |

What changed:

- **The report list** used one query per row for the triage (N+1), and loaded every pending
  action just to count them. It now reads one page of 50 with a join, and counts in SQL.
- **The audit page** loaded every action in the database, just to link each event to its
  report. It now looks up only the actions it shows.
- **Migration 4** adds indexes on `reports (created_at, id)`, `reports (status, created_at, id)`
  and `proposed_actions (status, report_id)`.

## Memory

Preparing an SQLite statement allocates native memory that JavaScript's garbage collector does
not see. Before, every call prepared its SQL again, so a busy process held native memory until
a collection happened to run. Statements are now prepared once per connection and reused, in a
bounded cache (`packages/core/src/db/statements.ts`).

| Measure                                             | Before   | After  |
| --------------------------------------------------- | -------- | ------ |
| Resident memory after filling 2,000 reports         | 402 MB   | 123 MB |
| Resident memory at the end of the 10,000-report run | 1,654 MB | 380 MB |
| Saving one triaged report with 3 actions            | 5.1 ms   | 3.0 ms |

The 380 MB includes the old dashboard queries, which the benchmark still runs for comparison;
the heap was 185 MB right after them. How much of the rest is SQLite's page cache was not
measured. Idle containers measured with `docker stats` on the same day:
web 132 MiB, worker 38 MiB.

## Other paths

| Path                                                        | Time                    |
| ----------------------------------------------------------- | ----------------------- |
| Triage pipeline overhead, with a model that answers at once | 0.9 ms (median)         |
| Running one approved `create_issue` (local GitHub)          | 1.9 ms (average of 200) |

## Not measured

- Web response times under concurrent load. The dashboard's database time is now a few
  milliseconds, so rendering in Next.js probably dominates (not measured); no load test was run.
- The real GitHub API's latency (not reachable from this work).
- A GPU model ([EVALUATION.md](../EVALUATION.md) has the CPU numbers and the GPU script).
