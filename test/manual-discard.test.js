import test from 'node:test';
import assert from 'node:assert/strict';

import { discardManual } from '../src/sales/discard.js';
import { renderDashboard } from '../src/dashboard-page.js';
import { summarize } from '../src/omni.js';

/**
 * Taking back a sale that was typed in by mistake: its row leaves the orders table, and
 * nothing else has to agree with it.
 */

const manual = {
  channel: 'manual', id: 'CS-260929-00002GP', source: 'CS', total: 1265000,
  createdAt: 1790000000, status: 'unpaid', stage: 'to_ship',
  lines: [{ sku: 'Inside-Out-60-Protocol180+30', qty: 1, unitPrice: 1265000, unitDiscount: 0 }],
};

test('the row is dropped and what was deleted is reported', async () => {
  let dropped = null;
  const out = await discardManual('CS-260929-00002GP', {
    read: async () => manual,
    drop: async (channel, id) => { dropped = [channel, id]; return 1; },
  });
  assert.deepEqual(dropped, ['manual', 'CS-260929-00002GP']);
  assert.equal(out.id, 'CS-260929-00002GP');
  assert.equal(out.total, 1265000);
  assert.equal(out.removedFromList, true);
});

test('a row that was already gone says so', async () => {
  const out = await discardManual('CS-260929-00002GP', { read: async () => manual, drop: async () => 0 });
  assert.equal(out.removedFromList, false);
});

test('nothing but a typed-in sale can be discarded this way', async () => {
  // A marketplace order deleted here would come back on the next sweep, so a form
  // naming one is refused outright.
  await assert.rejects(
    () => discardManual('260930ABC', { read: async () => ({ channel: 'shopee', id: '260930ABC' }) }),
    /bukan transaksi yang diketik manual/,
  );
  await assert.rejects(
    () => discardManual('CS-404', { read: async () => null }),
    /tidak ada di daftar/,
  );
});

/* ------------------------------------------------------------------ the button */

const page = (orders, over = {}) => renderDashboard({
  orders, summary: summarize(orders), errors: {}, shopeeShop: null,
  range: { preset: '7d', from: '2026-09-23', to: '2026-09-30', label: '7 hari', since: 1, until: 2, clamped: false },
  generatedAt: Date.now(), baseQuery: 'view=orders&preset=7d', csrf: 'tok', ...over,
});

test('only a typed-in sale offers the delete button, and it asks first', () => {
  const html = page([manual, { ...manual, channel: 'shopify', id: '#11107', source: undefined }]);

  assert.match(html, /name="action" value="discard_manual"/);
  assert.equal((html.match(/value="discard_manual"/g) ?? []).length, 1);
  assert.match(html, /Delete transaction/);
  // The question names the code and the money.
  assert.match(html, /data-confirm="Delete CS-260929-00002GP worth Rp1\.265\.000\? It cannot be undone\."/);
  assert.ok(!/Mekari|Jurnal/.test(html.split('<script>')[0]));
  assert.match(html, /um__act--bad/, 'dialognya bernada merah, seperti hapus pengguna');
});

test('without a token there is no delete button', () => {
  assert.ok(!/discard_manual/.test(page([manual], { csrf: null })));
});

test('a marketplace order offers Refund, a typed-in sale does not', () => {
  const html = page([manual, { ...manual, channel: 'shopify', id: '#11107', source: undefined }]);
  assert.equal((html.match(/value="refund_order"/g) ?? []).length, 1);
  assert.match(html, /name="channel" value="shopify">\s*<input type="hidden" name="order" value="#11107">/);
  assert.match(html, /data-confirm="Refund #11107 worth [^"]*Record the sales return in Finance/);
  assert.match(html, /Marks the order Refunded and leaves the rest of its data\. Record the sales return in Finance\./);
  assert.ok(!/refund_order/.test(page([manual])));
  // Once refunded it offers no second refund, and says who and when.
  const done = page([{ ...manual, channel: 'shopify', id: '#11107', source: undefined, stage: 'refunded', refundedAt: '2026-12-04T03:00:00.000Z', refundedBy: 'Kemas' }]);
  assert.ok(!/refund_order/.test(done));
  assert.match(done, /Refunded on 04 Dec 2026 by Kemas\. Record the sales return in Finance\./);
  assert.ok(!/refund_order/.test(page([{ ...manual, channel: 'shopify', id: '#1', source: undefined }], { csrf: null })));
});
