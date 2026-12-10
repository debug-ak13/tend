// SPDX-License-Identifier: MPL-2.0
'use client';

import { useActionState, useEffect, useRef } from 'react';
import { submitReport } from '@/app/actions';
import { MAX_TEXT } from '@/lib/report-form';

export function ReportForm() {
  const [state, action, pending] = useActionState(submitReport, null);
  const errors = state?.errors ?? {};
  const values = state?.values;
  const formRef = useRef<HTMLFormElement>(null);

  // After a failed submit the page re-renders and keyboard focus is lost. Move it to the first
  // field with an error (or the form-wide message), so keyboard and screen-reader users land on
  // what needs fixing.
  useEffect(() => {
    if (!state || state.ok) return;
    const first = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"], [role="alert"]',
    );
    first?.focus();
  }, [state]);

  return (
    <form ref={formRef} action={action} noValidate>
      {errors.form && (
        <div className="notice stop" role="alert" tabIndex={-1}>
          <p>{errors.form}</p>
        </div>
      )}

      <div className="field">
        <label htmlFor="text">What went wrong? (required)</label>
        <span className="hint" id="text-hint">
          What were you trying to do, what did you expect, and what happened instead? Which page or
          button, if you remember.
        </span>
        <textarea
          id="text"
          name="text"
          className="tall"
          required
          maxLength={MAX_TEXT}
          defaultValue={values?.text}
          aria-describedby={`text-hint language-note${errors.text ? ' text-error' : ''}`}
          aria-invalid={errors.text ? true : undefined}
        />
        {errors.text && (
          <p className="error" id="text-error">
            {errors.text}
          </p>
        )}
        <p className="hint" id="language-note" style={{ marginTop: '0.4rem' }}>
          You can write in any language. <span lang="el">Μπορείτε να γράψετε στη γλώσσα σας.</span>
        </p>
      </div>

      <div className="field">
        <label htmlFor="name">Your name (optional)</label>
        <input
          id="name"
          name="name"
          type="text"
          autoComplete="name"
          maxLength={100}
          defaultValue={values?.name}
          aria-invalid={errors.name ? true : undefined}
          aria-describedby={errors.name ? 'name-error' : undefined}
        />
        {errors.name && (
          <p className="error" id="name-error">
            {errors.name}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="contact">E-mail or phone (optional)</label>
        <span className="hint" id="contact-hint">
          Only if you would like an answer. It is shown to the maintainers and never published.
        </span>
        <input
          id="contact"
          name="contact"
          type="text"
          autoComplete="email"
          maxLength={200}
          defaultValue={values?.contact}
          aria-describedby={`contact-hint${errors.contact ? ' contact-error' : ''}`}
          aria-invalid={errors.contact ? true : undefined}
        />
        {errors.contact && (
          <p className="error" id="contact-error">
            {errors.contact}
          </p>
        )}
      </div>

      <div className="honeypot" aria-hidden="true">
        <label htmlFor="website">Leave this empty</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <div className="button-row">
        <button type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Send report'}
        </button>
      </div>
      <p className="muted small" style={{ marginTop: '1rem' }}>
        Your report is read by an AI assistant and by the project&apos;s maintainers. Please do not
        include passwords or other private information.
      </p>
    </form>
  );
}
