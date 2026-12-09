// SPDX-License-Identifier: MPL-2.0
//
// Checks for the public report form. Kept free of Next.js imports so it can be tested.

export const MAX_TEXT = 5000;
export const MIN_TEXT = 10;

export interface ReportFormResult {
  ok: boolean;
  errors: { text?: string; name?: string; contact?: string; form?: string };
  values: { text: string; name: string; contact: string };
}

const field = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === 'string' ? value.trim() : '';
};

export function parseReportForm(data: FormData): ReportFormResult {
  const values = {
    text: field(data, 'text'),
    name: field(data, 'name'),
    contact: field(data, 'contact'),
  };
  const errors: ReportFormResult['errors'] = {};
  if (values.text.length < MIN_TEXT) {
    errors.text = `Please describe the problem in at least ${MIN_TEXT} characters.`;
  } else if (values.text.length > MAX_TEXT) {
    errors.text = `Please keep the description under ${MAX_TEXT} characters.`;
  }
  if (values.name.length > 100) errors.name = 'Please keep your name under 100 characters.';
  if (values.contact.length > 200) errors.contact = 'Please keep this under 200 characters.';
  return { ok: Object.keys(errors).length === 0, errors, values };
}

/** Bots fill in every field, including the hidden one people never see. */
export function looksLikeBot(data: FormData): boolean {
  return field(data, 'website') !== '';
}

/** A small in-memory limit per client: enough to stop casual flooding of a small server. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  allow(key: string, now = Date.now()): boolean {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    // Delete and re-insert so the Map's insertion order is least-recently-used first.
    this.hits.delete(key);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(now);
    this.hits.set(key, recent);
    // Evict the least recently used keys. Never clear the whole map: that would let
    // anyone reset every limit by sending requests from many different keys.
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) break;
      this.hits.delete(oldest);
    }
    return true;
  }
}

/**
 * Which key to rate-limit a request by.
 *
 * Forwarding headers are written by the client unless a reverse proxy you control
 * overwrites them, so they are only read when TEND_TRUST_PROXY=true. Even then we take
 * the right-most X-Forwarded-For entry: the one your own proxy appended. Without a
 * trusted proxy every request shares one key, so limits apply to the whole server.
 */
export function rateLimitKey(
  headers: { get(name: string): string | null },
  trustProxy: boolean,
): string {
  if (!trustProxy) return 'all';
  const forwarded = headers
    .get('x-forwarded-for')
    ?.split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  return forwarded?.at(-1) || headers.get('x-real-ip')?.trim() || 'all';
}
