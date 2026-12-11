// SPDX-License-Identifier: MPL-2.0
//
// The report page as a visitor sees it (the role viewer() gives when TEND_PUBLIC_DASHBOARD=true;
// see viewer.test.ts): no reporter name or contact details, and no controls that change
// anything. The same page for a maintainer shows both, so the test also proves it is looking at
// the right markup. Only the HTML is checked: props passed to client components also reach the
// browser, so never give a client component the report or a raw payload in the visitor view.

import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createReport, saveTriageResult, type Db } from '@tend/core';
import { memoryDb } from '../../../packages/core/test/helpers';

const state = vi.hoisted(() => ({
  role: 'visitor' as 'visitor' | 'maintainer',
  db: undefined as unknown as Db,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/auth', () => ({ viewer: async () => state.role }));
vi.mock('@/lib/server', () => ({
  getDb: async () => state.db,
  getConfig: async () => ({ githubMode: 'local' }),
}));
vi.mock('@/app/actions', () => {
  const stub = async () => ({});
  return {
    decideAction: stub,
    saveActionEdit: stub,
    rejectWholeReport: stub,
    retryReportTriage: stub,
    retryAction: stub,
    logout: stub,
  };
});
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('not found');
  },
  useRouter: () => ({ refresh: () => {} }),
}));

const { default: ReportPage } = await import('../app/dashboard/reports/[id]/page');

const NAME = 'Maria Papadopoulou';
const CONTACT = 'maria.p@example.org';

function seed(): string {
  state.db = memoryDb();
  const report = createReport(state.db, {
    text: 'Η λίστα δείχνει τις εκδηλώσεις με λάθος σειρά.',
    reporterName: NAME,
    reporterContact: CONTACT,
  });
  saveTriageResult(state.db, {
    triage: {
      reportId: report.id,
      category: 'bug',
      confidence: 0.9,
      summary: 'Events are listed in the wrong order',
      missingInfoQuestions: [],
    },
    detectedLanguage: 'el',
    status: 'triaged',
    actions: [
      { kind: 'create_issue', payload: { title: 'Wrong order', body: 'Body', labels: ['bug'] } },
      {
        kind: 'reply_to_reporter',
        payload: { language: 'el', to: CONTACT, text: 'Ευχαριστούμε!' },
      },
    ],
  });
  return report.id;
}

async function render(id: string, role: 'visitor' | 'maintainer'): Promise<string> {
  state.role = role;
  return renderToStaticMarkup(await ReportPage({ params: Promise.resolve({ id }) }));
}

describe('report page in the public read-only dashboard', () => {
  it('hides the reporter and every control from a visitor', async () => {
    const id = seed();
    const html = await render(id, 'visitor');
    expect(html).toContain('Events are listed in the wrong order');
    expect(html).toContain('Hidden in the read-only view');
    expect(html).not.toContain(NAME);
    expect(html).not.toContain(CONTACT);
    expect(html).not.toContain('<form');
    expect(html).not.toMatch(/<button/);
    expect(html).not.toContain('Approve');
  });

  it('shows them to a maintainer', async () => {
    const id = seed();
    const html = await render(id, 'maintainer');
    expect(html).toContain(NAME);
    expect(html).toContain(CONTACT);
    expect(html).toContain('Approve');
    // The reply editor is in the reporter's language, so screen readers use the right voice.
    expect(html).toMatch(/<textarea[^>]*name="text"[^>]*lang="el"[^>]*>Ευχαριστούμε!/);
  });
});
