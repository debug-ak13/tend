// SPDX-License-Identifier: MPL-2.0
//
// Three of these tests fail on purpose: they show the planted bugs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseDate, search, sortByDate, upcoming } from '../src/events.js';

const events = [
  { title: 'Λαϊκή Αγορά', place: 'Πλατεία Κυψέλης', date: '03/02/2027' },
  { title: 'Book swap', place: 'Library', date: '20/01/2027' },
  { title: 'Park clean-up', place: 'Pedion Areos', date: '15/01/2027' },
];

test('parseDate reads DD/MM/YYYY', () => {
  assert.equal(parseDate('03/02/2027').getMonth(), 1);
  assert.equal(parseDate('03/02/2027').getDate(), 3);
});

test('search with an empty query returns everything', () => {
  assert.equal(search(events, '  ').length, 3);
});

test('sortByDate puts the soonest event first (bug 1)', () => {
  assert.deepEqual(
    sortByDate(events).map((e) => e.date),
    ['15/01/2027', '20/01/2027', '03/02/2027'],
  );
});

test("upcoming keeps today's events (bug 2)", () => {
  const afternoon = new Date(2027, 0, 20, 15, 0);
  assert.deepEqual(
    upcoming(events, afternoon).map((e) => e.title),
    ['Λαϊκή Αγορά', 'Book swap'],
  );
});

test('search ignores case and Greek accents (bug 3)', () => {
  assert.equal(search(events, 'αγορα').length, 1);
  assert.equal(search(events, 'BOOK').length, 1);
});
