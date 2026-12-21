import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

/**
 * order-change-request and support-ticket against the final contract (docs/agent-requests.md):
 * flat string params, one answer vocabulary, guards in a fixed order, one record per request.
 * Fakes only at the boundaries: the order list, Shopify (rates, prices), the courier and Telegram.
 */

process.env.PAYMENT_API_KEY = 'kunci-pembayaran-uji-yang-cukup-panjang';
process.env.XENDIT_SECRET_KEY = 'xnd_development_rahasia_uji';

const { default: changeApi } = await import('../api/order-change-request.js');
const { default: ticketApi } = await import('../api/support-ticket.js');
const { default: statusApi } = await import('../api/order-status.js');
const { closeStore, resetStore, readDoc, listDocs, writeDoc, deleteDoc } = await import('../src/store/index.js');
const { ShippingError } = await import('../src/payments/shipping.js');
const { resetTrackerState } = await import('../src/order-status.js');
const { resetOutcomes } = await import('../src/agent-api.js');
const { RESULTS, NEXT_STEPS, ERROR_CODES, redact, reply, last4 } = await import('../src/agent/request-core.js');
const { categoryOf, workingDays } = await import('../src/agent/support-tickets.js');
const { typeOf } = await import('../src/agent/change-requests.js');
const { sweepRequests } = await import('../src/agent/request-sweep.js');
const { defaultConfig } = await import('../src/agent/config-store.js');

test.after(async () => { await closeStore(); });
test.beforeEach(async () => {
  resetStore(); resetTrackerState(); resetOutcomes();
  for (const { key } of await listDocs('')) await deleteDoc(key); // the store outlives a reset: start each test empty
});

const NOW = Date.parse('2026-12-20T08:00:00Z');
const DAYMS = 86_400_000;
const sec = (ms) => Math.floor(ms / 1000);

const order = (over = {}) => ({
  channel: 'shopify', id: '#17228', createdAt: sec(NOW - 3 * DAYMS), status: 'PAID', stage: 'to_ship', total: 910_000,
  buyer: 'Budi Santoso', buyerPhone: '+6281234567890', buyerEmail: 'budi@example.test', shipTo: 'Jl. Lama No. 1, Denpasar, Bali 80235',
  carrier: '', tracking: '', lines: [{ sku: 'OMC-90-001', name: 'Moringa Capsules 90 kapsul', qty: 2 }], ...over,
});
const TO_SHIP = order();
const SHIPPED = order({ id: '#17104', stage: 'shipping', carrier: 'Lion Parcel', tracking: '11LP1797466674041', shippedAt: sec(NOW - 2 * DAYMS) });
const DELIVERED = order({ id: '#17001', stage: 'delivered', createdAt: sec(NOW - 35 * DAYMS) });
const OLD_DELIVERED = order({ id: '#16000', stage: 'delivered', createdAt: sec(NOW - 90 * DAYMS) });
const TOKO = order({ channel: 'tokopedia', id: '5860001234', buyer: 'Siti Aminah' });
const UNPAID = order({ id: '#17300', stage: 'unpaid' });
const DP = order({ channel: 'manual', source: 'DP', id: 'DP-TLG-AAA-111', buyer: 'Budi Santoso' });

const fixtures = (list) => ({
  byId: async (f) => list.filter((o) => String(o.id).toLowerCase().includes(String(f).toLowerCase().replace(/^#/, ''))),
  byTracking: async () => [],
  recent: async () => list,
  now: () => NOW,
});
const CATALOG = {
  'gid://shopify/ProductVariant/44527085617340': { id: 'a', title: '90 Moringa Capsules', price: '455000.00', product: { title: 'Capsules', status: 'ACTIVE' } },
  'gid://shopify/ProductVariant/44527088435388': { id: 'b', title: '30 servings', price: '195000.00', product: { title: 'Powder', status: 'ACTIVE' } },
  'gid://shopify/ProductVariant/44527085650108': { id: 'c', title: '180 Moringa Capsules', price: '830000.00', product: { title: 'Capsules 180', status: 'ACTIVE' } },
};
const variants = async (ids) => ids.map((id) => CATALOG[id] ?? null);
const shipping = async ({ address }) => {
  if (address.province === 'Atlantis') throw new ShippingError('provinsi tidak dikenal');
  return [{ handle: 'reg', title: 'Domestic Shipping', amount: 12000 }];
};
const tracker = (histories) => ({ now: () => NOW, stored: async () => null, configured: () => true, track: async () => ({ status: 'InTransit', deliveredAt: null, histories }) });
const noTracker = { now: () => NOW, stored: async () => null, configured: () => false, track: async () => ({}) };

const notes = [];
const seen = [];
const world = (list = [TO_SHIP, SHIPPED, DELIVERED, OLD_DELIVERED, TOKO, UNPAID, DP], extra = {}) => ({
  now: () => NOW, orders: fixtures(list), describeDeps: noTracker, notify: (html, key) => { notes.push({ html, key }); }, shipping, variants,
  config: async () => ({ config: { ...defaultConfig(), gifts: [] } }), ...extra,
});

async function call(handler, body, deps = world(), headers = {}) {
  const raw = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method: 'POST', url: '/api/x', headers: { host: 'h', 'x-api-key': process.env.PAYMENT_API_KEY, ...headers } });
  const out = { status: 0, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(c) { out.status = c; }, end(t) { if (!out.status) out.status = res.statusCode; out.body += t ?? ''; } };
  const lines = [];
  const original = console.log;
  console.log = (...a) => { lines.push(a.join(' ')); };
  try { await handler(req, res, deps); } finally { console.log = original; }
  const json = JSON.parse(out.body);
  if (json.customer_message) seen.push(json.customer_message);
  return { status: out.status, json, logs: lines };
}
const change = (body, deps, headers) => call(changeApi, body, deps, headers);
const ticket = (body, deps, headers) => call(ticketApi, body, deps, headers);
const ADDR = { order_id: '17228', type: 'address', phone_last4: '7890', address1: 'Jl Melati no 5', district: 'Sumerta', city: 'Denpasar', province: 'Bali', zip: '80235', note: 'salah tulis alamat' };

const shape = (r, expect) => {
  assert.equal(r.status, 200);
  assert.ok(RESULTS.includes(r.json.result), r.json.result);
  assert.ok(NEXT_STEPS.includes(r.json.next_step), r.json.next_step);
  assert.equal(r.json.ok, r.json.result === 'accepted' || r.json.result === 'duplicate');
  assert.ok(r.json.request_id);
  assert.ok(r.json.customer_message);
  assert.equal(typeof r.json.retryable, 'boolean');
  if (expect) for (const [k, v] of Object.entries(expect)) assert.equal(r.json[k], v, k);
  return r;
};

// ---------------------------------------------------------------------------- order-change-request

test('1. a paid, unshipped order with a matching address change is accepted: one message to the team', async () => {
  notes.length = 0;
  const r = await change(ADDR);
  shape(r, { result: 'accepted', error_code: null, next_step: 'SEND_MESSAGE_ONLY' });
  assert.equal(r.json.customer_message, 'Permintaan ubah alamat untuk pesanan #17228 sudah kami catat ya kak, dan sedang dicek tim kami sebelum paketnya dikirim. Hasilnya kami kabari di chat ini.');
  assert.equal(r.json.data.verified, true);
  assert.equal(notes.length, 1);
  assert.match(notes[0].html, /\[UBAH ALAMAT\]/);
  assert.match(notes[0].html, /Lama : Jl\. Lama No\. 1/);
  assert.match(notes[0].html, /Baru : .*Jl Melati no 5/);
  assert.match(notes[0].html, /Verifikasi: OK/);
  const saved = await readDoc(`change-requests/${r.json.data.change_request_id}`);
  assert.equal(saved.status, 'open');
  assert.equal(saved.before, 'Jl. Lama No. 1, Denpasar, Bali 80235', 'the old address comes from the order, not the bot');
});

test('2. the same call again is a duplicate: one record, no second message', async () => {
  notes.length = 0;
  const first = await change(ADDR);
  const again = await change(ADDR);
  shape(again, { result: 'duplicate', next_step: 'SEND_MESSAGE_ONLY' });
  assert.equal(again.json.ok, true);
  assert.equal(again.json.customer_message, first.json.customer_message);
  assert.equal(again.json.data.change_request_id, first.json.data.change_request_id);
  assert.equal(notes.length, 1);
  assert.equal((await listDocs('change-requests/')).length, 1);
});

test('3. a different address for the same order updates the one record and tells the team it was updated', async () => {
  notes.length = 0;
  const first = await change(ADDR);
  const second = await change({ ...ADDR, address1: 'Jl Kenanga no 9', zip: '80236' });
  shape(second, { result: 'accepted' });
  assert.equal(second.json.data.updated_existing, true);
  assert.equal(second.json.data.change_request_id, first.json.data.change_request_id);
  assert.equal((await listDocs('change-requests/')).length, 1);
  assert.equal(notes.length, 2);
  assert.match(notes[1].html, /DIPERBARUI/);
  const saved = await readDoc(`change-requests/${first.json.data.change_request_id}`);
  assert.equal(saved.history.length, 2);
});

test('4. wrong last four digits: rejected, nothing recorded', async () => {
  const r = await change({ ...ADDR, phone_last4: '0000' });
  shape(r, { result: 'rejected', error_code: 'verification_failed', next_step: 'ASK_CUSTOMER' });
  assert.equal((await listDocs('change-requests/')).length, 0);
});

test('5. three wrong tries lock the order for an hour: the fourth is handed to the team, and the team is alerted', async () => {
  notes.length = 0;
  for (let i = 0; i < 3; i += 1) shape(await change({ ...ADDR, phone_last4: '1111' }), { error_code: 'verification_failed' });
  assert.equal(notes.filter((n) => /VERIFIKASI GAGAL BERULANG/.test(n.html)).length, 1);
  const fourth = await change(ADDR); // even the right digits
  shape(fourth, { result: 'rejected', error_code: 'verification_locked', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  assert.equal((await listDocs('change-requests/')).length, 0);
});

test('6. without the last four digits it is accepted but unverified, and the team is warned', async () => {
  notes.length = 0;
  const { phone_last4: _drop, ...noPhone } = ADDR;
  const r = await change(noPhone);
  shape(r, { result: 'accepted' });
  assert.equal(r.json.data.verified, false);
  assert.match(notes[0].html, /PEMESAN BELUM DIVERIFIKASI/);
});

test('7. a parcel already with the courier: rejected with courier and waybill, and the team takes over', async () => {
  const r = await change({ ...ADDR, order_id: '#17104' });
  shape(r, { result: 'rejected', error_code: 'already_shipped', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  assert.match(r.json.customer_message, /Lion Parcel, resi 11LP1797466674041/);
  assert.equal((await listDocs('change-requests/')).length, 0);
});

test('8. a delivered order is closed, and unpaid is not paid yet', async () => {
  shape(await change({ ...ADDR, order_id: '17001' }), { result: 'rejected', error_code: 'order_closed', next_step: 'SEND_MESSAGE_ONLY' });
  shape(await change({ ...ADDR, order_id: '17300' }), { result: 'rejected', error_code: 'not_paid' });
});

test('9. a Tokopedia order cannot be changed here, and the buyer is told where to do it', async () => {
  const r = await change({ ...ADDR, order_id: '5860001234', phone_last4: '' });
  shape(r, { result: 'rejected', error_code: 'channel_not_changeable', next_step: 'SEND_MESSAGE_ONLY' });
  assert.match(r.json.customer_message, /aplikasi Tokopedia/);
});

test('10. an order number that does not exist: not_found, ask again', async () => {
  shape(await change({ ...ADDR, order_id: '99999999' }), { result: 'not_found', error_code: 'not_found', next_step: 'ASK_CUSTOMER' });
});

test('11. synonyms for the type are understood, and what this endpoint never changes is refused', async () => {
  assert.equal(typeOf('alamat'), 'address');
  assert.equal(typeOf('Ubah Alamat Pengiriman'), 'address');
  for (const w of ['produk', 'product', 'item', 'varian', 'jumlah']) assert.equal(typeOf(w), 'items', w);
  assert.equal(typeOf('harga'), 'forbidden');
  assert.equal(typeOf('ngawur'), '');
  const viaAlias = await change({ ...ADDR, type: 'alamat' });
  shape(viaAlias, { result: 'accepted' });
  const price = await change({ order_id: '17228', type: 'voucher' });
  shape(price, { result: 'rejected', error_code: 'field_not_changeable', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  shape(await change({ order_id: '17228', type: 'ngawur' }), { result: 'needs_info', error_code: 'invalid_input', next_step: 'ASK_CUSTOMER' });
});

test('12. a place Shopify cannot ship to is asked about again', async () => {
  const r = await change({ ...ADDR, city: 'Sukamaju', province: 'Atlantis' });
  shape(r, { result: 'needs_info', error_code: 'address_rejected', next_step: 'ASK_CUSTOMER' });
  const incomplete = await change({ ...ADDR, zip: '8' });
  shape(incomplete, { result: 'needs_info', error_code: 'invalid_input' });
  assert.match(incomplete.json.customer_message, /kode pos/);
});

test('13. new_items with a product that is not in the catalog', async () => {
  const r = await change({ order_id: '17228', type: 'items', phone_last4: '7890', new_items: JSON.stringify([{ key: 'kapsul_999', quantity: '1' }]) });
  shape(r, { result: 'needs_info', error_code: 'item_unavailable', next_step: 'ASK_CUSTOMER' });
});

test('14. new_items that is not JSON is a question, not a crash', async () => {
  const r = await change({ order_id: '17228', type: 'items', new_items: '[{kapsul 180' });
  shape(r, { result: 'needs_info', error_code: 'invalid_input' });
});

test('15. the same items as the order now: no change', async () => {
  const r = await change({ order_id: '17228', type: 'items', new_items: JSON.stringify([{ key: 'kapsul_90', quantity: '2' }]) });
  shape(r, { result: 'rejected', error_code: 'no_change', next_step: 'SEND_MESSAGE_ONLY' });
  const sameAddress = await change({ ...ADDR, address1: 'Jl. Lama No. 1', zip: '80235' });
  shape(sameAddress, { result: 'rejected', error_code: 'no_change' });
});

test('16. every param an empty string: a question, HTTP 200', async () => {
  const empty = Object.fromEntries(['order_id', 'type', 'phone_last4', 'address1', 'city', 'province', 'zip', 'new_items', 'note'].map((k) => [k, '']));
  shape(await change(empty), { result: 'needs_info', error_code: 'invalid_input', next_step: 'ASK_CUSTOMER' });
  shape(await change('not json at all'), { result: 'needs_info', error_code: 'invalid_input' });
  shape(await change({ order_id: 'x'.repeat(20_000) }), { result: 'needs_info', error_code: 'invalid_input' }); // over 10 KB
});

test('17. an unfilled {{variable}}, "null" and "-" are empty', async () => {
  shape(await change({ ...ADDR, order_id: '{{order_id}}' }), { result: 'needs_info' });
  shape(await change({ ...ADDR, order_id: 'null' }), { result: 'needs_info' });
  const r = await change({ ...ADDR, note: '-', district: 'n/a', phone_last4: '{{last4}}' });
  shape(r, { result: 'accepted' });
  assert.equal(r.json.data.verified, false, '"{{last4}}" is no digits at all');
});

test('18. price, total and discount in the body are ignored and named in the log', async () => {
  const r = await change({ ...ADDR, price: '1', total: '0', discount: '100000' });
  shape(r, { result: 'accepted' });
  assert.ok(r.logs.some((l) => /ignored_fields/.test(l) && /price/.test(l) && /discount/.test(l)), 'named in the log line');
  const saved = await readDoc(`change-requests/${r.json.data.change_request_id}`);
  assert.ok(!JSON.stringify(saved).includes('"price"'));
});

test('19. the failure test mode answers in the same shape and writes nothing, tells nobody', async () => {
  notes.length = 0;
  for (const mode of ['crash', 'timeout', 'needs_handover', 'not_found', 'bad_request']) {
    const r = await change(ADDR, world(), { 'x-agent-test-fail': mode });
    shape(r);
    assert.equal(r.json.simulated, true, mode);
    assert.equal(r.json.ok, false);
  }
  const crash = await change(ADDR, world(), { 'x-agent-test-fail': 'crash' });
  assert.equal(crash.json.result, 'failed');
  assert.equal(crash.json.next_step, 'SEND_MESSAGE_THEN_HANDOVER');
  assert.equal((await listDocs('change-requests/')).length, 0);
  assert.equal(notes.length, 0);
});

test('20. the order-status endpoint and this one agree on whether an order may be changed', async () => {
  for (const [o, num] of [[TO_SHIP, '17228'], [SHIPPED, '17104'], [DELIVERED, '17001'], [UNPAID, '17300']]) {
    const status = await call(statusApi, { order_id: num }, { ...fixtures([TO_SHIP, SHIPPED, DELIVERED, UNPAID]), ...noTracker });
    const asked = await change({ ...ADDR, order_id: num });
    assert.equal(asked.json.result === 'accepted', status.json.orders[0].changeable, `${o.id}: status says ${status.json.orders[0].changeable}, change says ${asked.json.result}`);
  }
});

test('an item change is priced here with the quote\'s own functions, and the bot never sees the amount', async () => {
  notes.length = 0;
  await writeDoc('payments/TLG-AAA-111', { ref: 'TLG-AAA-111', total: 922_000, discount: 0, shipping: { cost: 12_000 }, shipping_address: { address1: 'Jl. Melati', city: 'Bandung', province: 'Jawa Barat', zip: '40132', country: 'ID' }, items: [] });
  const r = await change({ order_id: 'DP-TLG-AAA-111', type: 'items', phone_last4: '7890', new_items: JSON.stringify([{ name: 'kapsul 180', quantity: '1' }]) });
  shape(r, { result: 'accepted' });
  assert.doesNotMatch(r.json.customer_message, /Rp|\d{3}\.\d{3}/);
  assert.match(r.json.customer_message, /Selisih harga, kalau ada, akan dikonfirmasi tim kami/);
  assert.equal(r.json.next_step, 'SEND_MESSAGE_ONLY');
  const saved = await readDoc(`change-requests/${r.json.data.change_request_id}`);
  assert.equal(saved.price_diff.basis, 'full_quote');
  assert.equal(saved.price_diff.new_total, 830_000 + 12_000);
  assert.equal(saved.price_diff.diff, 842_000 - 922_000);
  assert.match(notes[0].html, /Selisih: .*termasuk ongkir/);
});

test('an order a paid link became in Shopify (#17228) is priced from its payment too, found by the order name', async () => {
  await writeDoc('payments/TLG-SHP-1', { ref: 'TLG-SHP-1', total: 922_000, discount: 0, shipping: { cost: 12_000 }, shipping_address: { address1: 'Jl. Melati', city: 'Bandung', province: 'Jawa Barat', zip: '40132', country: 'ID' }, items: [], order_id: '#17228' });
  await writeDoc('payments-order/_17228', { ref: 'TLG-SHP-1' });
  const r = await change({ order_id: '#17228', type: 'items', phone_last4: '7890', new_items: JSON.stringify([{ name: 'kapsul 180', quantity: '1' }]) });
  shape(r, { result: 'accepted' });
  const saved = await readDoc(`change-requests/${r.json.data.change_request_id}`);
  assert.equal(saved.price_diff.basis, 'full_quote');
  assert.equal(saved.price_diff.new_total, 830_000 + 12_000);
});

test('the sixth request for one order inside an hour is handed to the team', async () => {
  for (let i = 0; i < 5; i += 1) await change({ ...ADDR, address1: `Jl Mawar no ${i + 1}` });
  shape(await change({ ...ADDR, address1: 'Jl Mawar no 99' }), { result: 'rejected', error_code: 'too_many_requests', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
});

test('a message Telegram refused is kept, and sent on the next sweep; the request was never at risk', async () => {
  let up = false;
  const deps = world(undefined, { notify: async (html, key) => { if (!up) return { sent: false, reason: 'HTTP 502' }; notes.push({ html, key }); return { sent: true }; } });
  notes.length = 0;
  const r = await change(ADDR, deps);
  shape(r, { result: 'accepted' });
  assert.equal(notes.length, 0);
  assert.equal((await readDoc('agent-outbox/queue')).items.length, 1);
  up = true;
  const swept = await sweepRequests({ now: NOW, orders: fixtures([TO_SHIP]), notify: deps.notify });
  assert.equal(swept.resent, 1);
  assert.equal(notes.length, 1);
  assert.equal((await readDoc('agent-outbox/queue')).items.length, 0);
});

test('a change request closes itself when its order leaves "to ship"; a ticket after 14 idle days', async () => {
  const r = await change(ADDR);
  const id = r.json.data.change_request_id;
  const t = await ticket({ category: 'other', description: 'Mau tanya soal pesanan', order_id: '17228' }, world());
  const tid = t.json.data.ticket_id;
  const shipped = { ...TO_SHIP, stage: 'shipping' };
  let swept = await sweepRequests({ now: NOW, orders: fixtures([shipped]) });
  assert.equal(swept.changes, 1);
  assert.equal(swept.tickets, 0);
  const closed = await readDoc(`change-requests/${id}`);
  assert.equal(closed.status, 'done');
  assert.equal(closed.history.at(-1).by, 'auto');
  swept = await sweepRequests({ now: NOW + 15 * DAYMS, orders: fixtures([shipped]) });
  assert.equal(swept.tickets, 1);
  assert.equal((await readDoc(`support-tickets/${tid}`)).status, 'resolved');
  // and a closed request no longer swallows a new one
  const fresh = await change(ADDR, world([TO_SHIP]));
  assert.equal(fresh.json.result, 'accepted');
  assert.notEqual(fresh.json.data.change_request_id, id);
});

// ---------------------------------------------------------------------------- support-ticket

const DAMAGE = { category: 'damaged', order_id: '17001', phone_last4: '7890', description: 'Botol oil bocor di dalam kardus' };

test('21. damaged goods on a delivered order with a photo: accepted, the team takes it from the notification', async () => {
  notes.length = 0;
  const r = await ticket({ ...DAMAGE, has_photo: 'true' });
  shape(r, { result: 'accepted', next_step: 'SEND_MESSAGE_ONLY' });
  assert.equal(r.json.data.status, 'open');
  assert.match(notes[0].html, /\[KOMPLAIN: RUSAK\]/);
  assert.match(notes[0].html, /Foto: sudah/);
});

test('22. no photo yet: the ticket is kept as waiting_photo and the customer is asked for one', async () => {
  const r = await ticket(DAMAGE);
  shape(r, { result: 'accepted', next_step: 'ASK_CUSTOMER' });
  assert.equal(r.json.data.status, 'waiting_photo');
  assert.match(r.json.customer_message, /foto produk dan kemasannya/);
});

test('23. the photo arriving updates the same ticket to open, not a new one', async () => {
  notes.length = 0;
  const first = await ticket(DAMAGE);
  const second = await ticket({ ...DAMAGE, has_photo: 'true' });
  shape(second, { result: 'accepted', next_step: 'SEND_MESSAGE_ONLY' });
  assert.equal(second.json.data.ticket_id, first.json.data.ticket_id);
  assert.equal(second.json.data.status, 'open');
  assert.equal(second.json.data.updated_existing, true);
  assert.equal((await listDocs('support-tickets/')).length, 1);
  assert.match(notes[1].html, /DIPERBARUI/);
  const again = await ticket({ ...DAMAGE, has_photo: 'true' });
  shape(again, { result: 'duplicate' });
  assert.equal(notes.length, 2, 'the same words again tell the team nothing new');
});

test('24. damaged goods on an order that has not shipped: rejected, no ticket', async () => {
  const r = await ticket({ ...DAMAGE, order_id: '17228' });
  shape(r, { result: 'rejected', error_code: 'not_delivered_yet', next_step: 'SEND_MESSAGE_ONLY' });
  assert.equal((await listDocs('support-tickets/')).length, 0);
});

test('25. "late" after two days with the courier: the parcel position, and no ticket', async () => {
  const deps = world(undefined, { describeDeps: tracker([{ status: 'InTransit', message: 'Paket tiba di hub Bandung', date: new Date(NOW - 3 * 3_600_000).toISOString() }, { status: 'InfoReceived', message: 'Paket diterima kurir', date: new Date(NOW - 2 * DAYMS).toISOString() }]) });
  const r = await ticket({ category: 'late', order_id: '17104', description: 'Paket belum sampai juga' }, deps);
  shape(r, { result: 'rejected', error_code: 'still_in_transit', next_step: 'SEND_MESSAGE_ONLY' });
  assert.match(r.json.customer_message, /Posisi terakhir: Paket tiba di hub Bandung/);
  assert.match(r.json.customer_message, /Lion Parcel, resi 11LP1797466674041/);
  assert.equal((await listDocs('support-tickets/')).length, 0);
  resetTrackerState();
  const long = world([{ ...SHIPPED, shippedAt: sec(NOW - 12 * DAYMS) }], { describeDeps: tracker([{ status: 'InTransit', message: 'Paket tiba di hub Bandung', date: new Date(NOW - 11 * DAYMS).toISOString() }]) });
  const lost = await ticket({ category: 'lost', order_id: '17104', description: 'Paket tidak pernah sampai' }, long);
  shape(lost, { result: 'accepted', next_step: 'SEND_MESSAGE_ONLY' });
});

test('26. a refund without the last four digits is a question', async () => {
  const r = await ticket({ category: 'refund', order_id: '17001', description: 'Minta uang kembali, tidak cocok' });
  shape(r, { result: 'needs_info', next_step: 'ASK_CUSTOMER' });
  assert.equal((await listDocs('support-tickets/')).length, 0);
});

test('27/28. a refund goes to the team either way; the 60-day guarantee is worked out here', async () => {
  const inside = await ticket({ category: 'refund', order_id: '17001', phone_last4: '7890', description: 'Minta refund, tidak cocok', usage_days: '35', daily_dose: '3' });
  shape(inside, { result: 'accepted', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  assert.equal((await readDoc(`support-tickets/${inside.json.data.ticket_id}`)).within_guarantee, true);
  const outside = await ticket({ category: 'refund', order_id: '16000', phone_last4: '7890', description: 'Minta refund juga' });
  shape(outside, { result: 'accepted', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  assert.equal((await readDoc(`support-tickets/${outside.json.data.ticket_id}`)).within_guarantee, false);
  assert.ok(!('within_guarantee' in outside.json.data), 'the bot is not handed a verdict to promise from');
});

test('29. a side effect is high priority, says to stop and see a doctor, and has no emoji', async () => {
  notes.length = 0;
  const r = await ticket({ category: 'side_effect', order_id: '17001', description: 'Perut mual dan gatal setelah minum kapsul' });
  shape(r, { result: 'accepted', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
  assert.equal(r.json.data.priority, 'high');
  assert.match(r.json.customer_message, /hentikan dulu konsumsinya/);
  assert.match(r.json.customer_message, /dokter atau tenaga kesehatan/);
  assert.doesNotMatch(r.json.customer_message, /\p{Extended_Pictographic}/u);
  assert.match(notes[0].html, /PRIORITAS/);
  // a number that does not match never turns a health complaint away
  const wrong = await ticket({ category: 'efek samping', order_id: '17001', phone_last4: '0000', description: 'Pusing setelah minum' });
  shape(wrong, { result: 'accepted' });
  assert.equal(wrong.json.data.verified, false);
});

test('30/31. an Indonesian category is mapped, an unknown one is "other" and never refused', async () => {
  for (const [word, wanted] of [['rusak', 'damaged'], ['penyok', 'damaged'], ['segel', 'damaged'], ['salah kirim', 'wrong_item'], ['kurang', 'missing_item'], ['hilang', 'lost'], ['belum sampai', 'late'], ['efek samping', 'side_effect'], ['alergi', 'side_effect'], ['mual', 'side_effect'], ['gatal', 'side_effect'], ['refund', 'refund']]) {
    assert.equal(categoryOf(word), wanted, word);
  }
  assert.equal(categoryOf('aneh'), 'other');
  assert.equal(categoryOf(''), 'other');
  const r = await ticket({ category: 'rusak', order_id: '17001', description: 'Botolnya penyok' });
  assert.equal((await readDoc(`support-tickets/${r.json.data.ticket_id}`)).category, 'damaged');
  const odd = await ticket({ category: 'aneh', order_id: '17001', description: 'Ada yang ingin saya tanyakan' });
  shape(odd, { result: 'accepted', next_step: 'SEND_MESSAGE_THEN_HANDOVER' });
});

test('32. a name, date and channel that fit two orders: ask for something that tells them apart', async () => {
  const twin = order({ id: '#17400', buyerPhone: '+6285550001111' });
  const deps = world([TO_SHIP, twin, DELIVERED]);
  const r = await ticket({ category: 'other', customer_name: 'Budi Santoso', order_date: '2026-12-17', channel: 'website', description: 'Tolong dicek pesanan saya' }, deps);
  shape(r, { result: 'needs_info', next_step: 'ASK_CUSTOMER' });
  assert.equal((await listDocs('support-tickets/')).length, 0);
});

test('33. no order fits: the complaint is kept anyway, marked unmatched', async () => {
  notes.length = 0;
  const r = await ticket({ category: 'damaged', customer_name: 'Orang Asing', order_date: '2026-12-17', channel: 'whatsapp', description: 'Produk datang dalam keadaan rusak' });
  shape(r, { result: 'accepted' });
  assert.equal(r.json.data.order_matched, false);
  assert.match(notes[0].html, /PESANAN TIDAK DITEMUKAN/);
  const nothing = await ticket({ category: 'other', description: 'Tolong bantu saya ya' });
  shape(nothing, { result: 'needs_info', next_step: 'ASK_CUSTOMER' });
});

test('34. a card or account number is never stored or sent on', async () => {
  notes.length = 0;
  const r = await ticket({ category: 'refund', order_id: '17001', phone_last4: '7890', description: 'Refund ke rekening BCA 1234567890 atas nama Budi, kartu 4111 1111 1111 1111, PIN 123456' });
  shape(r, { result: 'accepted' });
  const saved = JSON.stringify(await readDoc(`support-tickets/${r.json.data.ticket_id}`));
  for (const secret of ['1234567890', '4111', '123456']) { assert.ok(!saved.includes(secret), `${secret} stored`); assert.ok(!notes[0].html.includes(secret), `${secret} sent`); }
  assert.match(saved, /\[disembunyikan\]/);
  assert.equal(redact('Hubungi saya di 0812-3456-7890 ya'), 'Hubungi saya di 0812-3456-7890 ya', 'a phone number is left');
  assert.equal(redact('NIK 3171234567890001'), 'NIK [disembunyikan]');
});

test('35. a description of 5000 characters is cut, not refused', async () => {
  const r = await ticket({ category: 'other', order_id: '17001', description: 'sangat kecewa '.repeat(400).slice(0, 5000) });
  shape(r, { result: 'accepted' });
  const saved = await readDoc(`support-tickets/${r.json.data.ticket_id}`);
  assert.ok(saved.descriptions[0].length <= 1000);
});

test('a ticket for a parcel that is cancelled, and for goods not yet sent', async () => {
  const cancelled = world([order({ id: '#17500', stage: 'cancelled' })]);
  shape(await ticket({ category: 'damaged', order_id: '17500', description: 'Barang rusak' }, cancelled), { result: 'rejected', error_code: 'order_closed' });
});

// ---------------------------------------------------------------------------- the contract as a whole

test('the vocabulary is closed: an answer outside it cannot be built', () => {
  assert.throws(() => reply({ result: 'maybe', customer_message: 'x', next_step: 'SEND_MESSAGE_ONLY' }), /contract/);
  assert.throws(() => reply({ result: 'accepted', customer_message: 'x', next_step: 'WAIT' }), /contract/);
  assert.throws(() => reply({ result: 'rejected', error_code: 'whatever', customer_message: 'x', next_step: 'SEND_MESSAGE_ONLY' }), /contract/);
  assert.throws(() => reply({ result: 'accepted', next_step: 'SEND_MESSAGE_ONLY' }), /required/);
  assert.equal(last4('0812-3456-7890'), '7890');
  assert.equal(last4('78'), 'short');
  assert.equal(workingDays(Date.parse('2026-12-14T03:00:00Z'), Date.parse('2026-12-19T03:00:00Z')), 4, 'sent Monday, by Saturday four working days have passed');
  assert.equal(workingDays(Date.parse('2026-12-14T03:00:00Z'), Date.parse('2026-12-21T03:00:00Z')), 5, 'and the next Monday makes five');
  assert.ok(ERROR_CODES.includes('still_in_transit'));
});

test('every sentence the customer was sent: in the shop\'s voice, nothing technical, no address, phone or email', () => {
  assert.ok(seen.length > 40, `only ${seen.length} messages seen`);
  for (const message of seen) {
    assert.ok(message.trim().length > 10, message);
    assert.doesNotMatch(message, /\b(sistem|error|server|gagal|saya|anda)\b/i, message);
    assert.doesNotMatch(message, /tunggu sebentar|ditunggu/i, message);
    assert.doesNotMatch(message, /[–—]/, `a long dash in: ${message}`);
    assert.doesNotMatch(message, /tiket #/i, message);
    assert.doesNotMatch(message, /@|\+62|\b0?8\d{9,11}\b/, `a phone or email in: ${message}`);
    assert.doesNotMatch(message, /Jl\.? ?(Lama|Melati|Kenanga|Mawar)|Sumerta/i, `an address in: ${message}`);
    assert.doesNotMatch(message, /\p{Extended_Pictographic}/u, `an emoji in: ${message}`);
    assert.doesNotMatch(message, /Rp ?\d/, `an amount in: ${message}`);
  }
});
