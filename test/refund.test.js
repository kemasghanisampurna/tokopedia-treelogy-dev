import test from 'node:test';
import assert from 'node:assert/strict';
import { refundOrder, withoutRefunds, markRefunded, REFUNDS_DOC } from '../src/sales/refund.js';

/**
 * Refund: the order stays in the orders list with the status Refunded, remembered in the
 * refunds document so the platform's own status does not bring it back, and Finance is told
 * so it books the sales return. Paying the buyer back is by hand.
 */

const order = { channel: 'shopify', id: '#11452', total: 1145000, stage: 'to_ship' };

function rig() {
  const state = { refunds: null };
  const deps = {
    read: async (c, id) => (c === order.channel && id === order.id ? order : null),
    update: async (key, fn, initial) => { assert.equal(key, REFUNDS_DOC); state.refunds = fn(state.refunds ?? initial); },
    record: async (row) => { if (state.recordError) throw state.recordError; state.finance = row; },
  };
  return { state, deps };
}

test('a refunded order is recorded with who did it', async () => {
  const { state, deps } = rig();
  const out = await refundOrder({ channel: 'shopify', id: '#11452', by: 'Kemas' }, deps);
  assert.deepEqual(out, { id: '#11452', channel: 'shopify', total: 1145000 });
  assert.equal(state.refunds.orders['shopify:#11452'].by, 'Kemas');
  assert.equal(state.refunds.orders['shopify:#11452'].total, 1145000);
  // Finance is told, with the same moment, so it books the sales return.
  assert.deepEqual({ ...state.finance, at: undefined }, { channel: 'shopify', id: '#11452', at: undefined, by: 'Kemas', total: 1145000 });
  assert.equal(state.finance.at, state.refunds.orders['shopify:#11452'].at);
});

test('Finance not told: the order is not marked Refunded, so Refund can be pressed again', async () => {
  const { state, deps } = rig();
  state.recordError = new Error('supabase down');
  await assert.rejects(() => refundOrder({ channel: 'shopify', id: '#11452' }, deps), /supabase down/);
  assert.equal(state.refunds, null);
});

test('a typed-in sale or an unknown order is refused', async () => {
  const { state, deps } = rig();
  await assert.rejects(() => refundOrder({ channel: 'manual', id: 'CS-1' }, deps), /Hapus transaksi/);
  await assert.rejects(() => refundOrder({ channel: 'shopee', id: 'NOPE' }, deps), /tidak ada/);
  await assert.rejects(() => refundOrder({ channel: '', id: '' }, deps), /tidak ada pesanan/);
  assert.equal(state.refunds, null);
});

test('refunded orders are left out of a list, and only those', () => {
  const data = { orders: [order, { channel: 'shopee', id: 'A' }], range: {} };
  assert.deepEqual(withoutRefunds(data, { 'shopify:#11452': {} }).orders.map((o) => o.id), ['A']);
  assert.equal(withoutRefunds(data, {}), data);
});

test('a refunded order stays in the list as Refunded, and is out of the revenue', async () => {
  const { summarize } = await import('../src/omni.js');
  const data = { orders: [order, { channel: 'shopee', id: 'A', stage: 'completed', total: 5000 }], range: {} };
  const marked = markRefunded(data, { 'shopify:#11452': { at: '2026-12-04T03:00:00.000Z', by: 'Kemas' } });
  assert.deepEqual(marked.orders.map((o) => [o.id, o.stage]), [['#11452', 'refunded'], ['A', 'completed']]);
  assert.equal(marked.orders[0].refundedBy, 'Kemas');
  assert.equal(markRefunded(data, {}), data);
  const s = summarize(marked.orders);
  assert.equal(s.all.count, 2);
  assert.equal(s.all.stages.refunded, 1);
  assert.equal(s.all.revenue, 5000);
});

test('the Refunded chip counts every refund, and lists them whatever the range', async () => {
  const { renderDashboard } = await import('../src/dashboard-page.js');
  const { summarize } = await import('../src/omni.js');
  const base = { orders: Object.assign([], { fuzzy: false }), summary: summarize([]), errors: {}, range: { preset: '7d', from: '2026-11-27', to: '2026-12-04', label: '7 days' }, baseQuery: 'preset=7d' };
  const chips = renderDashboard({ ...base, filter: {}, refundCounts: { all: 3, byChannel: { shopee: 2, shopify: 1 } } });
  assert.match(chips, /Refunded <b>3<\/b>/);
  assert.match(renderDashboard({ ...base, filter: { channel: 'shopee' }, refundCounts: { all: 3, byChannel: { shopee: 2 } } }), /Refunded <b>2<\/b>/);
  assert.doesNotMatch(renderDashboard({ ...base, filter: {}, refundCounts: { all: 0, byChannel: {} } }), /Refunded <b>/);
  assert.match(renderDashboard({ ...base, filter: { stage: 'refunded' }, refundCounts: { all: 3, byChannel: {} } }), /Showing refunded orders from all dates/);
});

test('an order refunded in full on the platform reads Refunded, even when stored as Returned', () => {
  const data = { orders: [{ channel: 'shopify', id: '#14105', stage: 'returned', status: 'REFUNDED/FULFILLED', total: 9732500 }, { channel: 'shopify', id: '#1', stage: 'returned', status: 'VOIDED/UNFULFILLED' }] };
  assert.deepEqual(markRefunded(data, {}).orders.map((o) => o.stage), ['refunded', 'returned']);
});

test('the refunds in the database are what the dashboard shows, over the local copy', async () => {
  const { refundsFromRows } = await import('../src/db/refunds.js');
  const { loadRefunds } = await import('../src/sales/refund.js');
  assert.deepEqual(refundsFromRows([{ channel: 'shopee', order_id: 'A', refunded_at: '2026-12-04T03:00:00Z', refunded_by: 'Kemas', amount: '732000.00' }]),
    { 'shopee:A': { at: '2026-12-04T03:00:00Z', by: 'Kemas', total: 732000 } });
  const got = await loadRefunds({ fromDb: async () => refundsFromRows([{ channel: 'shopify', order_id: '#1', refunded_at: 'x', refunded_by: 'db', amount: 1 }]) });
  assert.equal(got['shopify:#1'].by, 'db');
  // A database that does not answer leaves the local copy standing.
  const down = await loadRefunds({ fromDb: async () => { throw new Error('down'); } });
  assert.ok(typeof down === 'object');
});
