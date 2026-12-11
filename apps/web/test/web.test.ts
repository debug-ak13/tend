// SPDX-License-Identifier: MPL-2.0
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DiffView, parseDiff } from '../components/DiffView';
import { itemHref } from '../lib/links';
import { looksLikeBot, parseReportForm, RateLimiter, rateLimitKey } from '../lib/report-form';
import {
  createSessionToken,
  passwordFingerprint,
  passwordMatches,
  readSessionToken,
} from '../lib/session';

const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

describe('report form', () => {
  it('needs a description of at least 10 characters', () => {
    expect(parseReportForm(form({ text: ' short ' })).errors.text).toMatch(/at least 10/);
    const ok = parseReportForm(form({ text: 'The list is in the wrong order', name: ' Maria ' }));
    expect(ok.ok).toBe(true);
    expect(ok.values).toEqual({
      text: 'The list is in the wrong order',
      name: 'Maria',
      contact: '',
    });
  });

  it('rejects very long input', () => {
    expect(parseReportForm(form({ text: 'x'.repeat(5001) })).ok).toBe(false);
    expect(parseReportForm(form({ text: 'long enough text', contact: 'x'.repeat(201) })).ok).toBe(
      false,
    );
  });

  it('spots bots that fill the hidden field', () => {
    expect(looksLikeBot(form({ website: 'http://spam.example' }))).toBe(true);
    expect(looksLikeBot(form({}))).toBe(false);
  });

  it('limits how many reports one client can send', () => {
    const limiter = new RateLimiter(2, 1000);
    expect(limiter.allow('a', 0)).toBe(true);
    expect(limiter.allow('a', 10)).toBe(true);
    expect(limiter.allow('a', 20)).toBe(false);
    expect(limiter.allow('b', 20)).toBe(true);
    expect(limiter.allow('a', 1500)).toBe(true);
  });

  it('evicts old keys one at a time instead of resetting every limit', () => {
    const limiter = new RateLimiter(1, 60_000, 3);
    expect(limiter.allow('victim', 0)).toBe(true);
    expect(limiter.allow('victim', 1)).toBe(false);
    // Flooding with new keys only pushes out the least recently used ones.
    for (const key of ['x', 'y']) limiter.allow(key, 2);
    expect(limiter.allow('victim', 3)).toBe(false);
    for (const key of ['p', 'q', 'r']) limiter.allow(key, 4);
    expect(limiter.allow('x', 5)).toBe(true);
  });

  it('ignores forwarding headers unless a trusted proxy is configured', () => {
    const headers = new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.9', 'x-real-ip': '5.6.7.8' });
    expect(rateLimitKey(headers, false)).toBe('all');
    // Behind a trusted proxy, the right-most hop is the one the proxy itself added.
    expect(rateLimitKey(headers, true)).toBe('10.0.0.9');
    expect(rateLimitKey(new Headers({ 'x-real-ip': '5.6.7.8' }), true)).toBe('5.6.7.8');
    expect(rateLimitKey(new Headers(), true)).toBe('all');
  });
});

describe('maintainer session', () => {
  const secret = 'a-long-test-secret-value';

  const fp = passwordFingerprint('correct horse');
  const id = 'AbCdEfGhIjKlMnOpQrStUvWx';

  it('accepts its own token until it expires', () => {
    const token = createSessionToken(secret, id, 1000, fp);
    expect(readSessionToken(token, secret, fp, 500)).toEqual({ id, expires: 1000 });
    expect(readSessionToken(token, secret, fp, 1001)).toBeNull();
  });

  it('rejects tampered or foreign tokens', () => {
    const token = createSessionToken(secret, id, 5000, fp);
    const [, expires, signature] = token.split('.');
    // A longer expiry, or another session id, breaks the signature.
    expect(readSessionToken(`${id}.${Number(expires) + 1}.${signature}`, secret, fp, 0)).toBeNull();
    expect(readSessionToken(`${'x'.repeat(24)}.${expires}.${signature}`, secret, fp, 0)).toBeNull();
    expect(readSessionToken(token, 'another-secret-value', fp, 0)).toBeNull();
    expect(readSessionToken(undefined, secret, fp)).toBeNull();
    expect(readSessionToken('garbage', secret, fp)).toBeNull();
    expect(readSessionToken('a.b.c.d', secret, fp)).toBeNull();
  });

  it('stops accepting tokens when the admin password changes', () => {
    const token = createSessionToken(secret, id, 5000, fp);
    expect(readSessionToken(token, secret, passwordFingerprint('new password'), 0)).toBeNull();
    expect(passwordFingerprint('correct horse')).toBe(fp);
    expect(fp).not.toContain('correct');
  });

  it('compares passwords and refuses when none is configured', () => {
    expect(passwordMatches('correct horse', 'correct horse')).toBe(true);
    expect(passwordMatches('wrong', 'correct horse')).toBe(false);
    expect(passwordMatches('', undefined)).toBe(false);
  });
});

describe('dashboard helpers', () => {
  it('parses a unified diff into rows', () => {
    const rows = parseDiff('--- a/x.js\t\n+++ b/x.js\t\n@@ -1,2 +1,2 @@\n keep\n-old\n+new\n');
    expect(rows.map((r) => r.kind)).toEqual(['file', 'hunk', 'ctx', 'del', 'add']);
    expect(rows[0]!.text).toBe('x.js');
  });

  it('lays out a diff as plain lines, not as a data table', () => {
    const html = renderToStaticMarkup(
      createElement(DiffView, { diff: '+++ b/x.js\n@@ -1 +1 @@\n-old\n+new\n', label: 'Change' }),
    );
    // A data table whose first row spans both columns reads as a fake caption (axe rule
    // table-fake-caption); the lines are meant to be read in order.
    expect(html).toContain('<table role="presentation">');
    expect(html).toContain('removed: </span>old');
  });

  it('links local and GitHub results, and nothing else', () => {
    expect(itemHref('local:issues/5')).toBe('/dashboard/github#item-5');
    expect(itemHref('https://github.com/a/b/issues/5')).toBe('https://github.com/a/b/issues/5');
    expect(itemHref('javascript:alert(1)')).toBeUndefined();
    expect(itemHref(undefined)).toBeUndefined();
  });
});

describe('content security policy', () => {
  it('allows only nonce-carrying scripts and no inline styles in production', async () => {
    const { contentSecurityPolicy } = await import('../proxy');
    const policy = contentSecurityPolicy('abc123', false);
    expect(policy).toContain("script-src 'self' 'nonce-abc123' 'strict-dynamic'");
    expect(policy).not.toContain('unsafe-eval');
    expect(policy).not.toContain('unsafe-inline');
    expect(policy).toContain("style-src-attr 'none'");
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("object-src 'none'");
    expect(contentSecurityPolicy('abc123', true)).toContain("'unsafe-eval'");
  });

  it('is not undermined by inline style attributes in the markup', () => {
    // style-src-attr 'none' would silently drop them, so none may be added.
    const root = path.join(import.meta.dirname, '..');
    const offenders: string[] = [];
    for (const dir of ['app', 'components']) {
      for (const file of fs.readdirSync(path.join(root, dir), { recursive: true }) as string[]) {
        if (!/\.tsx$/.test(file)) continue;
        if (/style=\{/.test(fs.readFileSync(path.join(root, dir, file), 'utf8'))) {
          offenders.push(`${dir}/${file}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
