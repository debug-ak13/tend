// SPDX-License-Identifier: MPL-2.0
//
// The work loop, kept in core so it can be tested. The worker package only starts it.

import { runApprovedActions } from './executor';
import { processPendingReports } from './pipeline/triage';
import type { PipelineDeps } from './pipeline/triage';
import { failInterruptedActions } from './store';
import type { Db } from './db/database';

export interface WorkerRuntime extends PipelineDeps {
  db: Db;
  config: { workerPollMs: number };
}

export interface PassSummary {
  triaged: number;
  executed: number;
}

export async function runWorkerOnce(
  runtime: WorkerRuntime,
  log: (line: string) => void = () => {},
): Promise<PassSummary> {
  // Approved actions first: a maintainer is waiting for them.
  const executed = await runApprovedActions(runtime.db, runtime, (id, message) =>
    log(`action ${id} failed: ${message}`),
  );
  const triaged = await processPendingReports(runtime.db, runtime, (id, message) =>
    log(`triage of report ${id} failed: ${message}`),
  );
  return { triaged, executed };
}

/** Start polling. Returns a function that stops the loop. */
export function startWorker(runtime: WorkerRuntime, log: (line: string) => void): () => void {
  const interrupted = failInterruptedActions(runtime.db);
  if (interrupted > 0) log(`marked ${interrupted} interrupted action(s) as failed`);

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = async () => {
    try {
      const summary = await runWorkerOnce(runtime, log);
      if (summary.triaged || summary.executed) {
        log(`triaged ${summary.triaged} report(s), ran ${summary.executed} action(s)`);
      }
    } catch (err) {
      log(`error: ${(err as Error).message}`);
    }
    if (!stopped) timer = setTimeout(tick, runtime.config.workerPollMs);
  };
  void tick();
  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
  };
}
