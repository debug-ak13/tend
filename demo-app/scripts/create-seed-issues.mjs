// SPDX-License-Identifier: MPL-2.0
//
// Create the pre-existing demo issues (seed-issues.json) on GitHub.
//
//   GITHUB_TOKEN=... GITHUB_REPO=owner/tend-demo-app node scripts/create-seed-issues.mjs          # dry run
//   GITHUB_TOKEN=... GITHUB_REPO=owner/tend-demo-app node scripts/create-seed-issues.mjs --yes    # create them
//
// Run it once, on a fresh repository. It does not check for existing issues.

import fs from 'node:fs';

const issues = JSON.parse(fs.readFileSync(new URL('../seed-issues.json', import.meta.url), 'utf8'));
const repo = process.env.GITHUB_REPO;
const token = process.env.GITHUB_TOKEN;
const really = process.argv.includes('--yes');

if (!repo || !/^[\w-]+\/[\w.-]+$/.test(repo)) {
  console.error('Set GITHUB_REPO to owner/name.');
  process.exit(1);
}

for (const issue of issues) {
  if (!really) {
    console.log(`[dry run] would create: ${issue.title}`);
    continue;
  }
  if (!token) {
    console.error('Set GITHUB_TOKEN to a token that can create issues in this repository.');
    process.exit(1);
  }
  const response = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'content-type': 'application/json',
      'user-agent': 'tend-demo-seed',
    },
    body: JSON.stringify(issue),
  });
  const data = await response.json();
  if (!response.ok) {
    console.error(`Failed to create "${issue.title}": ${response.status} ${data.message}`);
    process.exit(1);
  }
  console.log(`Created #${data.number}: ${issue.title}`);
}
if (!really) console.log('Nothing was created. Add --yes to create the issues.');
