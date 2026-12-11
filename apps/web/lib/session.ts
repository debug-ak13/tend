// SPDX-License-Identifier: MPL-2.0
//
// A deliberately simple maintainer session: one admin password from the environment, and a
// signed cookie that expires after 12 hours. No user accounts.
//
// The cookie is `<session id>.<expiry>.<signature>`. It is accepted only when:
// - the signature matches, using TEND_SESSION_SECRET and a fingerprint of the current admin
//   password, so changing the password ends every session;
// - it has not expired;
// - the session id is still open in the database, so signing out ends it at once
//   (checked in lib/auth.ts).

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const SESSION_COOKIE = 'tend_session';
export const SESSION_HOURS = 12;

// Kept on globalThis, not in a module variable: Next.js may load this module more than once
// (for example once for server actions and once for pages), and every copy must sign with
// the same secret.
const globalForSession = globalThis as unknown as { tendFallbackSecret?: string };

/**
 * The secret that signs session cookies. Without TEND_SESSION_SECRET a random one is made
 * per process, which is safe but logs everyone out when the server restarts.
 */
export function sessionSecret(env: NodeJS.ProcessEnv = process.env): string {
  if (env.TEND_SESSION_SECRET && env.TEND_SESSION_SECRET.length >= 16) {
    return env.TEND_SESSION_SECRET;
  }
  globalForSession.tendFallbackSecret ??= randomBytes(32).toString('hex');
  return globalForSession.tendFallbackSecret;
}

const fingerprints = new Map<string, string>();

/**
 * A one-way fingerprint of the admin password, mixed into every signature. It uses scrypt,
 * a deliberately slow hash, so that someone who has a cookie and the signing secret still
 * cannot quickly guess the password from it. The result is kept per process, so the cost is
 * paid once, not on every request.
 */
export function passwordFingerprint(password: string | undefined): string {
  const key = password ?? '';
  let value = fingerprints.get(key);
  if (!value) {
    value = scryptSync(key, 'tend-session-fingerprint', 16).toString('base64url');
    fingerprints.clear(); // only the current password matters
    fingerprints.set(key, value);
  }
  return value;
}

const sign = (value: string, secret: string) =>
  createHmac('sha256', secret).update(value).digest('base64url');

const signed = (id: string, expires: string, fingerprint: string) =>
  `maintainer.${id}.${expires}.${fingerprint}`;

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface SessionClaims {
  id: string;
  expires: number;
}

export function sessionExpiry(now = Date.now()): number {
  return now + SESSION_HOURS * 3600_000;
}

export function createSessionToken(
  secret: string,
  id: string,
  expires: number,
  fingerprint: string,
): string {
  return `${id}.${expires}.${sign(signed(id, String(expires), fingerprint), secret)}`;
}

/** The session a cookie claims, if its signature and expiry are valid; otherwise null. */
export function readSessionToken(
  token: string | undefined,
  secret: string,
  fingerprint: string,
  now = Date.now(),
): SessionClaims | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [id, expires, signature] = parts as [string, string, string];
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(id) || !/^\d{1,15}$/.test(expires)) return null;
  if (Number(expires) < now) return null;
  if (!safeEqual(signature, sign(signed(id, expires, fingerprint), secret))) return null;
  return { id, expires: Number(expires) };
}

/** Compare a submitted password with the configured one, in constant time. */
export function passwordMatches(submitted: string, configured: string | undefined): boolean {
  if (!configured) return false;
  // Hash both so the comparison does not leak the password length.
  const a = createHash('sha256').update(submitted).digest();
  const b = createHash('sha256').update(configured).digest();
  return timingSafeEqual(a, b);
}
