// SPDX-License-Identifier: MPL-2.0
//
// One proposed action, shown exactly as it will be carried out.

import {
  effectivePayload,
  type AskFollowupPayload,
  type CreateIssuePayload,
  type OpenDraftPrPayload,
  type ReplyPayload,
  type StoredAction,
} from '@tend/core';
import { retryAction } from '@/app/actions';
import { itemHref } from '@/lib/links';
import { ActionControls } from './ActionControls';
import { DiffView } from './DiffView';
import { MarkdownPreview } from './MarkdownPreview';
import { Status } from './Status';
import { Time } from './Time';

const headings = {
  create_issue: 'Create a GitHub issue',
  open_draft_pr: 'Open a draft pull request with a fix',
  reply_to_reporter: 'Reply to the reporter',
  ask_followup: 'Ask the reporter for more information',
};

function Consequence({
  action,
  repo,
  contact,
}: {
  action: StoredAction;
  repo: string;
  contact?: string;
}) {
  const where = <span className="where">{repo}</span>;
  const to = contact ? <strong>{contact}</strong> : 'the reporter (no contact details given)';
  switch (action.kind) {
    case 'create_issue':
      return <>If you approve, Tend will create this issue in {where}.</>;
    case 'open_draft_pr': {
      const p = effectivePayload(action) as OpenDraftPrPayload;
      return (
        <>
          If you approve, Tend will create the branch <span className="where">{p.branchName}</span>,
          commit this change to it, and open a <em>draft</em> pull request in {where}. It will not
          merge anything.
        </>
      );
    }
    case 'reply_to_reporter':
    case 'ask_followup':
      return (
        <>
          If you approve, this message is marked as sent to {to}. Tend does not send e-mail yet:
          please copy it to them.
        </>
      );
  }
}

function Preview({ action }: { action: StoredAction }) {
  const payload = effectivePayload(action);
  switch (action.kind) {
    case 'create_issue': {
      const p = payload as CreateIssuePayload;
      return (
        <div className="preview">
          <p className="preview-title">{p.title}</p>
          <MarkdownPreview text={p.body} />
          {p.labels.length > 0 && (
            <ul className="labels" aria-label="Labels">
              {p.labels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          )}
        </div>
      );
    }
    case 'open_draft_pr': {
      const p = payload as OpenDraftPrPayload;
      return (
        <>
          <div className="preview">
            <p className="preview-title">{p.title}</p>
            <MarkdownPreview text={p.body} />
            <p className="meta space-above-tiny">
              If Tend also creates the issue for this report, the pull request will say “Refs
              #issue”.
            </p>
          </div>
          <DiffView diff={p.diff} label={`Code change for ${p.title}`} />
        </>
      );
    }
    case 'reply_to_reporter': {
      const p = payload as ReplyPayload;
      return (
        <div className="preview">
          <p className="meta">
            Language: <code>{p.language}</code>
          </p>
          <div className="body" lang={p.language}>
            {p.text}
          </div>
        </div>
      );
    }
    case 'ask_followup': {
      const p = payload as AskFollowupPayload;
      return (
        <div className="preview">
          <p className="meta">
            Language: <code>{p.language}</code>
          </p>
          <div className="body" lang={p.language}>
            {p.text}
          </div>
        </div>
      );
    }
  }
}

function Outcome({ action, canDecide }: { action: StoredAction; canDecide: boolean }) {
  if (action.status === 'executed') {
    const href = itemHref(action.result?.url);
    const what =
      action.kind === 'create_issue'
        ? `Issue #${action.result?.issueNumber} created`
        : action.kind === 'open_draft_pr'
          ? `Draft pull request #${action.result?.pullNumber} opened`
          : 'Marked as sent';
    return (
      <div className="notice go outcome">
        <p>
          {href ? <a href={href}>{what}</a> : what}
          {action.decidedAt && (
            <span className="muted small">
              {' '}
              · approved <Time iso={action.decidedAt} />
            </span>
          )}
        </p>
      </div>
    );
  }
  if (action.status === 'failed') {
    return (
      <div className="notice stop outcome">
        <p>
          <strong>This action failed:</strong> {action.error}
        </p>
        {canDecide && (
          <form action={retryAction}>
            <input type="hidden" name="actionId" value={action.id} />
            <p className="hint" id={`retry-${action.id}-hint`}>
              {action.kind === 'create_issue'
                ? 'Check GitHub first: if the issue was in fact created, trying again makes a duplicate.'
                : action.kind === 'open_draft_pr'
                  ? 'Check GitHub first: if the pull request was in fact opened, trying again makes a duplicate. ' +
                    'Trying again uses a new branch; a branch left by the failed attempt can be deleted.'
                  : 'Trying again records the message as sent again.'}
            </p>
            <button
              type="submit"
              className="secondary"
              aria-describedby={`retry-${action.id}-hint`}
            >
              Try again
            </button>
          </form>
        )}
      </div>
    );
  }
  if (action.status === 'rejected') {
    return (
      <p className="muted outcome">
        Rejected
        {action.decidedAt ? (
          <>
            {' '}
            on <Time iso={action.decidedAt} />
          </>
        ) : null}
        . Nothing was done.
      </p>
    );
  }
  if (action.status === 'approved') {
    return <p className="muted outcome">Approved. The worker is carrying it out…</p>;
  }
  return null;
}

export function ActionProposal({
  action,
  repo,
  contact,
  canDecide,
}: {
  action: StoredAction;
  repo: string;
  contact?: string;
  canDecide: boolean;
}) {
  return (
    <section className="proposal" aria-labelledby={`action-${action.id}`}>
      <div className="proposal-head">
        <h3 id={`action-${action.id}`}>{headings[action.kind]}</h3>
        <Status value={action.status} />
      </div>
      {action.status === 'pending' && (
        <p className="consequence">
          <Consequence action={action} repo={repo} contact={contact} />
        </p>
      )}
      {action.editedPayload && (
        <p className="muted small">Edited by a maintainer. Showing the edited version.</p>
      )}
      <Preview action={action} />
      {/* Approve and Reject remove the focused button, so the result reaches a screen reader only
          through this region. It is on the page, empty, before the decision: a region that
          arrives together with its text is often not announced (WCAG 4.1.3). After a decision
          focus also moves here (ActionControls); tabIndex -1 allows that without a Tab stop. */}
      <div id={`outcome-${action.id}`} role="status" tabIndex={-1}>
        <Outcome action={action} canDecide={canDecide} />
      </div>
      {action.status === 'pending' && canDecide && (
        <ActionControls
          actionId={action.id}
          kind={action.kind}
          payload={effectivePayload(action) as Record<string, unknown>}
        />
      )}
      {action.status === 'pending' && !canDecide && (
        <p className="muted small">Only a signed-in maintainer can approve or reject this.</p>
      )}
    </section>
  );
}
