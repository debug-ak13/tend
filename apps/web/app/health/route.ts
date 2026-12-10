// SPDX-License-Identifier: MPL-2.0
//
// Health check for containers and uptime monitors: answers 200 when the web app can read its
// database, 503 otherwise. It says nothing else, so it is safe to leave public.

import { getDb } from '@/lib/server';

export async function GET(): Promise<Response> {
  try {
    (await getDb()).prepare('SELECT 1').get();
    return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    // The reason goes to the server log only, not to whoever asked.
    console.error('[tend-web] health check failed:', (err as Error).message);
    return Response.json(
      { status: 'unavailable' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
