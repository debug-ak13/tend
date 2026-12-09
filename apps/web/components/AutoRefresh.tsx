// SPDX-License-Identifier: MPL-2.0
'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** While Tend is still working (triage or running actions), reload the data every few seconds. */
export function AutoRefresh({ active, seconds = 4 }: { active: boolean; seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [active, seconds, router]);
  return active ? (
    <p className="muted small" role="status">
      Tend is working on this. The page updates by itself.
    </p>
  ) : null;
}
