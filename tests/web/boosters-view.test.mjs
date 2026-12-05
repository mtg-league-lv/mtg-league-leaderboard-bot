import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderBoosters, renderBuyConfirm, renderTopUpForm } from '../../web/ui/boosters-view.js';
import { PRODUCTS } from '../../web/lib/boosters.js';

function tile(html, id) {
  const m = html.match(new RegExp(`<button[^>]*data-product="${id}"[^>]*>[^]*?</button>`));
  assert.ok(m, `tile ${id} present`);
  return m[0];
}

test('empty: balance 0, five disabled tiles, add button', () => {
  const html = renderBoosters([]);
  assert.ok(html.includes('icons/boosters/booster.png'));
  assert.match(html, /booster-balance[^>]*>[\s\S]*?>0</);
  assert.equal((html.match(/class="booster-buy/g) || []).length, 5);
  for (const p of PRODUCTS) assert.ok(/class="booster-buy disabled"/.test(tile(html, p.id)));
  assert.ok(html.includes('id="booster-add"'));
  assert.ok(html.includes('Add League Booster'));
  assert.ok(!html.includes('×'));
});

test('tiles show price tags and a proportional fill', () => {
  const html = renderBoosters([{ delta: 1, kind: 'topup', reason: 'x', created_at: '1' }]);
  assert.ok(tile(html, 'draft').includes('3 LB'));
  assert.ok(tile(html, 'sealed').includes('6 LB'));
  assert.match(tile(html, 'draft'), /--fill:33%/); // 1 of 3 covered
  assert.match(tile(html, 'booster'), /--fill:100%/); // affordable → full colour
});

test('balance 5: affordable tiles show counts, others disabled', () => {
  const html = renderBoosters([{ delta: 5, kind: 'topup', reason: 'x', created_at: '2026-01-01' }]);
  assert.match(html, /booster-balance[^>]*>[\s\S]*?>5</);
  assert.ok(!/disabled/.test(tile(html, 'booster')) && tile(html, 'booster').includes('×5'));
  assert.ok(!/disabled/.test(tile(html, 'draft')) && tile(html, 'draft').includes('×1'));
  assert.ok(!/disabled/.test(tile(html, 'collector')) && tile(html, 'collector').includes('×1'));
  assert.ok(/class="booster-buy disabled"/.test(tile(html, 'sealed')));
  assert.ok(/class="booster-buy disabled"/.test(tile(html, 'bundle')));
});

test('history rows: labels, signed deltas, input order, hidden list', () => {
  const html = renderBoosters([
    { delta: -3, kind: 'purchase', product: 'draft', created_at: '3' },
    { delta: 1, kind: 'attendance', created_at: '2' },
    { delta: 5, kind: 'topup', reason: 'Prize <b>', created_at: '1' },
  ]);
  assert.ok(html.includes('id="booster-history-toggle"'));
  assert.match(html, /id="booster-history"[^>]*hidden/);
  const bought = html.indexOf('Bought Draft');
  const att = html.indexOf('Attended');
  const top = html.indexOf('Top up: Prize &lt;b&gt;');
  assert.ok(bought > -1 && att > bought && top > att);
  assert.ok(html.includes('−3'));
  assert.ok(html.includes('+1'));
  assert.ok(html.includes('+5'));
});

test('buy confirm names product and cost', () => {
  const html = renderBuyConfirm(PRODUCTS.find(p => p.id === 'draft'));
  assert.ok(html.includes('Draft'));
  assert.ok(html.includes('3'));
  assert.ok(html.includes('data-product="draft"'));
});

test('top-up form has amount and reason inputs', () => {
  const html = renderTopUpForm();
  assert.ok(html.includes('id="topup-amount"'));
  assert.ok(html.includes('id="topup-reason"'));
  assert.ok(html.includes('min="1"'));
});
