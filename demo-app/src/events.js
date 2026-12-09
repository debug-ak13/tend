// SPDX-License-Identifier: MPL-2.0
//
// Event list logic for the neighbourhood events board.
// Dates are stored the way the volunteers type them: DD/MM/YYYY.

/** Turn "DD/MM/YYYY" into a Date at local midnight. */
export function parseDate(text) {
  const [day, month, year] = text.split('/').map(Number);
  return new Date(year, month - 1, day);
}

/** Show a date as "Tue 3 Feb 2027" in the given locale. */
export function formatDate(text, locale = 'en-GB') {
  return parseDate(text).toLocaleDateString(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Events in date order, soonest first. */
export function sortByDate(events) {
  return [...events].sort((a, b) => a.date.localeCompare(b.date));
}

/** Events that have not happened yet, including today's. */
export function upcoming(events, now = new Date()) {
  return events.filter((event) => parseDate(event.date) > now);
}

/** Events whose title or place contains the search text. */
export function search(events, query) {
  const q = query.trim();
  if (q === '') return events;
  return events.filter((event) => event.title.includes(q) || event.place.includes(q));
}
