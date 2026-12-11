// SPDX-License-Identifier: MPL-2.0
import path from 'node:path';
import type { NextConfig } from 'next';

const repoRoot = path.resolve(import.meta.dirname, '../..');

const nextConfig: NextConfig = {
  // The SQLite driver is a native module; load it from node_modules at run time.
  serverExternalPackages: ['better-sqlite3'],
  turbopack: { root: repoRoot },
  outputFileTracingRoot: repoRoot,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'same-origin' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
          },
          // Content-Security-Policy is set per request in proxy.ts, because it needs a nonce.
        ],
      },
    ];
  },
};

export default nextConfig;
