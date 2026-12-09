// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import http from 'node:http';
import { search, sortByDate, upcoming } from './src/events.js';
import { renderPage } from './src/render.js';

const events = JSON.parse(fs.readFileSync(new URL('./events.json', import.meta.url), 'utf8'));
const port = Number(process.env.PORT) || 3001;

http
  .createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/') {
      res.writeHead(404).end('Not found');
      return;
    }
    const query = url.searchParams.get('q') ?? '';
    const list = sortByDate(search(upcoming(events), query));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(renderPage(list, query));
  })
  .listen(port, () => console.log(`Events board on http://localhost:${port}`));
