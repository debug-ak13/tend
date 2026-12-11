// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { runApprovedActions } from '../src/executor';
import { applyEdits } from '../src/fix/edits';
import { GuardedGitHubClient } from '../src/github/guards';
import {
  approveAction,
  createReport,
  editAction,
  getAction,
  getReport,
  listAuditEvents,
  retryFailedAction,
  saveTriageResult,
} from '../src/store';
import { FakeGitHub, memoryDb } from './helpers';

const source = 'const order = (a, b) => a.date.localeCompare(b.date);\n';
const edits = [
  { path: 'src/events.js', find: 'a.date.localeCompare(b.date)', replace: 'toTime(a) - toTime(b)' },
];

function setup(branchName = 'tend/fix-sorting-abc123') {
  const db = memoryDb();
  const fake = new FakeGitHub({ 'src/events.js': source }, [{ title: 'Old', body: 'old' }]);
  const github = new GuardedGitHubClient(fake, fake.repo);
  const report = createReport(db, { text: 'Sorting broken', reporterContact: 'maria@example.org' });
  const [issue, pr, reply] = saveTriageResult(db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.9,
      summary: 'Sorting is wrong',
      missingInfoQuestions: [],
    },
    detectedLanguage: 'el',
    status: 'triaged',
    actions: [
      {
        kind: 'create_issue',
        payload: { title: 'Sorting is wrong', body: 'Body', labels: ['bug'] },
      },
      {
        kind: 'open_draft_pr',
        payload: {
          title: 'Fix: Sorting is wrong',
          body: 'Compare dates as dates.',
          branchName,
          explanation: 'Compare dates as dates.',
          edits,
          diff: applyEdits(new Map([['src/events.js', source]]), edits).diff,
        },
      },
      {
        kind: 'reply_to_reporter',
        payload: { language: 'el', to: 'maria@example.org', text: 'Ευχαριστούμε!' },
      },
    ],
  });
  return { db, fake, github, report, issue: issue!, pr: pr!, reply: reply! };
}

describe('runApprovedActions', () => {
  it('does nothing while actions are pending', async () => {
    const { db, fake, github } = setup();
    expect(await runApprovedActions(db, { github })).toBe(0);
    expect(fake.issues).toHaveLength(1);
    expect(fake.pulls).toHaveLength(0);
  });

  it('creates the issue, then a draft PR on a new branch that references it', async () => {
    const { db, fake, github, report, issue, pr, reply } = setup();
    // Approve the PR first: the issue must still be created first.
    approveAction(db, pr.id, 'maintainer');
    editAction(db, issue.id, { title: 'Events are sorted by day, not by date' }, 'maintainer');
    approveAction(db, issue.id, 'maintainer');
    approveAction(db, reply.id, 'maintainer');

    expect(await runApprovedActions(db, { github })).toBe(3);

    expect(fake.issues.at(-1)).toMatchObject({
      number: 2,
      title: 'Events are sorted by day, not by date',
      labels: ['bug'],
    });
    expect(fake.pulls).toEqual([
      {
        number: 3,
        title: 'Fix: Sorting is wrong',
        body: 'Compare dates as dates.\n\nRefs #2',
        head: 'tend/fix-sorting-abc123',
        base: 'main',
      },
    ]);
    expect(fake.branches.get('tend/fix-sorting-abc123')!.get('src/events.js')).toBe(
      'const order = (a, b) => toTime(a) - toTime(b);\n',
    );
    // The default branch is untouched.
    expect(fake.branches.get('main')!.get('src/events.js')).toBe(source);

    expect(getAction(db, pr.id)).toMatchObject({
      status: 'executed',
      result: { pullNumber: 3, draft: true },
    });
    expect(getAction(db, reply.id)).toMatchObject({
      status: 'executed',
      result: { delivery: 'stored' },
    });
    expect(JSON.stringify(listAuditEvents(db))).not.toContain('maria@example.org');
    expect(getReport(db, report.id)!.status).toBe('done');
    expect(listAuditEvents(db).filter((e) => e.event === 'action.executed')).toHaveLength(3);
  });

  it('fails the PR without committing when the code changed since drafting', async () => {
    const { db, fake, github, pr } = setup();
    fake.branches.get('main')!.set('src/events.js', '// rewritten\n');
    approveAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    const action = getAction(db, pr.id)!;
    expect(action.status).toBe('failed');
    expect(action.error).toContain('not found');
    expect(fake.branches.has('tend/fix-sorting-abc123')).toBe(false);
    expect(fake.pulls).toHaveLength(0);
    expect(listAuditEvents(db, { refIds: [pr.id] })[0]!.event).toBe('action.failed');
  });

  it('commits nothing if the default branch moves while the branch is being created', async () => {
    const { db, fake, github, pr } = setup();
    const createBranch = fake.createBranch.bind(fake);
    fake.createBranch = async (name, from) => {
      // Someone pushes to main between Tend reading the file and creating its branch.
      fake.branches.get('main')!.set('src/events.js', source + '// new line from a colleague\n');
      return createBranch(name, from);
    };
    approveAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    const action = getAction(db, pr.id)!;
    expect(action.status).toBe('failed');
    expect(action.error).toContain('changed on main');
    expect(fake.commits).toHaveLength(0);
    expect(fake.pulls).toHaveLength(0);
  });

  it('uses a fresh branch when a pull request that failed after branching is retried', async () => {
    const { db, fake, github, pr } = setup();
    const openPull = fake.openDraftPullRequest.bind(fake);
    fake.openDraftPullRequest = async () => {
      throw new Error('502 Bad Gateway');
    };
    approveAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    expect(getAction(db, pr.id)!.status).toBe('failed');
    expect(fake.branches.has('tend/fix-sorting-abc123')).toBe(true);

    fake.openDraftPullRequest = openPull;
    retryFailedAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    const action = getAction(db, pr.id)!;
    expect(action.status).toBe('executed');
    expect(action.result).toMatchObject({ branch: 'tend/fix-sorting-abc123-retry-1' });
    expect(fake.pulls.at(-1)!.head).toBe('tend/fix-sorting-abc123-retry-1');
  });

  it('shortens a long branch name so the retry suffix still fits the guard', async () => {
    // Drafted names are shorter, but the schema allows up to 61 characters after tend/.
    const { db, fake, github, pr } = setup('tend/' + 'a'.repeat(61));
    const openPull = fake.openDraftPullRequest.bind(fake);
    fake.openDraftPullRequest = async () => {
      throw new Error('502 Bad Gateway');
    };
    approveAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    fake.openDraftPullRequest = openPull;
    retryFailedAction(db, pr.id, 'maintainer');
    await runApprovedActions(db, { github });
    const branch = fake.pulls.at(-1)!.head;
    expect(getAction(db, pr.id)!.status).toBe('executed');
    expect(branch).toBe('tend/' + 'a'.repeat(53) + '-retry-1');
    expect(branch.length).toBe(66);
  });

  it('records GitHub errors as failed actions', async () => {
    const { db, fake, github, issue } = setup();
    fake.createIssue = async () => {
      throw new Error('Bad credentials');
    };
    approveAction(db, issue.id, 'maintainer');
    await runApprovedActions(db, { github });
    expect(getAction(db, issue.id)).toMatchObject({ status: 'failed', error: 'Bad credentials' });
  });
});
