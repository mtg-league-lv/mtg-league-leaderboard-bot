import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadBoosterTransactions } from '../../web/lib/booster-data.js';
import { addBoosters, buyProduct } from '../../web/lib/booster-actions.js';

// Fake client mirroring the supabase-js chain: from().select().order() and
// from().insert(), each resolving to { data, error }.
class FakeBuilder {
  constructor(client, table) { this.client = client; this.table = table; }
  select() { return this; }
  order(col, opts) {
    this.client.orders.push([col, opts]);
    return this;
  }
  then(resolve, reject) {
    return Promise.resolve({ data: this.client.data, error: this.client.error }).then(resolve, reject);
  }
  async insert(rows) {
    this.client.inserts.push({ table: this.table, rows });
    return { data: null, error: this.client.error };
  }
}
class FakeClient {
  constructor({ data = [], error = null } = {}) {
    this.data = data; this.error = error; this.orders = []; this.inserts = [];
  }
  from(table) { return new FakeBuilder(this, table); }
}

test('loadBoosterTransactions returns rows ordered by created_at descending', async () => {
  const rows = [{ delta: 1, kind: 'topup' }];
  const client = new FakeClient({ data: rows });
  const got = await loadBoosterTransactions(client);
  assert.deepEqual(got, rows);
  assert.deepEqual(client.orders, [['created_at', { ascending: false }]]);
});

test('loadBoosterTransactions returns [] when data is null', async () => {
  const client = new FakeClient({ data: null });
  assert.deepEqual(await loadBoosterTransactions(client), []);
});

test('loadBoosterTransactions throws on a query error', async () => {
  const client = new FakeClient({ data: null, error: new Error('boom') });
  await assert.rejects(() => loadBoosterTransactions(client), /boom/);
});

test('addBoosters inserts a topup row with the player key', async () => {
  const client = new FakeClient();
  await addBoosters(client, 'ann', 10, 'birthday');
  assert.equal(client.inserts[0].table, 'booster_transactions');
  assert.deepEqual(client.inserts[0].rows, { player_key: 'ann', delta: 10, kind: 'topup', reason: 'birthday' });
});

test('buyProduct inserts a negative purchase row', async () => {
  const client = new FakeClient();
  await buyProduct(client, 'ann', 'draft');
  assert.deepEqual(client.inserts[0].rows, { player_key: 'ann', delta: -3, kind: 'purchase', product: 'draft' });
});

test('buyProduct rejects an unknown product', async () => {
  const client = new FakeClient();
  await assert.rejects(() => buyProduct(client, 'ann', 'nope'), /unknown product/i);
  assert.equal(client.inserts.length, 0);
});

test('an insert error makes addBoosters reject', async () => {
  const client = new FakeClient({ error: new Error('denied') });
  await assert.rejects(() => addBoosters(client, 'ann', 1, 'x'), /denied/);
});
