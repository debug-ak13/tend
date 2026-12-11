// SPDX-License-Identifier: MPL-2.0
//
// A small stand-in for the GitHub REST API, for rehearsing `npm run validate:github`
// without a token. It implements only the routes Tend uses, keeps everything in memory, and
// answers in GitHub's documented formats. A run against it is a SIMULATION: it shows the
// validation script and the client work together, not that github.com accepts Tend's calls.
//
//   npx tsx scripts/sim/fake-github.ts [port]        # default port 4010
//   TEND_GITHUB_API_URL=http://127.0.0.1:4010 TEND_GITHUB_TOKEN=sim-token \
//     TEND_TARGET_REPO=sim/demo npm run validate:github -- --write

import { randomBytes } from 'node:crypto';
import http from 'node:http';

const port = Number(process.argv[2] ?? 4010);
const OWNER = 'sim';
const NAME = 'demo';
const TOKEN = 'sim-token';

type Tree = Map<string, { mode: string; content: string }>;
const sha = () => randomBytes(20).toString('hex');
const trees = new Map<string, Tree>();
const commits = new Map<string, { tree: string; parents: string[]; message: string }>();
const refs = new Map<string, string>();
const issues: { number: number; title: string; body: string; pull_request?: object }[] = [];
let nextNumber = 1;

// Starting state: one commit on main with two files, and 130 open issues (two pages).
{
  const tree: Tree = new Map([
    ['README.md', { mode: '100644', content: '# Demo\n' }],
    ['src/events.js', { mode: '100644', content: 'export const events = [];\r\n' }],
  ]);
  const treeSha = sha();
  trees.set(treeSha, tree);
  const commitSha = sha();
  commits.set(commitSha, { tree: treeSha, parents: [], message: 'Initial commit' });
  refs.set('main', commitSha);
  for (let i = 0; i < 130; i++) {
    issues.push({ number: nextNumber++, title: `Existing issue ${i + 1}`, body: 'Seeded.' });
  }
}

function treeFor(ref: string): { sha: string; tree: Tree } | undefined {
  const commitSha = refs.get(ref) ?? (commits.has(ref) ? ref : undefined);
  const treeSha = commitSha ? commits.get(commitSha)!.tree : ref;
  const tree = trees.get(treeSha);
  return tree ? { sha: treeSha, tree } : undefined;
}

type Reply = { status: number; body: unknown; headers?: Record<string, string> };
const ok = (body: unknown, status = 200, headers?: Record<string, string>): Reply => ({
  status,
  body,
  headers,
});
const fail = (status: number, message: string): Reply => ({ status, body: { message } });

function route(method: string, url: URL, body: Record<string, unknown>): Reply {
  const prefix = `/repos/${OWNER}/${NAME}`;
  const path = decodeURIComponent(url.pathname);
  if (!path.startsWith(prefix)) return fail(404, 'Not Found');
  const rest = path.slice(prefix.length);
  const base = `http://127.0.0.1:${port}`;

  if (method === 'GET' && rest === '')
    return ok({ full_name: `${OWNER}/${NAME}`, default_branch: 'main' });

  if (method === 'GET' && rest === '/issues') {
    const perPage = Number(url.searchParams.get('per_page') ?? 30);
    const page = Number(url.searchParams.get('page') ?? 1);
    const open = [...issues].reverse();
    const slice = open.slice((page - 1) * perPage, page * perPage);
    const last = Math.max(1, Math.ceil(open.length / perPage));
    const headers: Record<string, string> = {};
    if (page < last) {
      headers.link = `<${base}${prefix}/issues?state=open&per_page=${perPage}&page=${page + 1}>; rel="next"`;
    }
    return ok(
      slice.map((i) => ({ ...i, html_url: `${base}/${OWNER}/${NAME}/issues/${i.number}` })),
      200,
      headers,
    );
  }

  if (method === 'POST' && rest === '/issues') {
    if (typeof body.title !== 'string') return fail(422, 'Validation Failed: title');
    const number = nextNumber++;
    issues.push({ number, title: body.title, body: String(body.body ?? '') });
    return ok({ number, html_url: `${base}/${OWNER}/${NAME}/issues/${number}` }, 201);
  }

  let m = /^\/git\/trees\/(.+)$/.exec(rest);
  if (method === 'GET' && m) {
    const found = treeFor(m[1]!);
    if (!found) return fail(404, 'Not Found');
    return ok({
      sha: found.sha,
      truncated: false,
      tree: [...found.tree].map(([p, f]) => ({ path: p, mode: f.mode, type: 'blob', sha: sha() })),
    });
  }

  m = /^\/contents\/(.+)$/.exec(rest);
  if (method === 'GET' && m) {
    const found = treeFor(url.searchParams.get('ref') ?? 'main');
    const file = found?.tree.get(m[1]!);
    if (!file) return fail(404, 'Not Found');
    return ok({
      type: 'file',
      path: m[1],
      encoding: 'base64',
      content: Buffer.from(file.content).toString('base64'),
    });
  }

  m = /^\/git\/ref\/heads\/(.+)$/.exec(rest);
  if (method === 'GET' && m) {
    const commitSha = refs.get(m[1]!);
    if (!commitSha) return fail(404, 'Not Found');
    return ok({ ref: `refs/heads/${m[1]}`, object: { sha: commitSha, type: 'commit' } });
  }

  if (method === 'POST' && rest === '/git/refs') {
    const name = String(body.ref ?? '').replace(/^refs\/heads\//, '');
    if (refs.has(name)) return fail(422, 'Reference already exists');
    if (!commits.has(String(body.sha))) return fail(422, 'Object does not exist');
    refs.set(name, String(body.sha));
    return ok({ ref: body.ref, object: { sha: body.sha, type: 'commit' } }, 201);
  }

  m = /^\/git\/commits\/(.+)$/.exec(rest);
  if (method === 'GET' && m) {
    const commit = commits.get(m[1]!);
    if (!commit) return fail(404, 'Not Found');
    return ok({ sha: m[1], tree: { sha: commit.tree }, message: commit.message });
  }

  if (method === 'POST' && rest === '/git/trees') {
    const baseTree = trees.get(String(body.base_tree));
    if (!baseTree) return fail(422, 'base_tree does not exist');
    const tree: Tree = new Map(baseTree);
    for (const entry of body.tree as { path: string; mode: string; content: string }[]) {
      tree.set(entry.path, { mode: entry.mode, content: entry.content });
    }
    const treeSha = sha();
    trees.set(treeSha, tree);
    return ok({ sha: treeSha }, 201);
  }

  if (method === 'POST' && rest === '/git/commits') {
    const commitSha = sha();
    commits.set(commitSha, {
      tree: String(body.tree),
      parents: body.parents as string[],
      message: String(body.message),
    });
    return ok({ sha: commitSha }, 201);
  }

  m = /^\/git\/refs\/heads\/(.+)$/.exec(rest);
  if (method === 'PATCH' && m) {
    const current = refs.get(m[1]!);
    const target = commits.get(String(body.sha));
    if (!current || !target) return fail(422, 'Reference does not exist');
    if (!body.force && !target.parents.includes(current))
      return fail(422, 'Update is not a fast forward');
    refs.set(m[1]!, String(body.sha));
    return ok({ ref: `refs/heads/${m[1]}`, object: { sha: body.sha } });
  }

  if (method === 'POST' && rest === '/pulls') {
    if (!refs.has(String(body.head))) return fail(422, 'Validation Failed: head');
    const number = nextNumber++;
    issues.push({ number, title: String(body.title), body: String(body.body), pull_request: {} });
    return ok(
      { number, draft: body.draft === true, html_url: `${base}/${OWNER}/${NAME}/pull/${number}` },
      201,
    );
  }

  return fail(404, 'Not Found');
}

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const url = new URL(req.url ?? '/', `http://127.0.0.1:${port}`);
      const reply =
        req.headers.authorization !== `token ${TOKEN}`
          ? fail(401, 'Bad credentials')
          : route(req.method ?? 'GET', url, raw ? JSON.parse(raw) : {});
      console.log(`${req.method} ${url.pathname}${url.search} -> ${reply.status}`);
      res.writeHead(reply.status, { 'content-type': 'application/json', ...reply.headers });
      res.end(JSON.stringify(reply.body));
    });
  })
  .listen(port, '127.0.0.1', () => {
    console.log(`Fake GitHub API (simulation) on http://127.0.0.1:${port}, repo ${OWNER}/${NAME}`);
  });
