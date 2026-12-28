import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderLeaderboard, renderBreakdown, sortLeaderboard, computeMovements, eloBefore } from '../../web/ui/leaderboard-view.js';

test('renders ranked rows with names, initials, and preserves order', () => {
  const html = renderLeaderboard([
    { name: 'Ann Lee', points: 9, events: 3 },
    { name: 'Bob', points: 3, events: 1 },
  ]);
  assert.match(html, /Ann Lee/);
  assert.match(html, /AL/);
  assert.match(html, />1</);
  assert.ok(html.indexOf('Ann Lee') < html.indexOf('Bob'));
});

test('shows an empty state when there are no rows', () => {
  assert.match(renderLeaderboard([]), /No results/);
});

test('wraps the player name in a truncatable element', () => {
  const html = renderLeaderboard([{ name: 'Vladislavs L', points: 9, events: 2, breakdown: [] }]);
  // The name is a profile link that keeps the truncatable `.pname` class.
  assert.match(html, /class="player-link pname" href="#player\/Vladislavs%20L">Vladislavs L<\/a>/);
});

test('sortable headers carry a short label for narrow screens', () => {
  const html = renderLeaderboard([{ name: 'Ann', points: 9, events: 2, breakdown: [] }]);
  // full labels remain for wide screens
  assert.match(html, /Events/);
  assert.match(html, /Pts\/Event/);
  // short variants exist for the mobile media query to swap in
  assert.match(html, /class="hd-short">Ev</);
  assert.match(html, /class="hd-short">Pts</);
  assert.match(html, /class="hd-short">P\/E</);
});

test('renderLeaderboard adds one breakdown button per row', () => {
  const html = renderLeaderboard([
    { name: 'Ann Lee', points: 9, events: 1, breakdown: [] },
    { name: 'Bob', points: 3, events: 1, breakdown: [] },
  ]);
  assert.equal((html.match(/class="why"/g) || []).length, 2);
  assert.match(html, /data-index="0"/);
  assert.match(html, /data-index="1"/);
});

test('shows a Points/Events column formatted to one decimal', () => {
  const html = renderLeaderboard([
    { name: 'Ann', points: 9, events: 2, breakdown: [] },
    { name: 'Bob', points: 3, events: 3, breakdown: [] },
  ]);
  assert.match(html, /Pts\/Event/);
  assert.match(html, />4\.5</); // 9 / 2
  assert.match(html, />1\.0</); // 3 / 3
});

test('renders sortable headers for events, points and pts/event', () => {
  const html = renderLeaderboard([{ name: 'Ann', points: 9, events: 2, breakdown: [] }]);
  assert.match(html, /data-sort="events"/);
  assert.match(html, /data-sort="points"/);
  assert.match(html, /data-sort="ppe"/);
});

test('marks points as the active descending sort by default', () => {
  const html = renderLeaderboard([{ name: 'Ann', points: 9, events: 2, breakdown: [] }]);
  assert.match(html, /data-sort="points"[^>]*aria-sort="descending"/);
  assert.match(html, /data-sort="events"[^>]*aria-sort="none"/);
});

test('reflects the given sort state on the header', () => {
  const html = renderLeaderboard(
    [{ name: 'Ann', points: 9, events: 2, breakdown: [] }],
    { col: 'ppe', dir: 'asc' },
  );
  assert.match(html, /data-sort="ppe"[^>]*aria-sort="ascending"/);
  assert.match(html, /data-sort="points"[^>]*aria-sort="none"/);
});

test('sortLeaderboard orders by a column and direction, name as tiebreak', () => {
  const rows = [
    { name: 'Ann', points: 9, events: 3 }, // ppe 3.0
    { name: 'Bob', points: 8, events: 2 }, // ppe 4.0
    { name: 'Cy', points: 8, events: 4 },  // ppe 2.0
  ];
  const byPpeDesc = sortLeaderboard(rows, { col: 'ppe', dir: 'desc' }).map(r => r.name);
  assert.deepEqual(byPpeDesc, ['Bob', 'Ann', 'Cy']);
  const byEventsAsc = sortLeaderboard(rows, { col: 'events', dir: 'asc' }).map(r => r.name);
  assert.deepEqual(byEventsAsc, ['Bob', 'Ann', 'Cy']);
  const byPointsDesc = sortLeaderboard(rows, { col: 'points', dir: 'desc' }).map(r => r.name);
  assert.deepEqual(byPointsDesc, ['Ann', 'Bob', 'Cy']); // Bob before Cy by name
});

test('sortLeaderboard sorts by elo desc, breaking ties by pts/event then name', () => {
  const rows = [
    { name: 'Ann', points: 9, events: 3, elo: 650 }, // ppe 3.0
    { name: 'Bob', points: 8, events: 2, elo: 650 }, // ppe 4.0
    { name: 'Cy',  points: 6, events: 2, elo: 575 },
  ];
  assert.deepEqual(
    sortLeaderboard(rows, { col: 'elo', dir: 'desc' }).map(r => r.name),
    ['Bob', 'Ann', 'Cy'], // 650s first, Bob ahead by ppe; then Cy
  );
});

test('sortLeaderboard sinks null eloScores to the bottom on a desc sort', () => {
  const rows = [
    { name: 'Ann', points: 3, events: 1, elo: null },
    { name: 'Bob', points: 3, events: 1, elo: 500 },
  ];
  assert.deepEqual(
    sortLeaderboard(rows, { col: 'elo', dir: 'desc' }).map(r => r.name),
    ['Bob', 'Ann'],
  );
});

test('sortLeaderboard does not mutate the input array', () => {
  const rows = [{ name: 'Ann', points: 3, events: 3 }, { name: 'Bob', points: 9, events: 3 }];
  sortLeaderboard(rows, { col: 'points', dir: 'desc' });
  assert.equal(rows[0].name, 'Ann');
});

test('computeMovements derives up, down, same and NEW from sorted positions', () => {
  const current = [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }];
  const previous = [{ name: 'B' }, { name: 'A' }, { name: 'C' }]; // B=1, A=2, C=3; D absent
  const m = computeMovements(current, previous, true);
  assert.deepEqual(m.get('A'), { type: 'up', by: 1 });   // 2 -> 1
  assert.deepEqual(m.get('B'), { type: 'down', by: 1 });  // 1 -> 2
  assert.deepEqual(m.get('C'), { type: 'same', by: 0 });  // 3 -> 3
  assert.deepEqual(m.get('D'), { type: 'new', by: 0 });
});

test('computeMovements returns an empty map when there is no previous board', () => {
  const m = computeMovements([{ name: 'A' }], [], false);
  assert.equal(m.size, 0);
});

test('renders the movement column: green up, red down, NEW, and blank', () => {
  const rows = [
    { name: 'A', points: 9, events: 2, breakdown: [] },
    { name: 'B', points: 8, events: 2, breakdown: [] },
    { name: 'C', points: 6, events: 2, breakdown: [] },
    { name: 'D', points: 3, events: 1, breakdown: [] },
  ];
  const moves = new Map([
    ['A', { type: 'up', by: 2 }],
    ['B', { type: 'down', by: 1 }],
    ['C', { type: 'same', by: 0 }],
    ['D', { type: 'new', by: 0 }],
  ]);
  const html = renderLeaderboard(rows, { col: 'points', dir: 'desc' }, moves);
  assert.match(html, /class="[^"]*move up[^"]*">▲ <b>2<\/b>/);
  assert.match(html, /class="[^"]*move down[^"]*">▼ <b>1<\/b>/);
  assert.match(html, /class="[^"]*move new[^"]*">NEW</);
  // 'same' renders an empty movement cell — no arrow, no number.
  assert.match(html, /class="num move"><\/div>/);
});

test('movement cells are blank when no movement data is supplied', () => {
  const html = renderLeaderboard(
    [{ name: 'A', points: 9, events: 2, breakdown: [] }],
    { col: 'points', dir: 'desc' },
  );
  assert.ok(!html.includes('move up'));
  assert.ok(!html.includes('move down'));
  assert.ok(!html.includes('NEW'));
  assert.match(html, /class="num move"><\/div>/);
});

const eloRows = [
  { name: 'Ann', points: 27, events: 3, elo: 650, breakdown: [] },
  { name: 'Bob', points: 9,  events: 3, elo: null, breakdown: [] },
];

test('elo variant shows an eloScore column instead of Points', () => {
  const html = renderLeaderboard(eloRows, { col: 'elo', dir: 'desc' }, new Map(), null, { variant: 'elo' });
  assert.match(html, /data-sort="elo"/);
  assert.match(html, /eloScore/);
  assert.ok(!html.includes('data-sort="points"'));
  assert.match(html, /Pts\/Event/);
  assert.match(html, />650</);        // rating shown
  assert.match(html, />–</);          // null rating as en dash
});

test('elo variant keeps one breakdown button per row, on the pts/event cell', () => {
  const html = renderLeaderboard(eloRows, { col: 'elo', dir: 'desc' }, new Map(), null, { variant: 'elo' });
  assert.equal((html.match(/class="why"/g) || []).length, 2);
});

test('elo variant adds an eloScore history "?" after the rating, only with history', () => {
  const rows = [
    { name: 'Ann', points: 27, events: 3, elo: 650, breakdown: [], hasHistory: true },
    { name: 'Bob', points: 9, events: 3, elo: 575, breakdown: [], hasHistory: false },
  ];
  const html = renderLeaderboard(rows, { col: 'elo', dir: 'desc' }, new Map(), null, { variant: 'elo' });
  // Exactly one eloScore-history button — for Ann, who has history.
  assert.equal((html.match(/class="why elo-why"/g) || []).length, 1);
  assert.match(html, /class="why elo-why" data-index="0" aria-label="eloScore history for Ann"/);
  // It rides in the eloScore cell, right after the rating value.
  assert.match(html, /<div class="num strong">650<button class="why elo-why"/);
});

test('points variant never renders an eloScore history button', () => {
  const html = renderLeaderboard([
    { name: 'Ann', points: 9, events: 2, breakdown: [], hasHistory: true },
  ]);
  assert.ok(!html.includes('elo-why'));
});

test('points variant is unchanged when no options are passed', () => {
  const html = renderLeaderboard([{ name: 'Ann', points: 9, events: 2, breakdown: [] }]);
  assert.match(html, /data-sort="points"/);
  assert.ok(!html.includes('data-sort="elo"'));
});

test('eloBefore subtracts the latest-day changes from the current rating', () => {
  const history = [
    { date: '2026-12-07', change: 75 },
    { date: '2026-12-07', change: -25 },
    { date: '2026-11-30', change: 50 },
  ];
  assert.equal(eloBefore(650, history, '2026-12-07'), 600); // 650 - (75 - 25)
});

test('eloBefore returns current rating when there are no latest-day changes', () => {
  assert.equal(eloBefore(500, [{ date: '2026-11-30', change: 25 }], '2026-12-07'), 500);
  assert.equal(eloBefore(500, undefined, '2026-12-07'), 500);
});

test('eloBefore is null when the current rating is null', () => {
  assert.equal(eloBefore(null, [], '2026-12-07'), null);
});

test('renderBreakdown lists tournaments, items, subtotals and total', () => {
  const row = { name: 'Ann', points: 9, events: 1, breakdown: [
    { tournament: 'Showdown', date: '2026-07-10', items: [
      { label: '1st place', points: 3 },
      { label: '2 wins (×2)', points: 4 },
      { label: 'attendance', points: 1 },
    ], subtotal: 8 },
    { tournament: 'Store', date: '2026-08-01', items: [{ label: 'attendance', points: 1 }], subtotal: 1 },
  ] };
  const html = renderBreakdown(row);
  assert.match(html, /Ann — 9 pts/);
  assert.match(html, /Showdown · 2026-07-10/);
  assert.match(html, /1st place/);
  assert.match(html, /\+4/);
  assert.match(html, /Store · 2026-08-01/);
  assert.match(html, /Total/);
});

test('renderLeaderboard highlights the viewer row with the me class', () => {
  const rows = [
    { name: 'Ann', events: 1, points: 3, breakdown: [] },
    { name: 'Bob', events: 1, points: 1, breakdown: [] },
  ];
  const html = renderLeaderboard(rows, { col: 'points', dir: 'desc' }, new Map(), 'Bob');
  assert.equal(html.split('class="row me"').length - 1, 1); // exactly one highlighted row
  assert.ok(html.includes('Bob'));
});

test('renderLeaderboard adds no highlight when highlightName is null', () => {
  const rows = [{ name: 'Ann', events: 1, points: 3, breakdown: [] }];
  const html = renderLeaderboard(rows, { col: 'points', dir: 'desc' }, new Map(), null);
  assert.ok(!html.includes('class="row me"'));
});
