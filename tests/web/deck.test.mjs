import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeColours, isWithinDays, titleCase } from '../../web/lib/deck.js';

test('normalizeColours canonicalizes to WUBRG order and de-dupes', () => {
  assert.equal(normalizeColours('rw'), 'WR');
  assert.equal(normalizeColours('gubrw'), 'WUBRG');
  assert.equal(normalizeColours(['U', 'u', 'R']), 'UR');
});

test('normalizeColours strips invalid letters and is case-insensitive', () => {
  assert.equal(normalizeColours('Ux!zR'), 'UR');
  assert.equal(normalizeColours(''), '');
  assert.equal(normalizeColours(null), '');
});

test('isWithinDays is true before the deadline and false on/after it', () => {
  const evt = '2026-09-14';
  assert.equal(isWithinDays(evt, new Date('2026-09-20T23:00:00Z'), 7), true);  // day 6
  assert.equal(isWithinDays(evt, new Date('2026-09-21T00:00:00Z'), 7), false); // day 7
  assert.equal(isWithinDays(evt, new Date('2026-09-14T12:00:00Z'), 7), true);  // same day
});

test('titleCase capitalizes the first letter of every word', () => {
  assert.equal(titleCase('mono blue flash'), 'Mono Blue Flash');
  assert.equal(titleCase('izzet prowess'), 'Izzet Prowess');
  assert.equal(titleCase('5c resonating loot'), '5c Resonating Loot');
  assert.equal(titleCase('Golgari Life Gain'), 'Golgari Life Gain');
  assert.equal(titleCase(''), '');
  assert.equal(titleCase(null), '');
});

test('cleanDeckName trims and collapses whitespace', async () => {
  const { cleanDeckName } = await import('../../web/lib/deck.js');
  assert.equal(cleanDeckName('  Mono   Green\tLandfall \n'), 'Mono Green Landfall');
});

test('cleanDeckName rejects empty, non-string, too long and angle brackets', async () => {
  const { cleanDeckName, DECK_NAME_MAX } = await import('../../web/lib/deck.js');
  assert.equal(cleanDeckName('   '), null);
  assert.equal(cleanDeckName(undefined), null);
  assert.equal(cleanDeckName(42), null);
  assert.equal(cleanDeckName('x'.repeat(DECK_NAME_MAX + 1)), null);
  assert.equal(cleanDeckName('x'.repeat(DECK_NAME_MAX)), 'x'.repeat(DECK_NAME_MAX));
  assert.equal(cleanDeckName('<script>'), null);
});
