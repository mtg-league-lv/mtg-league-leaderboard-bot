import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCTS, balanceOf, affordability, boosterTarget } from '../../web/lib/boosters.js';

test('balanceOf sums deltas', () => {
  assert.equal(balanceOf([]), 0);
  assert.equal(balanceOf([{ delta: 1 }, { delta: 10 }, { delta: -3 }]), 8);
});

test('PRODUCTS are ordered with expected costs and icons', () => {
  assert.deepEqual(PRODUCTS.map(p => p.id), ['booster', 'draft', 'collector', 'sealed', 'bundle', 'boosterBox']);
  assert.deepEqual(PRODUCTS.map(p => p.cost), [1, 3, 5, 6, 9, 30]);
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
    assert.equal(r.progress, 0);
  }
});

test('affordability progress is the share of cost covered (1 once affordable)', () => {
  const by = Object.fromEntries(affordability(1).map(x => [x.id, x]));
  assert.equal(by.booster.progress, 1); // 1 >= cost 1
  assert.ok(Math.abs(by.draft.progress - 1 / 3) < 1e-9); // 1 of 3
  assert.ok(Math.abs(by.collector.progress - 1 / 5) < 1e-9); // 1 of 5
  assert.equal(affordability(6).find(x => x.id === 'bundle').progress, 6 / 9);
});

const viewer = {
  associatedName: 'Ann', playerKey: 'ann',
  playerKeys: new Map([['Ann', 'ann'], ['Annie', 'ann'], ['Bob', 'bob']]),
};

test('boosterTarget: own profile', () => {
  assert.deepEqual(boosterTarget('Ann', viewer), { mode: 'own', key: 'ann' });
});

test('boosterTarget: another player is view-only, under their own key', () => {
  assert.deepEqual(boosterTarget('Bob', viewer), { mode: 'other', key: 'bob' });
});

test('boosterTarget: nothing for unlinked viewers, unknown names or own aliases', () => {
  const none = { mode: 'none', key: null };
  assert.deepEqual(boosterTarget('Bob', { ...viewer, associatedName: null, playerKey: null }), none);
  assert.deepEqual(boosterTarget('Nobody', viewer), none);
  assert.deepEqual(boosterTarget('Annie', viewer), none);
});
