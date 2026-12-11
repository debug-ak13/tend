// SPDX-License-Identifier: MPL-2.0
//
// Check the configured language model end to end: one plain answer, one JSON answer checked
// against a schema, and one full triage of a short Greek report through Tend's real
// pipeline. This is the procedure for external validation X2 (Anthropic) and also works for
// any OpenAI-compatible server, such as a local Ollama.
//
//   npm run validate:llm
//
// Uses the TEND_LLM_* variables, as Tend itself does. GitHub is not called: the triage runs
// against the local demo-app folder. With Anthropic this sends about 6 small requests, a few
// cents at most; it is your key and your decision.

import path from 'node:path';
import { z } from 'zod';
import {
  completeJson,
  createProviderFromEnv,
  GuardedGitHubClient,
  loadEnvFile,
  LocalGitHubClient,
  openDatabase,
  triageReport,
  type LLMProvider,
} from '@tend/core';

loadEnvFile();
const root = path.resolve(import.meta.dirname, '..');
const provider = process.env.TEND_LLM_PROVIDER || 'openai-compatible';
const model = process.env.TEND_LLM_MODEL;

let llm: LLMProvider;
try {
  llm = createProviderFromEnv(process.env, (line) => console.log(`note: ${line}`));
} catch (err) {
  console.error(`Settings problem: ${(err as Error).message} Nothing was checked.`);
  process.exit(2);
}

let failed = 0;
async function step(name: string, run: () => Promise<string>) {
  const started = Date.now();
  try {
    const detail = await run();
    console.log(`PASS  ${name} (${Date.now() - started} ms): ${detail}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} (${Date.now() - started} ms): ${(err as Error).message}`);
  }
}

console.log(`Checking ${provider} model "${model}"\n`);

await step('plain answer', async () => {
  const text = await llm.complete({
    system: 'Answer with one word.',
    messages: [{ role: 'user', content: 'What colour is a clear daytime sky?' }],
    maxTokens: 20,
  });
  return JSON.stringify(text.trim().slice(0, 60));
});

await step('JSON answer that matches a schema', async () => {
  const answer = await completeJson(llm, {
    system: 'You sort fruit and vegetables.',
    user: 'Is a carrot a fruit or a vegetable?',
    schema: z.object({ item: z.string(), kind: z.enum(['fruit', 'vegetable']) }),
    maxTokens: 60,
  });
  if (answer.kind !== 'vegetable') throw new Error(`unexpected answer ${JSON.stringify(answer)}`);
  return JSON.stringify(answer);
});

await step('full triage of a Greek bug report (Tend pipeline, local demo-app)', async () => {
  const db = openDatabase(':memory:');
  const local = new LocalGitHubClient(db, path.join(root, 'demo-app'));
  const result = await triageReport(
    {
      id: 'validation',
      createdAt: new Date().toISOString(),
      status: 'new',
      text:
        'Στη σελίδα με τις εκδηλώσεις, η εκδήλωση της 3ης Μαρτίου εμφανίζεται μετά από ' +
        'αυτήν της 20ής Απριλίου. Περίμενα να είναι με τη σειρά των ημερομηνιών. ' +
        'Χρησιμοποιώ Firefox στο κινητό.',
    },
    { llm, github: new GuardedGitHubClient(local, local.repo) },
  );
  db.close();
  return (
    `category=${result.triage.category}, language=${result.language}, ` +
    `actions=[${result.actions.map((a) => a.kind).join(', ')}]` +
    (result.notes.length ? `, notes=${result.notes.length}` : '')
  );
});

console.log(
  `\n${failed === 0 ? 'ALL PASSED' : `${failed} FAILED`} for ${provider} "${model}" at ` +
    new Date().toISOString(),
);
process.exitCode = failed === 0 ? 0 : 1;
