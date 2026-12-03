import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS, balanceOf, affordability } from '../../web/lib/boosters.js';

test('balanceOf sums deltas', () => {
  assert.equal(balanceOf([]), 0);
  assert.equal(balanceOf([{ delta: 1 }, { delta: 10 }, { delta: -3 }]), 8);
});

test('PRODUCTS are ordered with expected costs and icons', () => {
  assert.deepEqual(PRODUCTS.map(p => p.id), ['booster', 'draft', 'collector', 'sealed', 'bundle']);
  assert.deepEqual(PRODUCTS.map(p => p.cost), [1, 3, 5, 6, 9]);
  assert.equal(PRODUCTS[2].icon, 'icons/boosters/collector.png');
});

test('affordability(5) respects the cost==balance boundary', () => {
  const r = affordability(5);
  const by = Object.fromEntries(r.map(x => [x.id, x]));
  assert.equal(by.booster.count, 5);
  assert.equal(by.booster.affordable, true);
  assert.equal(by.draft.count, 1);
  assert.equal(by.draft.affordable, true);
  assert.equal(by.collector.count, 1);
  assert.equal(by.collector.affordable, true);
  assert.equal(by.sealed.count, 0);
  assert.equal(by.sealed.affordable, false);
  assert.equal(by.bundle.count, 0);
  assert.equal(by.bundle.affordable, false);
});

test('affordability(0) affords nothing', () => {
  for (const r of affordability(0)) {
    assert.equal(r.affordable, false);
    assert.equal(r.count, 0);
  }
});
