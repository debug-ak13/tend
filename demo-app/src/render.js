// SPDX-License-Identifier: MPL-2.0
import { formatDate } from './events.js';

const escape = (text) =>
  String(text).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch],
  );

export function renderPage(events, query = '') {
  const items = events
    .map(
      (event) => `
      <li>
        <time>${escape(formatDate(event.date))}</time>
        <strong>${escape(event.title)}</strong>
        <span>${escape(event.place)}</span>
      </li>`,
    )
    .join('');
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Neighbourhood events</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
    li { margin-bottom: 0.75rem; list-style: none; }
    time { display: block; color: #444; }
    span { display: block; }
  </style>
</head>
<body>
  <h1>Neighbourhood events</h1>
  <form method="get">
    <label for="q">Search</label>
    <input id="q" name="q" value="${escape(query)}">
    <button>Search</button>
  </form>
  <ul>${items || '<li>No events found.</li>'}</ul>
  <footer>Run by volunteers. Report a problem to the maintainers.</footer>
</body>
</html>`;
}
