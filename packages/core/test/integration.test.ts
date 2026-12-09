// SPDX-License-Identifier: MPL-2.0
//
// The whole demo story in local mode, against the real demo-app folder, with a scripted
// language model: report -> triage -> proposed actions -> approval -> issue + draft PR.

import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runApprovedActions } from '../src/executor';
import { createFixDrafter } from '../src/fix/draft';
import { GuardedGitHubClient } from '../src/github/guards';
import { listLocalGitHubItems, LocalGitHubClient } from '../src/github/local';
import { processPendingReports } from '../src/pipeline/triage';
import { approveAction, createReport, getReport, listActions } from '../src/store';
import { memoryDb, ScriptedLLM, triageAnswer } from './helpers';

const demoDir = path.resolve(__dirname, '../../../demo-app');

describe('demo story in local mode', () => {
  it('goes from a Greek report to an issue and a draft PR, only after approval', async () => {
    const db = memoryDb();
    const github = new GuardedGitHubClient(
      new LocalGitHubClient(db, demoDir, 'local/tend-demo-app'),
      'local/tend-demo-app',
    );
    const llm = new ScriptedLLM({
      triage: triageAnswer({ language: 'el' }),
      issue: {
        title: 'Events are sorted by day instead of by date',
        stepsToReproduce: ['Open the events page'],
        expected: 'The event on 20 January comes before the one on 3 February.',
        actual: 'The event on 3 February is shown first.',
      },
      reply: { text: 'Σας ευχαριστούμε! Το πρόβλημα καταγράφηκε.' },
      pick_files: { paths: ['src/events.js', 'test/events.test.js'] },
      fix: {
        canFix: true,
        explanation: 'Dates in DD/MM/YYYY were compared as text. Compare them as dates.',
        edits: [
          {
            path: 'src/events.js',
            find: 'a.date.localeCompare(b.date)',
            replace: 'parseDate(a.date) - parseDate(b.date)',
          },
        ],
      },
    });
    const report = createReport(db, {
      text: 'Οι εκδηλώσεις εμφανίζονται με λάθος σειρά.',
      reporterContact: 'maria@example.org',
    });

    await processPendingReports(db, {
      llm,
      github,
      fixDrafter: createFixDrafter({ llm, github }),
    });
    const actions = listActions(db, { reportId: report.id });
    expect(actions.map((a) => a.kind)).toEqual([
      'create_issue',
      'open_draft_pr',
      'reply_to_reporter',
    ]);
    // The four seeded issues exist; nothing new was created before approval.
    expect(listLocalGitHubItems(db)).toHaveLength(4);
    expect(await runApprovedActions(db, { github })).toBe(0);

    for (const action of actions) approveAction(db, action.id, 'maintainer');
    expect(await runApprovedActions(db, { github })).toBe(3);

    const items = listLocalGitHubItems(db);
    const pr = items.find((i) => i.type === 'pull')!;
    expect(pr).toMatchObject({ draft: true, base: 'main' });
    expect(pr.body).toContain('Refs #5');
    expect(await github.readFile('src/events.js', pr.head!)).toContain(
      'parseDate(a.date) - parseDate(b.date)',
    );
    // The demo folder itself (the default branch) was not changed.
    expect(await github.readFile('src/events.js', 'main')).toContain('a.date.localeCompare');
    expect(getReport(db, report.id)!.status).toBe('done');
  });
});
