// SPDX-License-Identifier: MPL-2.0
//
// GET /health: 200 when the database answers, 503 (and no details) when it does not.

import { describe, expect, it, vi } from 'vitest';
import { memoryDb } from '../../../packages/core/test/helpers';

const state: { fail: boolean } = { fail: false };
const db = memoryDb();
vi.mock('@/lib/server', () => ({
  getDb: async () => {
    if (state.fail) throw new Error('SQLITE_CANTOPEN: unable to open database file');
    return db;
  },
}));

const { GET } = await import('../app/health/route');

describe('GET /health', () => {
  it('answers 200 when the database can be read', async () => {
    state.fail = false;
    const response = await GET();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers 503 without the reason when it cannot', async () => {
    state.fail = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await GET();
    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).toBe('{"status":"unavailable"}');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});
