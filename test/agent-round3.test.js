import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

/**
 * The third QA round's brief: the bot should finish chats itself and say what the server says.
 * Fakes sit at the boundaries only (Shopify, Xendit, the order list, Telegram).
 */

process.env.PAYMENT_API_KEY = 'kunci-pembayaran-uji-yang-cukup-panjang';
process.env.XENDIT_SECRET_KEY = 'xnd_development_rahasia_uji';
process.env.XENDIT_CALLBACK_TOKEN = 'token-callback-uji';
process.env.PUBLIC_BASE_URL = 'https://api.example.test';

const { default: paymentLink } = await import('../api/payment-link.js');
const { default: quoteApi } = await import('../api/checkout-quote.js');
const { default: changeApi } = await import('../api/order-change-request.js');
const { default: ticketApi } = await import('../api/support-ticket.js');
const { default: statusApi } = await import('../api/order-status.js');
const { default: catalogApi } = await import('../api/catalog.js');
const { closeStore, resetStore, readDoc } = await import('../src/store/index.js');
const { getPayment } = await import('../src/payments/checkout.js');
const { ensureOrder, orderFromPayment, orderCodeFor } = await import('../src/payments/order.js');
const { FAILURES, serveAgent, AgentFailure, resetOutcomes } = await import('../src/agent-api.js');
const { TECHNICAL_WORDS, witaText, shippingLabel } = await import('../src/agent-text.js');
const { buildCatalog, filterCatalog, basketGifts, cleanItem, cleanStore } = await import('../src/agent/catalog.js');
const { defaultConfig } = await import('../src/agent/config-store.js');
const { cleanTrackerMessage, resetTrackerState } = await import('../src/order-status.js');

test.after(async () => { await closeStore(); });
test.beforeEach(() => { resetStore(); resetOutcomes(); resetTrackerState(); });

const KAPSUL_90 = 'gid://shopify/ProductVariant/44527085617340';
const POWDER_45 = 'gid://shopify/ProductVariant/44527088435388';
const CATALOG = {
  [KAPSUL_90]: { id: KAPSUL_90, title: '90 Moringa Capsules', price: '455000.00', product: { title: 'Organic Moringa Capsules', status: 'ACTIVE' } },
  [POWDER_45]: { id: POWDER_45, title: 'Up to  30 servings', price: '195000.00', product: { title: 'Organic Moringa Powder', status: 'ACTIVE' } },
};
const variants = async (ids) => ids.map((id) => CATALOG[id] ?? null);
const shipping = async () => [{ handle: 'shopify-Domestic-Shipping-12000.00', title: 'Domestic Shipping', amount: 12000 }];
const GIFT = { id: 'hadiah_kapsul_90', name: 'Moringa Seed Oil 3 ml', detail: 'x', applies_to: ['kapsul_90'], url: null, chat: true, starts_at: null, ends_at: null };
const config = (gifts = [GIFT]) => async () => ({ config: { ...defaultConfig(), gifts } });

function fakeXendit({ status = 'PENDING' } = {}) {
  const state = { status, calls: [] };
  const fetchImpl = async (url, init = {}) => {
    const method = init.method ?? 'GET';
    state.calls.push(`${method} ${url}`);
    const json = (code, body) => ({ ok: code < 300, status: code, json: async () => body, text: async () => JSON.stringify(body) });
    if (method === 'POST') {
      const body = JSON.parse(init.body);
      state.invoice = { id: 'inv-1', external_id: body.external_id, amount: body.amount, status: state.status, invoice_url: 'https://checkout.xendit.co/web/inv-1', expiry_date: '2026-12-21T06:05:00.000Z' };
      return json(200, state.invoice);
    }
    return json(200, { ...state.invoice, status: state.status, paid_at: '2026-12-20T07:00:00.000Z' });
  };
  return { state, fetchImpl };
}

async function call(handler, { method = 'POST', url = '/api/x', headers = { 'x-api-key': process.env.PAYMENT_API_KEY }, body } = {}, deps = {}) {
  const raw = body === undefined ? '' : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url, headers: { host: 'h', ...headers } });
  const out = { status: 0, body: '' };
  const res = { statusCode: 200, setHeader() {}, writeHead(code) { out.status = code; }, end(chunk) { if (!out.status) out.status = res.statusCode; out.body += chunk ?? ''; } };
  await handler(req, res, deps);
  return { status: out.status, json: JSON.parse(out.body) };
}

const ADDRESS = { address1: 'Jl. Melati No. 5', city: 'Bandung', province: 'Jawa Barat', zip: '40132' };
const CHECKOUT = { customer: { name: 'Budi Santoso', phone: '0812-3456-7890' }, shipping_address: ADDRESS };

// ---------------------------------------------------------------- B1: the quote

test('a quote names what comes free, writes the customer sentence, and speaks the buyer\'s language', async () => {
  const r = await call(quoteApi, { body: { items: [{ name: 'kapsul 90', quantity: 2 }], shipping_address: ADDRESS } }, { variants, shipping, config: config() });
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.gifts, [{ name: 'Moringa Seed Oil 3 ml', reason: 'kapsul_90' }]);
  assert.match(r.json.summary, /Bonus: Moringa Seed Oil 3 ml/);
  assert.match(r.json.summary, /Ongkir \(reguler\): Rp 12\.000/);
  assert.doesNotMatch(r.json.summary, /Domestic/);
  assert.match(r.json.customer_message, /^Rincian pesanan Kakak:/);
  assert.match(r.json.customer_message, /Total Rp 922\.000/);
  assert.match(r.json.customer_message, /Apakah sudah sesuai, Kak\?$/);
  assert.match(r.json.next_step, /Tunggu persetujuan pembeli|tunggu persetujuan pembeli/i);
  assert.match(r.json.next_step, /panggil lagi endpoint ini/);
});

test('a product can be named in plain words, and two that fit are not guessed between', async () => {
  const ok = await call(quoteApi, { body: { items: [{ name: 'Moringa Capsules 90 kapsul', quantity: 1 }], shipping_address: ADDRESS } }, { variants, shipping, config: config([]) });
  assert.equal(ok.json.ok, true);
  assert.equal(ok.json.gifts.length, 0);
  const vague = await call(quoteApi, { body: { items: [{ name: 'kapsul', quantity: 1 }], shipping_address: ADDRESS } }, { variants, shipping, config: config([]) });
  assert.equal(vague.json.ok, false);
  assert.equal(vague.json.error_code, 'bad_request');
  assert.match(vague.json.error, /kapsul_90/);
});

test('a gift that is only for promo-page buyers is not given on a chat order', () => {
  const promoOnly = { ...GIFT, id: 'p', chat: false };
  assert.deepEqual(basketGifts([{ variant_id: KAPSUL_90 }], [promoOnly], '2026-12-20'), []);
  assert.equal(basketGifts([{ variant_id: KAPSUL_90 }], [GIFT], '2026-12-20').length, 1);
  assert.deepEqual(basketGifts([{ variant_id: KAPSUL_90 }], [{ ...GIFT, ends_at: '2026-12-19' }], '2026-12-20'), [], 'an ended gift is not given');
});

// ---------------------------------------------------------------- B2/B3: the link and its status

async function makeLink(xendit, extra = {}) {
  return call(paymentLink, { body: { items: [{ key: 'kapsul_90', quantity: 2 }], ...CHECKOUT, ...extra } }, { variants, shipping, fetchImpl: xendit.fetchImpl, config: config() });
}

test('a new link comes with the sentence to send: link on its own line, total, gift, validity in WITA', async () => {
  const xendit = fakeXendit();
  const r = await makeLink(xendit);
  assert.equal(r.status, 201);
  assert.equal(r.json.expires_at_text, 'Senin, 21 Des 2026 14:05 WITA');
  const lines = r.json.customer_message.split('\n');
  assert.ok(lines.includes('https://checkout.xendit.co/web/inv-1'), 'the link stands alone on a line');
  assert.match(r.json.customer_message, /Total yang dibayar Rp 922\.000/);
  assert.match(r.json.customer_message, /Bonus: Moringa Seed Oil 3 ml/);
  assert.match(r.json.customer_message, /berlaku 24 jam, sampai Senin, 21 Des 2026 14:05 WITA/);
  assert.deepEqual(r.json.gifts, [{ name: 'Moringa Seed Oil 3 ml', reason: 'kapsul_90' }]);
  assert.deepEqual((await getPayment(r.json.ref)).gifts, r.json.gifts, 'the gift is on the payment record, not only in a note');
});

test('asking about a pending payment asks Xendit again, so a missed callback does not say "belum masuk" to someone who paid', async () => {
  const xendit = fakeXendit();
  const made = await makeLink(xendit);
  const hooksSeen = [];
  const ensure = async (ref) => { hooksSeen.push(ref); return ensureOrder(ref, { hooks: fakeOrderHooks() }); };

  const pending = await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${made.json.ref}` }, { fetchImpl: xendit.fetchImpl, ensure });
  assert.equal(pending.json.status, 'PENDING');
  assert.match(pending.json.customer_message, /belum tercatat masuk/);
  assert.match(pending.json.customer_message, /https:\/\/checkout\.xendit\.co\/web\/inv-1/);
  assert.match(pending.json.next_step, /Jangan meminta bukti transfer/);

  xendit.state.status = 'PAID'; // Xendit's callback never reached us
  const paid = await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${made.json.ref}` }, { fetchImpl: xendit.fetchImpl, ensure });
  assert.equal(paid.json.status, 'PAID');
  assert.equal(paid.json.paid, true);
  assert.equal(paid.json.order_id, orderCodeFor(made.json.ref));
  assert.match(paid.json.customer_message, new RegExp(`^Terima kasih, Kak, pembayarannya sudah kami terima\\. Pesanan Kakak ${paid.json.order_id}`));
});

test('an expired link offers a new one', async () => {
  const xendit = fakeXendit({ status: 'EXPIRED' });
  const made = await makeLink(xendit);
  const r = await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${made.json.ref}` }, { fetchImpl: xendit.fetchImpl });
  assert.equal(r.json.status, 'EXPIRED');
  assert.match(r.json.customer_message, /Mau kami buatkan link yang baru/);
});

test('"I already paid" in a new chat: found by phone number, without a code - and without the address', async () => {
  const xendit = fakeXendit();
  const made = await makeLink(xendit);
  const r = await call(paymentLink, { method: 'GET', url: '/api/payment-link?phone=%2B62%20812-3456-7890' }, { fetchImpl: xendit.fetchImpl });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.ref, made.json.ref);
  assert.equal(r.json.matched_by, 'phone');
  assert.ok(!('shipping_address' in r.json) && !('customer' in r.json), 'a number is not proof of who is asking');

  const none = await call(paymentLink, { method: 'GET', url: '/api/payment-link?phone=081200000000' }, { fetchImpl: xendit.fetchImpl });
  assert.equal(none.json.ok, false);
  assert.equal(none.json.error_code, 'not_found');
  assert.match(none.json.customer_message, /kode pembayarannya \(TLG-/);
});

// ---------------------------------------------------------------- A1: paid becomes an order

function fakeOrderHooks({ failSave = false } = {}) {
  const saved = new Map();
  const alerts = [];
  return {
    saved, alerts,
    exists: async (o) => saved.has(o.id),
    save: async (o) => { if (failSave) throw new Error('database mati'); saved.set(o.id, o); return { written: 1, rejected: [] }; },
    after: async () => {},
    alert: async (text) => { alerts.push(text); },
  };
}

test('a paid link becomes a WhatsApp order with goods, address, shipping, gift and reference - once', async () => {
  const xendit = fakeXendit({ status: 'PAID' });
  const made = await makeLink(xendit, { voucher_code: 'hemat', discount: 10000, note: 'tolong bubble wrap' });
  assert.equal(made.status, 201);
  const hooks = fakeOrderHooks();

  const first = await ensureOrder(made.json.ref, { hooks });
  assert.equal(first.created, true);
  const again = await ensureOrder(made.json.ref, { hooks });
  assert.equal(again.created, false);
  assert.equal(hooks.saved.size, 1, 'the second look writes nothing');

  const order = hooks.saved.get(first.order_id);
  assert.equal(order.channel, 'manual');
  assert.equal(order.source, 'DP');
  assert.equal(order.id, `DP-${made.json.ref}`);
  assert.equal(order.stage, 'to_ship');
  assert.deepEqual(order.lines.map((l) => [l.sku, l.qty]), [['OMC-90-001', 2]]);
  assert.equal(order.finance.shipping, 12000);
  assert.equal(order.total, 455000 * 2 - 10000 + 12000, 'what the buyer paid');
  assert.match(order.note, new RegExp(made.json.ref));
  assert.match(order.note, /HADIAH: Moringa Seed Oil 3 ml/);
  assert.match(order.note, /voucher HEMAT/);
  assert.match(order.shipTo, /Jl\. Melati No\. 5, Bandung, Jawa Barat 40132/);
  assert.equal(order.buyerPhone, '081234567890');
  assert.equal((await getPayment(made.json.ref)).order_id, order.id);
});

test('when the order cannot be written the team is told, the payment stays paid, and a later check tries again', async () => {
  const xendit = fakeXendit({ status: 'PAID' });
  const made = await makeLink(xendit);
  const broken = fakeOrderHooks({ failSave: true });
  const out = await ensureOrder(made.json.ref, { hooks: broken });
  assert.equal(out.order_id, null);
  assert.match(out.error, /database mati/);
  assert.equal(broken.alerts.length, 1);
  assert.match(broken.alerts[0], new RegExp(`${made.json.ref}.*LUNAS|LUNAS.*${made.json.ref}`));
  const record = await getPayment(made.json.ref);
  assert.match(record.order_error, /database mati/);

  const healed = fakeOrderHooks();
  const retry = await ensureOrder(made.json.ref, { hooks: healed });
  assert.equal(retry.created, true);
  assert.equal((await getPayment(made.json.ref)).order_error, null);
});

test('goods the catalog cannot place are named, not silently dropped', () => {
  assert.throws(() => orderFromPayment({ ref: 'TLG-X-1', items: [{ variant_id: 'gid://shopify/ProductVariant/1', quantity: 1, price: 1000 }], customer: { phone: '081234567890' }, shipping_address: ADDRESS, shipping: { cost: 0 } }), /tanpa SKU/);
});

// ---------------------------------------------------------------- A2: change an order

const ORDER = (over = {}) => ({
  channel: 'manual', id: 'DP-TLG-AAA-111', createdAt: Math.floor(Date.parse('2026-12-20T02:00:00Z') / 1000), stage: 'to_ship', status: 'MANUAL',
  total: 922000, buyer: 'Budi Santoso', buyerPhone: '081234567890', lines: [{ sku: 'OMC-90-001', name: 'Moringa Capsules', qty: 2 }], ...over,
});
const orders = (list) => ({ byId: async (fragment) => list.filter((o) => String(o.id).toLowerCase().includes(String(fragment).toLowerCase())), now: () => Date.parse('2026-12-20T08:00:00Z') });
const NEW_ADDRESS = { name: 'Siti', address1: 'Jl. Kenanga 9', city: 'Surabaya', province: 'Jawa Timur', zip: '60111' };

test('an address change on a paid, unshipped order is written down, the team is told once, and the buyer is told it is noted', async () => {
  const notes = [];
  const deps = { orders: orders([ORDER()]), notify: (html) => notes.push(html), now: () => Date.parse('2026-12-20T08:00:00Z') };
  const body = { order_id: 'DP-TLG-AAA-111', type: 'address', shipping_address: NEW_ADDRESS, phone: '7890' };
  const r = await call(changeApi, { body }, deps);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.accepted, true);
  assert.match(r.json.change_id, /^CR-\d{6}-[0-9A-F]{4}$/);
  assert.equal(r.json.customer_message, 'Permintaan ganti alamat untuk pesanan DP-TLG-AAA-111 sudah kami catat ya, Kak. Kami kabari di chat ini setelah diperbarui.');
  assert.equal(notes.length, 1);
  assert.match(notes[0], /Jl\. Kenanga 9, Surabaya/);
  assert.match(notes[0], /Nomor HP pemesan cocok/);
  assert.equal((await readDoc(`change-requests/${r.json.change_id}`)).status, 'open');

  const retry = await call(changeApi, { body }, deps);
  assert.equal(retry.json.change_id, r.json.change_id, 'a retry is the same request');
  assert.equal(retry.json.replayed, true);
  assert.equal(notes.length, 1, 'and the team is not told twice');
});

test('an item change names the new goods, and a phone that does not match stops it', async () => {
  const notes = [];
  const deps = { orders: orders([ORDER()]), notify: (html) => notes.push(html) };
  const ok = await call(changeApi, { body: { order_id: 'DP-TLG-AAA-111', type: 'items', items: [{ key: 'powder_45', quantity: 1 }] } }, deps);
  assert.equal(ok.json.accepted, true);
  assert.match(notes[0], /1x Moringa Powder 45 gr/);
  assert.match(notes[0], /BELUM dicek/, 'no phone given: the team is warned to verify');

  const wrong = await call(changeApi, { body: { order_id: 'DP-TLG-AAA-111', type: 'address', shipping_address: NEW_ADDRESS, phone: '0000' } }, deps);
  assert.equal(wrong.json.accepted, false);
  assert.equal(wrong.json.reason, 'phone_mismatch');
  assert.equal(notes.length, 1, 'nothing was sent to the team for it');
});

test('a parcel already with the courier cannot be changed here, and the buyer is told who to ask', async () => {
  const shipped = ORDER({ stage: 'shipping', carrier: 'JNE', tracking: 'JNE123456789' });
  const r = await call(changeApi, { body: { order_id: 'DP-TLG-AAA-111', type: 'address', shipping_address: NEW_ADDRESS } }, { orders: orders([shipped]), notify: () => assert.fail('no notification for a refusal') });
  assert.equal(r.json.ok, true);
  assert.equal(r.json.accepted, false);
  assert.equal(r.json.reason, 'already_shipped');
  assert.match(r.json.customer_message, /dikoordinasikan langsung dengan kurir/);
  assert.match(r.json.customer_message, /JNE123456789/);

  const missing = await call(changeApi, { body: { order_id: 'DP-NOPE-999', type: 'address', shipping_address: NEW_ADDRESS } }, { orders: orders([]), notify: () => {} });
  assert.equal(missing.json.ok, false);
  assert.equal(missing.json.error_code, 'not_found');
  assert.match(missing.json.customer_message, /nomor pesanannya/);
});

// ---------------------------------------------------------------- A3: tickets

test('a damaged-product ticket asks for the photo, and the photo arriving updates the same ticket', async () => {
  const notes = [];
  const deps = { notify: (html) => notes.push(html), now: () => Date.parse('2026-12-20T08:00:00Z') };
  const body = { category: 'damaged', order_id: 'DP-TLG-AAA-111', customer: { name: 'Budi', phone: '081234567890' }, description: 'Botol oil bocor di dalam kardus' };
  const r = await call(ticketApi, { body }, deps);
  assert.equal(r.json.ok, true);
  assert.match(r.json.ticket_id, /^TKT-\d{6}-[0-9A-F]{4}$/);
  assert.match(r.json.customer_message, /foto produk dan kemasannya/);
  assert.match(r.json.next_step, /has_photo true/);
  assert.equal(notes.length, 1);
  assert.match(notes[0], /BELUM ada/);

  const withPhoto = await call(ticketApi, { body: { ...body, has_photo: true } }, deps);
  assert.equal(withPhoto.json.ticket_id, r.json.ticket_id);
  assert.equal(withPhoto.json.replayed, true);
  assert.match(withPhoto.json.customer_message, /Foto yang Kakak kirim sudah kami terima/);
  assert.equal(notes.length, 2, 'the team hears that the photo came');
  assert.match(notes[1], /pembaruan/);

  const again = await call(ticketApi, { body: { ...body, has_photo: true } }, deps);
  assert.equal(again.json.ticket_id, r.json.ticket_id);
  assert.equal(notes.length, 2, 'the same thing again tells nobody anything new');
});

test('refund and side-effect tickets: refund is the team\'s, side effects are flagged urgent, and a ticket needs to know whose', async () => {
  const notes = [];
  const deps = { notify: (html) => notes.push(html) };
  const refund = await call(ticketApi, { body: { category: 'refund', order_id: 'DP-TLG-AAA-111', description: 'Minta uang kembali' } }, deps);
  assert.match(refund.json.customer_message, /refund Kakak sudah kami catat dengan nomor tiket TKT-/);
  assert.doesNotMatch(refund.json.customer_message, /foto/i);

  const side = await call(ticketApi, { body: { category: 'side_effect', customer: { phone: '081234567890' }, description: 'Mual setelah minum kapsul' } }, deps);
  assert.match(side.json.customer_message, /tenaga kesehatan/);
  assert.ok(notes.some((n) => /PRIORITAS/.test(n)));

  const nobody = await call(ticketApi, { body: { category: 'lost', description: 'Paket tidak sampai' } }, deps);
  assert.equal(nobody.json.ok, false);
  assert.equal(nobody.json.error_code, 'bad_request');
  const unknown = await call(ticketApi, { body: { category: 'cuci_gudang', order_id: 'x', description: 'x' } }, deps);
  assert.equal(unknown.json.error_code, 'bad_request');
});

// ---------------------------------------------------------------- B4: order status

const NOW = Date.parse('2026-12-20T08:00:00Z');
const worldFor = (orderList, tracker = null) => ({
  now: () => NOW, byId: async (f) => orderList.filter((o) => String(o.id).toLowerCase().includes(String(f).toLowerCase().replace(/^#/, ''))), byTracking: async () => [], recent: async () => orderList,
  stored: async () => null, configured: () => Boolean(tracker), track: async () => tracker,
});
const shopifyOrder = (over = {}) => ({ channel: 'shopify', id: '#17253', createdAt: Math.floor(Date.parse('2026-12-18T04:00:00Z') / 1000), status: 'FULFILLED', stage: 'shipping', total: 411750, buyer: 'Dhini Ardhini', buyerPhone: '+6281234567890', carrier: 'Lion Parcel', tracking: '11LP1794499838883', lines: [{ sku: 'OMC-90-001', name: 'x', qty: 1 }], ...over });

test('every order answer carries the sentence to send, and whether the order may still be changed', async () => {
  const to = await call(statusApi, { body: { order_id: '17253' } }, worldFor([shopifyOrder({ stage: 'to_ship', tracking: '' })]));
  assert.equal(to.json.orders[0].changeable, true);
  assert.match(to.json.customer_message, /^Pembayaran pesanan #17253 sudah kami terima, Kak/);

  const ship = await call(statusApi, { body: { order_id: '17253' } }, worldFor([shopifyOrder()], { status: 'InTransit', histories: [{ status: 'InTransit', message: 'Paket tiba di hub Bandung', date: '2026-12-20T02:00:00.000Z' }] }));
  assert.equal(ship.json.orders[0].changeable, false);
  assert.match(ship.json.customer_message, /Pesanan #17253 sedang dalam pengiriman dengan Lion Parcel, resi 11LP1794499838883\. Posisi terakhir: Paket tiba di hub Bandung \(hari ini, 10:00 WITA\)\./);
  assert.match(ship.json.next_step, /jangan menambah arahan lain/);

  const none = await call(statusApi, { body: { order_id: '99999999' } }, worldFor([]));
  assert.equal(none.json.found, false);
  assert.match(none.json.customer_message, /belum kami temukan/);

  const vague = await call(statusApi, { body: { name: 'Dhini' } }, worldFor([shopifyOrder()]));
  assert.equal(vague.json.needs_confirmation, true);
  assert.match(vague.json.customer_message, /4 digit terakhir nomor HP/);
});

test('a delivered parcel says when and to whom, cleaned of the courier\'s own wording', async () => {
  assert.equal(cleanTrackerMessage('Paketmu telah diterima Kranjang (LAN)'), 'Paket telah diterima oleh Kranjang');
  assert.equal(cleanTrackerMessage('Paket telah diterima oleh Budi (PENERIMA).'), 'Paket telah diterima oleh Budi.');
  const r = await call(statusApi, { body: { order_id: '17253' } }, worldFor([shopifyOrder()], { status: 'Delivered', deliveredAt: '2026-12-20T01:30:00.000Z', histories: [{ status: 'Delivered', message: 'Paketmu telah diterima Kranjang (LAN)', date: '2026-12-20T01:30:00.000Z' }] }));
  const o = r.json.orders[0];
  assert.equal(o.status.stage, 'delivered');
  assert.equal(o.changeable, false);
  assert.equal(o.delivered_at_text, 'hari ini, 09:30 WITA');
  assert.equal(o.received_by_text, 'diterima oleh Kranjang');
  assert.equal(r.json.customer_message, 'Pesanan #17253 tercatat sudah sampai hari ini, 09:30 WITA (diterima oleh Kranjang). Apakah paketnya sudah diterima dengan baik, Kak?');
});

// ---------------------------------------------------------------- B5 / C: the catalog

const storefront = () => [{ handle: 'organic-moringa-capsules', variants: [{ id: 44527085617340, title: '90 Moringa Capsules', price: '455000.00', compare_at_price: null, available: true }] }];

test('the catalog carries the shop\'s details, says what is missing, and flags gifts that do not apply in chat', () => {
  const cfg = { ...defaultConfig(), gifts: [GIFT, { ...GIFT, id: 'promo_only', name: 'Pouch', applies_to: ['kapsul_180'], chat: false }], store: cleanStore({ address: 'Jl. Contoh 1, Makassar', cs_hours: 'Senin-Jumat 09.00-17.00 WITA' }) };
  const { body } = buildCatalog({ storefrontProducts: storefront(), config: cfg, configSource: 'dashboard', now: new Date('2026-12-20T00:00:00Z') });
  assert.equal(body.store.address, 'Jl. Contoh 1, Makassar');
  assert.equal(body.store.open_hours, null);
  assert.deepEqual(body.store.missing, ['maps_url', 'open_hours', 'packing_hours', 'sales_phone']);
  assert.equal(body.gifts.find((g) => g.id === 'hadiah_kapsul_90').applies_to_chat, true);
  assert.equal(body.gifts.find((g) => g.id === 'promo_only').applies_to_chat, false);
  assert.equal(body.products.find((p) => p.key === 'kapsul_180').gift, null, 'a promo-page gift is not the row\'s gift on a chat');
  assert.equal(body.products.find((p) => p.key === 'kapsul_90').gift, 'Moringa Seed Oil 3 ml');
  assert.throws(() => cleanStore({ maps_url: 'javascript:alert(1)' }), /https/);
  assert.throws(() => cleanItem('gifts', { id: 'g1', name: 'G', detail: 'x', chat: 'maybe' }) && cleanStore({ address: 'x'.repeat(301) }), /too long/);
});

test('?keys= and ?q= return only some products, and an unknown key is named rather than dropped', async () => {
  const { body } = buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard', now: new Date('2026-12-20T00:00:00Z') });
  assert.equal(body.products.length, 17);
  assert.deepEqual(filterCatalog(body, { keys: 'kapsul_90,oil_30' }).products.map((p) => p.key), ['kapsul_90', 'oil_30']);
  assert.ok(filterCatalog(body, { q: 'kapsul' }).products.every((p) => /kapsul/i.test(`${p.key} ${p.name}`)));
  assert.deepEqual(filterCatalog(body, { keys: 'kapsul_90,nope' }).unknown_keys, ['nope']);
  assert.equal(filterCatalog(body, {}), body, 'no filter, the same answer');

  process.env.CATALOG_API_KEY = '';
  const live = await call(catalogApi, { method: 'GET', url: '/api/catalog?keys=oil_30', headers: {} }, { load: async () => ({ status: 200, body }) });
  assert.deepEqual(live.json.products.map((p) => p.key), ['oil_30']);
});

// ---------------------------------------------------------------- D: failures

test('no customer sentence admits to a technical problem or promises to come back', () => {
  for (const [code, f] of Object.entries(FAILURES)) {
    assert.doesNotMatch(f.customer_message, TECHNICAL_WORDS, code);
    assert.doesNotMatch(f.customer_message, /tunggu sebentar|ditunggu/i, `${code} promises a follow-up nobody sends`);
  }
  assert.ok(FAILURES.needs_handover, 'the hand-over path is testable without forcing a timeout');
  assert.match(FAILURES.needs_handover.next_step, /human_handover/);
});

test('the hand-over path can be exercised with the test header, and a real hand-over raises an alert with the request id', async () => {
  const forced = await call(quoteApi, { headers: { 'x-api-key': process.env.PAYMENT_API_KEY, 'x-agent-test-fail': 'needs_handover' }, body: {} }, { variants, shipping });
  assert.equal(forced.json.error_code, 'needs_handover');
  assert.equal(forced.json.simulated, true);

  const alerts = [];
  const res = { statusCode: 200, setHeader() {}, end(t) { this.text = t; } };
  const req = Object.assign(Readable.from([]), { method: 'POST', url: '/x', headers: { host: 'h', 'x-api-key': process.env.PAYMENT_API_KEY } });
  await serveAgent({ req, res, endpoint: 'payment-link', methods: ['POST'], log: () => {}, alert: (text, key) => alerts.push({ text, key }), run: async () => { throw new AgentFailure('needs_handover', 'pelanggan minta admin'); } });
  const body = JSON.parse(res.text);
  assert.equal(alerts.length, 1);
  assert.match(alerts[0].text, new RegExp(body.request_id));
  assert.match(alerts[0].text, /payment-link/);
  assert.match(alerts[0].key, new RegExp(body.request_id));
});

test('time and shipping words the buyer reads', () => {
  assert.equal(witaText('2026-12-21T06:05:00.000Z'), 'Senin, 21 Des 2026 14:05 WITA');
  assert.equal(witaText('nonsense'), '');
  assert.equal(shippingLabel('Domestic Shipping'), 'Ongkir (reguler)');
  assert.equal(shippingLabel('JNE YES'), 'Ongkir (JNE YES)');
});
