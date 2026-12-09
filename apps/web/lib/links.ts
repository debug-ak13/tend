// SPDX-License-Identifier: MPL-2.0

/** Turn a result URL from an executed action into a link the dashboard can open safely. */
export function itemHref(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const local = /^local:(issues|pull)\/(\d+)$/.exec(url);
  if (local) return `/dashboard/github#item-${local[2]}`;
  return /^https:\/\/github\.com\//.test(url) ? url : undefined;
}
