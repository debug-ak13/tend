// SPDX-License-Identifier: MPL-2.0
'use client';

import { useActionState, useEffect, useRef } from 'react';
import type { ActionKind } from '@tend/core';
import { decideAction, saveActionEdit } from '@/app/actions';
import { returnFocusToAction } from '@/lib/focus';

const str = (value: unknown) => (typeof value === 'string' ? value : '');
const list = (value: unknown) => (Array.isArray(value) ? value.map(String) : []);

function EditFields({
  id,
  kind,
  payload,
}: {
  id: string;
  kind: ActionKind;
  payload: Record<string, unknown>;
}) {
  switch (kind) {
    case 'create_issue':
      return (
        <>
          <div className="field">
            <label htmlFor={`${id}-title`}>Issue title</label>
            <input id={`${id}-title`} name="title" type="text" defaultValue={str(payload.title)} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-body`}>Issue text (Markdown)</label>
            <textarea
              id={`${id}-body`}
              name="body"
              className="tall"
              defaultValue={str(payload.body)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${id}-labels`}>Labels</label>
            <span className="hint" id={`${id}-labels-hint`}>
              Separate with commas.
            </span>
            <input
              id={`${id}-labels`}
              name="labels"
              type="text"
              aria-describedby={`${id}-labels-hint`}
              defaultValue={list(payload.labels).join(', ')}
            />
          </div>
        </>
      );
    case 'open_draft_pr':
      return (
        <>
          <p className="hint">
            You can change the title and description. The code change itself cannot be edited here,
            so what you reviewed is what gets committed.
          </p>
          <div className="field">
            <label htmlFor={`${id}-title`}>Pull request title</label>
            <input id={`${id}-title`} name="title" type="text" defaultValue={str(payload.title)} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-body`}>Description (Markdown)</label>
            <textarea id={`${id}-body`} name="body" defaultValue={str(payload.body)} />
          </div>
        </>
      );
    case 'reply_to_reporter':
      return (
        <div className="field">
          <label htmlFor={`${id}-text`}>Reply</label>
          <textarea
            id={`${id}-text`}
            name="text"
            className="tall"
            lang={str(payload.language) || undefined}
            defaultValue={str(payload.text)}
          />
        </div>
      );
    case 'ask_followup':
      return (
        <>
          <div className="field">
            <label htmlFor={`${id}-text`}>Message</label>
            <textarea
              id={`${id}-text`}
              name="text"
              className="tall"
              lang={str(payload.language) || undefined}
              defaultValue={str(payload.text)}
            />
          </div>
          <div className="field">
            <label htmlFor={`${id}-questions`}>Questions (one per line, for the record)</label>
            <textarea
              id={`${id}-questions`}
              name="questions"
              lang={str(payload.language) || undefined}
              defaultValue={list(payload.questions).join('\n')}
            />
          </div>
        </>
      );
  }
}

export function ActionControls({
  actionId,
  kind,
  payload,
}: {
  actionId: string;
  kind: ActionKind;
  payload: Record<string, unknown>;
}) {
  const [editState, editAction, saving] = useActionState(saveActionEdit, null);
  const [decideState, decide, deciding] = useActionState(decideAction, null);

  // These controls disappear once the decision is saved and the page updates. If that happens
  // after a decision made here, put focus on the action's result rather than the page.
  const decided = useRef(false);
  useEffect(
    () => () => {
      if (decided.current) returnFocusToAction(document, actionId);
    },
    [actionId],
  );
  // A failed decision leaves the controls in place; a later removal is not this decision.
  useEffect(() => {
    if (decideState?.error) decided.current = false;
  }, [decideState]);

  return (
    <>
      <details className="edit">
        <summary>Edit before approving</summary>
        <form action={editAction}>
          <input type="hidden" name="actionId" value={actionId} />
          <EditFields id={actionId} kind={kind} payload={payload} />
          <div className="button-row">
            <button type="submit" className="secondary" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </button>
            <span role="status" className="small">
              {editState?.saved && 'Saved.'}
            </span>
          </div>
          {editState?.error && (
            <p className="error" role="alert">
              {editState.error}
            </p>
          )}
        </form>
      </details>

      <form
        action={decide}
        onSubmit={() => {
          decided.current = true;
        }}
      >
        <input type="hidden" name="actionId" value={actionId} />
        <div className="button-row">
          <button type="submit" name="decision" value="approve" disabled={deciding}>
            Approve
          </button>
          <button type="submit" name="decision" value="reject" className="stop" disabled={deciding}>
            Reject
          </button>
        </div>
        {decideState?.error && (
          <p className="error" role="alert">
            {decideState.error}
          </p>
        )}
      </form>
    </>
  );
}
