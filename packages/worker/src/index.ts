// SPDX-License-Identifier: MPL-2.0
//
// The Tend worker: a small loop that triages new reports and runs actions a maintainer
// has approved. Run exactly one worker per database.

import { createRuntimeFromEnv, runWorkerOnce, startWorker } from '@tend/core';

const log = (line: string) => console.log(`${new Date().toISOString()} [tend-worker] ${line}`);

const runtime = createRuntimeFromEnv(log);
log(`started. GitHub mode: ${runtime.config.githubMode}, repo: ${runtime.config.targetRepo}`);

if (process.argv.includes('--once')) {
  const summary = await runWorkerOnce(runtime, log);
  log(`one pass done: ${JSON.stringify(summary)}`);
  process.exit(0);
}

const stop = startWorker(runtime, log);
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    if (stopping) return;
    stopping = true;
    log(`${signal} received: finishing the current step before stopping`);
    void stop().then((result) => {
      log(
        result === 'finished'
          ? 'stopped cleanly'
          : 'stopped while a step was still running; it will be retried or marked failed on the next start',
      );
      runtime.db.close();
      process.exit(0);
    });
  });
}
