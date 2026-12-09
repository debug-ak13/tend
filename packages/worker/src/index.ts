// SPDX-License-Identifier: MPL-2.0
//
// The Tend worker: a small loop that triages new reports and runs actions a maintainer
// has approved. Run exactly one worker per database.

import { createRuntimeFromEnv, runWorkerOnce, startWorker } from '@tend/core';

const runtime = createRuntimeFromEnv();
console.log(
  `[tend-worker] started. GitHub mode: ${runtime.config.githubMode}, repo: ${runtime.config.targetRepo}`,
);

if (process.argv.includes('--once')) {
  const summary = await runWorkerOnce(runtime, (line) => console.log(`[tend-worker] ${line}`));
  console.log('[tend-worker] one pass done:', summary);
  process.exit(0);
}

const stop = startWorker(runtime, (line) => console.log(`[tend-worker] ${line}`));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stop();
    process.exit(0);
  });
}
