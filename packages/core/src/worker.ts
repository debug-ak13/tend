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
  shouldStop: () => boolean = () => false,
): Promise<PassSummary> {
  // Approved actions first: a maintainer is waiting for them.
  const executed = await runApprovedActions(
    runtime.db,
    runtime,
    (id, message) => log(`action ${id} failed: ${message}`),
    shouldStop,
  );
  // Triage can take minutes on a slow model. When stopping, leave it for the next start:
  // an unfinished triage is simply done again, so nothing is lost.
  if (shouldStop()) return { triaged: 0, executed };
  const triaged = await processPendingReports(
    runtime.db,
    runtime,
    (id, message) => log(`triage of report ${id} failed: ${message}`),
    shouldStop,
  );
  return { triaged, executed };
}

/** How long `stop()` waits for the pass in progress before giving up on it. */
export const STOP_WAIT_MS = 25_000;

/**
 * Start polling. Returns `stop`, which ends the loop and resolves once the pass in progress
 * has finished, or after `waitMs`, whichever comes first. An action is never started after
 * `stop` is called, so one that is running is usually allowed to finish; if it does not
 * finish in time, it is marked as failed on the next start, as before.
 */
export function startWorker(
  runtime: WorkerRuntime,
  log: (line: string) => void,
): (waitMs?: number) => Promise<'finished' | 'timed_out'> {
  const interrupted = failInterruptedActions(runtime.db);
  if (interrupted > 0) log(`marked ${interrupted} interrupted action(s) as failed`);

  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: Promise<void> = Promise.resolve();

  const tick = async () => {
    try {
      const summary = await runWorkerOnce(runtime, log, () => stopped);
      if (summary.triaged || summary.executed) {
        log(`triaged ${summary.triaged} report(s), ran ${summary.executed} action(s)`);
      }
    } catch (err) {
      log(`error: ${(err as Error).message}`);
    }
  };
  const loop = () => {
    current = tick().then(() => {
      if (!stopped) timer = setTimeout(loop, runtime.config.workerPollMs);
    });
  };
  loop();

  return async (waitMs = STOP_WAIT_MS) => {
    stopped = true;
    if (timer) clearTimeout(timer);
    let deadline: ReturnType<typeof setTimeout> | undefined;
    const result = await Promise.race([
      current.then(() => 'finished' as const),
      new Promise<'timed_out'>((resolve) => {
        deadline = setTimeout(() => resolve('timed_out'), waitMs);
      }),
    ]);
    clearTimeout(deadline);
    return result;
  };
}
