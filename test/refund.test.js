import test from 'node:test';
import assert from 'node:assert/strict';
import { refundOrder, withoutRefunds, REFUNDS_DOC } from '../src/sales/refund.js';

/**
 * Refund: the order leaves every list and is remembered in the refunds document, so the
 * next sweep does not bring it back. Money is finance's, by hand.
 */

const order = { channel: 'shopify', id: '#11452', total: 1145000, stage: 'to_ship' };

function rig() {
  const state = { refunds: null };
  const deps = {
    read: async (c, id) => (c === order.channel && id === order.id ? order : null),
    update: async (key, fn, initial) => { assert.equal(key, REFUNDS_DOC); state.refunds = fn(state.refunds ?? initial); },
  };
  return { state, deps };
}

test('a refunded order is recorded with who did it, and hidden', async () => {
  const { state, deps } = rig();
  const out = await refundOrder({ channel: 'shopify', id: '#11452', by: 'Kemas' }, deps);
  assert.deepEqual(out, { id: '#11452', channel: 'shopify', total: 1145000 });
  assert.equal(state.refunds.orders['shopify:#11452'].by, 'Kemas');
  assert.equal(state.refunds.orders['shopify:#11452'].total, 1145000);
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
