// SPDX-License-Identifier: MPL-2.0
//
// A deliberately simple maintainer session for the MVP: one admin password from the
// environment, and a signed cookie that expires after 12 hours. No user accounts.

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'tend_session';
export const SESSION_HOURS = 12;

let fallbackSecret: string | undefined;

/**
 * The secret that signs session cookies. Without TEND_SESSION_SECRET a random one is made
 * per process, which is safe but logs everyone out when the server restarts.
 */
export function sessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  if (env.TEND_SESSION_SECRET && env.TEND_SESSION_SECRET.length >= 16) {
    return env.TEND_SESSION_SECRET;
  }
  fallbackSecret ??= randomBytes(32).toString('hex');
  return fallbackSecret;
}

const sign = (value: string, secret: string) =>
  createHmac('sha256', secret).update(value).digest('base64url');

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function createSessionToken(secret: string, now = Date.now()): string {
  const expires = String(now + SESSION_HOURS * 3600_000);
  return `${expires}.${sign(`maintainer.${expires}`, secret)}`;
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  now = Date.now(),
): boolean {
  if (!token) return false;
  const [expires, signature] = token.split('.');
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  if (Number(expires) < now) return false;
  return safeEqual(signature, sign(`maintainer.${expires}`, secret));
}

/** Compare a submitted password with the configured one, in constant time. */
export function passwordMatches(submitted: string, configured: string | undefined): boolean {
  if (!configured) return false;
  // Hash both so the comparison does not leak the password length.
  const a = createHash('sha256').update(submitted).digest();
  const b = createHash('sha256').update(configured).digest();
  return timingSafeEqual(a, b);
}
