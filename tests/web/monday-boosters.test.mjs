import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampMondayBoosters,
  MONDAY_BOOSTERS_DEFAULT,
  MONDAY_BOOSTERS_MIN,
  MONDAY_BOOSTERS_MAX,
} from '../../web/lib/monday-boosters.js';

test('default is 1, range is 0–2', () => {
  assert.equal(MONDAY_BOOSTERS_DEFAULT, 1);
  assert.equal(MONDAY_BOOSTERS_MIN, 0);
  assert.equal(MONDAY_BOOSTERS_MAX, 2);
});

test('clamp keeps valid values', () => {
  assert.equal(clampMondayBoosters(0), 0);
  assert.equal(clampMondayBoosters(1), 1);
  assert.equal(clampMondayBoosters(2), 2);
  assert.equal(clampMondayBoosters('2'), 2);
});

test('clamp bounds out-of-range values', () => {
  assert.equal(clampMondayBoosters(-1), 0);
  assert.equal(clampMondayBoosters(5), 2);
  assert.equal(clampMondayBoosters(1.4), 1);
  assert.equal(clampMondayBoosters(1.6), 2);
});

test('clamp falls back to the default for junk', () => {
  assert.equal(clampMondayBoosters(null), 1);
  assert.equal(clampMondayBoosters(undefined), 1);
  assert.equal(clampMondayBoosters('nope'), 1);
  assert.equal(clampMondayBoosters(NaN), 1);
});
