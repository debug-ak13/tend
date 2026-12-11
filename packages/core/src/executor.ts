// SPDX-License-Identifier: MPL-2.0
//
// Runs actions a maintainer has approved. This is the only place where Tend changes
// anything outside its own database, and it only ever sees approved actions.

import type { Db } from './db/database';
import { applyEdits } from './fix/edits';
import type { GitHubClient } from './github/types';
import {
  askFollowupPayloadSchema,
  createIssuePayloadSchema,
  openDraftPrPayloadSchema,
  replyPayloadSchema,
} from './schemas';
import {
  claimApprovedAction,
  effectivePayload,
  listActions,
  listAuditEvents,
  markActionExecuted,
  markActionFailed,
  type StoredAction,
} from './store';

export interface ExecutorDeps {
  github: GitHubClient;
}

/** Perform one approved action and return what happened. Throws on failure. */
export async function performAction(
  db: Db,
  action: StoredAction,
  deps: ExecutorDeps,
): Promise<Record<string, unknown>> {
  if (action.status !== 'approved') throw new Error('Only approved actions can be run.');
  const payload = effectivePayload(action);

  switch (action.kind) {
    case 'create_issue': {
      const p = createIssuePayloadSchema.parse(payload);
      const issue = await deps.github.createIssue(p);
      return { issueNumber: issue.number, url: issue.url };
    }

    case 'open_draft_pr': {
      const p = openDraftPrPayloadSchema.parse(payload);
      const base = await deps.github.getDefaultBranch();
      // Re-apply the reviewed edits to the current code. If the code changed since the fix
      // was drafted, the edits no longer match and nothing is committed.
      const originals = new Map<string, string>();
      for (const path of new Set(p.edits.map((e) => e.path))) {
        const content = await deps.github.readFile(path, base);
        if (content !== null) originals.set(path, content);
      }
      const applied = applyEdits(originals, p.edits);
      if (applied.diff.trim() !== p.diff.trim()) {
        throw new Error(
          'The code changed since this fix was drafted; the diff would differ from the one approved.',
        );
      }

      // Link the issue Tend created for the same report, if there is one.
      const issueAction = listActions(db, { reportId: action.reportId }).find(
        (a) => a.kind === 'create_issue' && a.status === 'executed',
      );
      const issueNumber = issueAction?.result?.issueNumber;
      const body = issueNumber ? `${p.body}\n\nRefs #${issueNumber}` : p.body;

      // A retried pull request gets a fresh branch. The failed attempt may have created its
      // branch before failing, and Tend never reuses or deletes a branch.
      const retries = listAuditEvents(db, { refIds: [action.id], limit: 1000 }).filter(
        (e) => e.event === 'action.retry_requested',
      ).length;
      // Branch names are limited to 66 characters ("tend/" and 61), so a long name is
      // shortened to make room for the suffix.
      const suffix = retries > 0 ? `-retry-${retries}` : '';
      const branch = p.branchName.slice(0, 66 - suffix.length).replace(/-+$/, '') + suffix;

      await deps.github.createBranch(branch, base);
      // The default branch may have moved between reading and branching. Commits replace
      // whole files, so check the new branch still holds exactly what the edits were applied
      // to; otherwise someone else's change would be silently undone. The empty branch stays
      // behind in that case, because Tend never deletes anything.
      for (const [path, content] of originals) {
        if ((await deps.github.readFile(path, branch)) !== content) {
          throw new Error(
            `"${path}" changed on ${base} while the pull request was being prepared. ` +
              `Nothing was committed; branch ${branch} can be deleted.`,
          );
        }
      }
      await deps.github.commitFiles({
        branch,
        message: p.title,
        files: [...applied.files].map(([path, content]) => ({ path, content })),
      });
      const pr = await deps.github.openDraftPullRequest({
        title: p.title,
        body,
        head: branch,
        base,
      });
      return { pullNumber: pr.number, url: pr.url, branch, draft: true };
    }

    case 'reply_to_reporter':
    case 'ask_followup': {
      if (action.kind === 'reply_to_reporter') replyPayloadSchema.parse(payload);
      else askFollowupPayloadSchema.parse(payload);
      // Sending e-mail is not part of the MVP. The approved text is stored as sent and shown
      // in the dashboard, so the maintainer can pass it on. The result goes into the audit
      // log, so it does not repeat the reporter's contact details.
      return {
        delivery: 'stored',
        note: 'Marked as sent. Tend does not send e-mail yet; copy the text to the reporter.',
      };
    }
  }
}

/** Run every approved action that is waiting. Returns how many were attempted. */
export async function runApprovedActions(
  db: Db,
  deps: ExecutorDeps,
  onError?: (actionId: string, message: string) => void,
  shouldStop: () => boolean = () => false,
): Promise<number> {
  let count = 0;
  for (;;) {
    // Checked before claiming, so an action is never started while the worker is stopping.
    if (shouldStop()) return count;
    const action = claimApprovedAction(db);
    if (!action) return count;
    count++;
    try {
      markActionExecuted(db, action.id, await performAction(db, action, deps));
    } catch (err) {
      markActionFailed(db, action.id, (err as Error).message);
      onError?.(action.id, (err as Error).message);
    }
  }
}
