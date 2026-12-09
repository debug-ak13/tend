// SPDX-License-Identifier: MPL-2.0
export function Time({ iso }: { iso: string }) {
  const date = new Date(iso);
  const text = date.toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
  return <time dateTime={iso}>{text}</time>;
}
