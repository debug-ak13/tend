// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import { listLocalBranchFiles, listLocalGitHubItems } from '@tend/core';
import { DashboardHeader } from '@/components/DashboardHeader';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { Time } from '@/components/Time';
import { viewer } from '@/lib/auth';
import { getConfig, getDb } from '@/lib/server';

export const metadata: Metadata = { title: 'GitHub' };

export default async function GitHubPage() {
  const role = await viewer();
  const [db, config] = [await getDb(), await getConfig()];

  if (config.githubMode === 'github') {
    const base = `https://github.com/${config.targetRepo}`;
    return (
      <>
        <DashboardHeader current="/dashboard/github" role={role} githubMode={config.githubMode} />
        <main id="main" className="page narrow">
          <h1>GitHub</h1>
          <p>
            Tend is connected to <a href={base}>{config.targetRepo}</a> on GitHub. Issues and draft
            pull requests it creates appear there: <a href={`${base}/issues`}>issues</a>,{' '}
            <a href={`${base}/pulls`}>pull requests</a>.
          </p>
        </main>
      </>
    );
  }

  const items = listLocalGitHubItems(db);
  return (
    <>
      <DashboardHeader current="/dashboard/github" role={role} githubMode={config.githubMode} />
      <main id="main" className="page">
        <h1>Local GitHub</h1>
        <div className="notice">
          <p>
            Tend is running in <strong>local mode</strong> (<code>TEND_GITHUB_MODE=local</code>). It
            does not talk to GitHub. Issues and draft pull requests it would create are stored here
            instead, and the code is read from the <code>demo-app</code> folder. The first issues
            are loaded from <code>demo-app/seed-issues.json</code>.
          </p>
        </div>
        {items.length === 0 ? (
          <p>Nothing here yet. Seed issues are loaded when the worker first triages a report.</p>
        ) : (
          items.map((item) => {
            const files =
              item.type === 'pull' && item.head ? listLocalBranchFiles(db, item.head) : [];
            return (
              <section key={item.number} id={`item-${item.number}`} className="proposal">
                <div className="proposal-head">
                  <h2>
                    #{item.number} {item.title}
                  </h2>
                  <span className="status triaged">
                    {item.type === 'pull'
                      ? item.draft
                        ? 'Draft pull request'
                        : 'Pull request'
                      : 'Issue'}{' '}
                    · {item.state}
                  </span>
                </div>
                <p className="muted small">
                  Created <Time iso={item.createdAt} />
                  {item.type === 'pull' && (
                    <>
                      {' '}
                      · branch <code>{item.head}</code> into <code>{item.base}</code>
                    </>
                  )}
                </p>
                <div className="preview">
                  <MarkdownPreview text={item.body} />
                  {item.labels.length > 0 && (
                    <ul className="labels" aria-label="Labels">
                      {item.labels.map((label) => (
                        <li key={label}>{label}</li>
                      ))}
                    </ul>
                  )}
                </div>
                {files.length > 0 && (
                  <p className="small">
                    Files changed on the branch: {files.map((f) => f.path).join(', ')}
                  </p>
                )}
              </section>
            );
          })
        )}
      </main>
    </>
  );
}
