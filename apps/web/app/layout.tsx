// SPDX-License-Identifier: MPL-2.0
import type { Metadata } from 'next';
import { connection } from 'next/server';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Tend', template: '%s · Tend' },
  description: 'Report a problem to the maintainers of this project.',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Render every page per request, so each gets its own Content-Security-Policy nonce
  // (see proxy.ts). Tend's pages show live data anyway.
  await connection();
  return (
    <html lang="en">
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
