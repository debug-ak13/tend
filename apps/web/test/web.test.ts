// SPDX-License-Identifier: MPL-2.0
import { describe, expect, it } from 'vitest';
import { parseDiff } from '../components/DiffView';
import { itemHref } from '../lib/links';
import { looksLikeBot, parseReportForm, RateLimiter } from '../lib/report-form';
import { createSessionToken, passwordMatches, verifySessionToken } from '../lib/session';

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
});

describe('maintainer session', () => {
  const secret = 'a-long-test-secret-value';

  it('accepts its own token until it expires', () => {
    const token = createSessionToken(secret, 0);
    expect(verifySessionToken(token, secret, 1000)).toBe(true);
    expect(verifySessionToken(token, secret, 13 * 3600_000)).toBe(false);
  });

  it('rejects tampered or foreign tokens', () => {
    const token = createSessionToken(secret, 0);
    const [expires, signature] = token.split('.');
    expect(verifySessionToken(`${Number(expires) + 1}.${signature}`, secret, 0)).toBe(false);
    expect(verifySessionToken(token, 'another-secret-value', 0)).toBe(false);
    expect(verifySessionToken(undefined, secret)).toBe(false);
    expect(verifySessionToken('garbage', secret)).toBe(false);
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

  it('links local and GitHub results, and nothing else', () => {
    expect(itemHref('local:issues/5')).toBe('/dashboard/github#item-5');
    expect(itemHref('https://github.com/a/b/issues/5')).toBe('https://github.com/a/b/issues/5');
    expect(itemHref('javascript:alert(1)')).toBeUndefined();
    expect(itemHref(undefined)).toBeUndefined();
  });
});
