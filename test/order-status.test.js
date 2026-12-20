import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanLookup, lookupOrders, LookupError, statusText, trackerText, resetTrackerState } from '../src/order-status.js';
import { KlikResiError } from '../src/shipments/klikresi.js';
import handler from '../api/order-status.js';

/**
 * What the WhatsApp bot may tell a buyer about an order and its parcel.
 *
 * The data is ours (the omnichannel orders), not Jubelio's; where the parcel is comes from
 * Klik Resi. Fakes sit at the two boundaries only: the order readers and the paid courier call.
 */

const NOW = Date.parse('2026-12-20T08:00:00Z');
const epoch = (iso) => Math.floor(Date.parse(iso) / 1000);

const order = (over = {}) => ({
  channel: 'shopify', id: '#17253', createdAt: epoch('2026-12-18T04:00:00Z'), status: 'FULFILLED', stage: 'shipping',
  total: 411750, buyer: 'Dhini Ardhini', buyerPhone: '+6281234567890', buyerEmail: 'dhini@example.com',
  shipTo: 'Jl. Melati No. 5, Bandung', carrier: 'Lion Parcel', tracking: '11LP1794499838883',
  lines: [{ sku: 'kapsul_90', name: 'Moringa Capsules 90 kapsul', qty: 1 }], ...over,
});

const world = (orders = [order()], { tracker, stored = null, configured = true } = {}) => {
  const calls = { track: [], byId: [], recent: 0 };
  return {
    calls,
    deps: {
      now: () => NOW,
      byId: async (fragment) => { calls.byId.push(fragment); return orders.filter((o) => String(o.id).toLowerCase().includes(String(fragment).toLowerCase().replace(/^#/, ''))); },
      byTracking: async (awb) => orders.filter((o) => o.tracking === awb),
      recent: async () => { calls.recent += 1; return orders; },
      stored: async () => stored,
      configured: () => configured,
      track: async (awb, courier) => {
        calls.track.push([awb, courier]);
        if (tracker instanceof Error) throw tracker;
        return tracker ?? { status: 'InTransit', deliveredAt: null, histories: [
          { status: 'InTransit', message: 'Paket tiba di hub Bandung', date: '2026-12-20T02:00:00.000Z' },
          { status: 'InfoReceived', message: 'Paket diterima kurir', date: '2026-12-18T09:00:00.000Z' },
        ] };
      },
    },
  };
};

test.beforeEach(() => resetTrackerState());

// --- the question ---------------------------------------------------------------------

test('an order number or a name is required, and the refusal says what to send', () => {
  assert.throws(() => cleanLookup({}), (e) => e instanceof LookupError && /order_id|name/.test(e.message));
  assert.throws(() => cleanLookup({ order_id: '12' }), /4 karakter/);
  assert.throws(() => cleanLookup({ name: 'Al' }), /3 huruf/);
});

test('the same question under the names Qontak and the old API used', () => {
  for (const key of ['order_id', 'order_no', 'no_pesanan', 'kode_pesanan', 'salesorder_no']) {
    assert.equal(cleanLookup({ [key]: ' #17253 ' }).orderId, '#17253', key);
  }
  for (const key of ['name', 'nama', 'customer_name']) assert.equal(cleanLookup({ [key]: 'Dhini Ardhini' }).name, 'Dhini Ardhini', key);
});

test('channels are understood the way customers say them', () => {
  const ch = (channel) => cleanLookup({ name: 'Dhini', channel }).channel;
  assert.equal(ch('Tokped'), 'tokopedia');
  assert.equal(ch('toped'), 'tokopedia');
  assert.equal(ch('tik tok'), 'tiktok_shop');
  assert.equal(ch('Shopee'), 'shopee');
  assert.equal(ch('website'), 'shopify');
  assert.equal(ch('WA'), 'manual');
  assert.throws(() => ch('lazadaa'), /channel/);
  assert.equal(cleanLookup({ name: 'Dhini' }).channel, '');
});

test('a date is read as dd/mm/yyyy, yyyy-mm-dd, hari ini or kemarin', () => {
  const d = (date) => cleanLookup({ name: 'Dhini', date }, { now: NOW }).date;
  assert.equal(d('18/12/2026'), '2026-12-18');
  assert.equal(d('2026-12-18'), '2026-12-18');
  assert.equal(d('kemarin'), '2026-12-19');
  assert.equal(d('hari ini'), '2026-12-20');
  assert.throws(() => d('besok lusa'), /tanggal/);
});

// --- by order number --------------------------------------------------------------------

test('an order is found by its number and answered in the buyer\'s language', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(out.found, true);
  assert.equal(out.count, 1);
  const o = out.orders[0];
  assert.equal(o.order_id, '#17253');
  assert.equal(o.channel, 'shopify');
  assert.equal(o.status.stage, 'shipping');
  assert.equal(o.status.text, statusText('shipping'));
  assert.match(o.status.text, /pengiriman/i);
  assert.equal(o.total, 411750);
  assert.deepEqual(o.items, [{ name: 'Moringa Capsules 90 kapsul', quantity: 1 }]);
  assert.match(o.ordered_at_text, /WITA/);
});

test('a buyer\'s phone, email and address are never in an answer', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  const text = JSON.stringify(out);
  assert.ok(!text.includes('+6281234567890'));
  assert.ok(!text.includes('81234567890'));
  assert.ok(!text.includes('dhini@example.com'));
  assert.ok(!text.includes('Melati'));
  assert.equal(out.orders[0].buyer, 'Dhini A.');
});

test('an unknown number is a clean "not found", not an error', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '99999' }), deps);
  assert.deepEqual([out.found, out.count, out.orders], [false, 0, []]);
  assert.match(out.message, /tidak ditemukan/i);
});

test('an exact id wins over longer ids that merely contain it', async () => {
  const { deps } = world([order({ id: '17253' }), order({ id: '172530', buyer: 'Orang Lain' })]);
  const out = await lookupOrders(cleanLookup({ order_id: '17253' }), deps);
  assert.equal(out.count, 1);
  assert.equal(out.orders[0].order_id, '17253');
});

// --- the parcel ---------------------------------------------------------------------------

test('a parcel in transit is asked about once, by the courier it belongs to', async () => {
  const { deps, calls } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.deepEqual(calls.track, [['11LP1794499838883', 'lion']]);
  const t = out.orders[0].shipping;
  assert.equal(t.courier, 'Lion Parcel');
  assert.equal(t.tracking_number, '11LP1794499838883');
  assert.equal(t.tracker.source, 'klikresi');
  assert.equal(t.tracker.status, 'InTransit');
  assert.equal(t.tracker.status_text, trackerText('InTransit'));
  assert.equal(t.tracker.history.length, 2);
  assert.equal(t.tracker.history[0].message, 'Paket tiba di hub Bandung');
});

test('a parcel asked about again within half an hour costs nothing', async () => {
  const { deps, calls } = world();
  await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(calls.track.length, 1);
});

test('a journey stored in the last few hours is used instead of paying again', async () => {
  const stored = { status: 'OutForDelivery', last_message: 'Kurir menuju alamat', histories: [{ status: 'OutForDelivery', message: 'Kurir menuju alamat', date: '2026-12-20T06:00:00.000Z' }], checked_at: '2026-12-20T05:00:00.000Z', delivered_at: null };
  const { deps, calls } = world([order()], { stored });
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(calls.track.length, 0);
  assert.equal(out.orders[0].shipping.tracker.status, 'OutForDelivery');
});

test('a stored journey older than six hours is refreshed', async () => {
  const stored = { status: 'InTransit', histories: [], checked_at: '2026-12-19T20:00:00.000Z' };
  const { deps, calls } = world([order()], { stored });
  await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(calls.track.length, 1);
});

test('no paid question for a parcel whose answer the order already knows', async () => {
  for (const stage of ['unpaid', 'to_ship', 'delivered', 'completed', 'cancelled', 'returned', 'refunded']) {
    const { deps, calls } = world([order({ stage })]);
    const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
    assert.equal(calls.track.length, 0, stage);
    assert.equal(out.orders[0].shipping.tracker, null, stage);
  }
});

test('a courier we cannot place is not guessed at', async () => {
  const { deps, calls } = world([order({ carrier: 'GrabExpress', tracking: 'https://grab.example/x' })]);
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(calls.track.length, 0);
  assert.equal(out.orders[0].shipping.tracker, null);
});

test('a courier that does not know the waybill yet says so plainly', async () => {
  const { deps } = world([order()], { tracker: new KlikResiError('tracking information not found or expired', { status: 400 }) });
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(out.orders[0].shipping.tracker.status, 'NotFound');
  assert.match(out.orders[0].shipping.tracker.status_text, /belum ada update/i);
});

test('Klik Resi down or unpaid never takes the order answer with it', async () => {
  for (const error of [new KlikResiError('HTTP 500', { status: 500 }), new KlikResiError('saldo tidak cukup', { status: 402 })]) {
    resetTrackerState();
    const { deps } = world([order()], { tracker: error });
    const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
    assert.equal(out.found, true);
    assert.equal(out.orders[0].shipping.tracker.status, 'Unavailable');
    assert.ok(!JSON.stringify(out).includes('saldo'), 'the vendor\'s message is not for the buyer');
  }
});

test('without a Klik Resi key the answer still comes, without the tracker', async () => {
  const { deps, calls } = world([order()], { configured: false });
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(out.found, true);
  assert.equal(calls.track.length, 0);
  assert.equal(out.orders[0].shipping.tracker.status, 'Unavailable');
});

test('a daily ceiling stops a runaway from spending the balance', async () => {
  const many = Array.from({ length: 1 }, () => order());
  const { deps, calls } = world(many);
  deps.dailyLimit = 2;
  for (let i = 0; i < 4; i += 1) {
    resetTrackerState({ keepBudget: true });
    deps.byId = async () => [order({ id: `#2000${i}`, tracking: `11LP17944998388${i}0` })];
    await lookupOrders(cleanLookup({ order_id: `#2000${i}` }), deps);
  }
  assert.equal(calls.track.length, 2);
});

// --- by name ------------------------------------------------------------------------------

test('a name that fits one buyer opens that buyer\'s orders', async () => {
  const { deps } = world([order(), order({ id: '#17001', buyer: 'Budi Santoso', tracking: '' , stage: 'completed' })]);
  const out = await lookupOrders(cleanLookup({ name: 'Dhini Ardhini' }), deps);
  assert.equal(out.found, true);
  assert.equal(out.is_ambiguous, false);
  assert.equal(out.confidence, 'exact');
  assert.deepEqual(out.orders.map((o) => o.order_id), ['#17253']);
});

test('a typo still finds the buyer, but only as a candidate to confirm', async () => {
  const { deps, calls } = world();
  const out = await lookupOrders(cleanLookup({ name: 'Dhinni Ardhnii' }), deps);
  assert.equal(out.confidence, 'probable');
  assert.equal(out.needs_confirmation, true);
  assert.equal(calls.track.length, 0, 'no paid question for a guess');
  assert.equal(out.orders[0].total, undefined, 'a guess does not reveal the order');
  assert.equal(out.orders[0].buyer, 'Dhini A.');
});

test('two different buyers with the same name are never guessed between', async () => {
  const { deps, calls } = world([
    order({ id: '#1', buyer: 'Komang Rahayu', buyerPhone: '+6281111112222', tracking: '11LP1000000000001' }),
    order({ id: '#2', buyer: 'Komang Rahayu', buyerPhone: '+6283333334444', tracking: '11LP1000000000002' }),
  ]);
  const out = await lookupOrders(cleanLookup({ name: 'Komang Rahayu' }), deps);
  assert.equal(out.is_ambiguous, true);
  assert.equal(calls.track.length, 0);
  for (const o of out.orders) { assert.equal(o.total, undefined); assert.equal(o.shipping, undefined); }
  assert.match(out.message, /nomor pesanan|4 digit/i);
});

test('the last digits of the phone settle which Komang it is', async () => {
  const { deps } = world([
    order({ id: '#1', buyer: 'Komang Rahayu', buyerPhone: '+6281111112222', tracking: '11LP1000000000001' }),
    order({ id: '#2', buyer: 'Komang Rahayu', buyerPhone: '+6283333334444', tracking: '11LP1000000000002' }),
  ]);
  const out = await lookupOrders(cleanLookup({ name: 'Komang Rahayu', phone: '0833-3333-4444' }), deps);
  assert.equal(out.is_ambiguous, false);
  assert.deepEqual(out.orders.map((o) => o.order_id), ['#2']);
  const last4 = await lookupOrders(cleanLookup({ name: 'Komang Rahayu', phone: '2222' }), deps);
  assert.deepEqual(last4.orders.map((o) => o.order_id), ['#1']);
});

test('the date and the channel narrow a name search', async () => {
  const orders = [
    order({ id: '#1', buyer: 'Komang Rahayu', createdAt: epoch('2026-12-10T04:00:00Z'), tracking: '' }),
    order({ id: 'SP1', channel: 'shopee', buyer: 'Komang Rahayu', createdAt: epoch('2026-12-18T04:00:00Z'), tracking: '' }),
  ];
  const { deps } = world(orders);
  const byDate = await lookupOrders(cleanLookup({ name: 'Komang Rahayu', date: '10/12/2026' }, { now: NOW }), deps);
  assert.deepEqual(byDate.orders.map((o) => o.order_id), ['#1']);
  const byChannel = await lookupOrders(cleanLookup({ name: 'Komang Rahayu', channel: 'shopee' }), deps);
  assert.deepEqual(byChannel.orders.map((o) => o.order_id), ['SP1']);
});

test('a name nobody has is a clean "not found"', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ name: 'Zzyzx Qwerty' }), deps);
  assert.equal(out.found, false);
});

// --- the endpoint -------------------------------------------------------------------------

const call = async (method, body, { key = 'k'.repeat(24) } = {}) => {
  process.env.PAYMENT_API_KEY = 'k'.repeat(24);
  const chunks = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const req = { method, headers: key ? { 'x-api-key': key } : {}, [Symbol.asyncIterator]: async function* () { yield* chunks; } };
  const res = { headers: {}, setHeader(k, v) { this.headers[k] = v; }, end(text) { this.text = text; } };
  const { deps } = world();
  await handler(req, res, deps);
  return { status: res.statusCode, body: res.text ? JSON.parse(res.text) : null, headers: res.headers };
};

test('the endpoint wants the key, a POST, and a question', async () => {
  assert.equal((await call('POST', { order_id: '#17253' }, { key: 'wrong' })).status, 401);
  assert.equal((await call('POST', { order_id: '#17253' }, { key: '' })).status, 401);
  assert.equal((await call('GET')).status, 405);
  const empty = await call('POST', {});
  assert.equal(empty.status, 200);
  assert.equal(empty.body.ok, false);
  assert.equal(empty.body.error_code, 'bad_request');
  assert.match(empty.body.error, /order_id|name/);
  assert.ok(empty.body.next_step && empty.body.customer_message);
});

test('the endpoint answers, with a summary the bot can read out, and caches nothing', async () => {
  const out = await call('POST', { order_id: '#17253' });
  assert.equal(out.status, 200);
  assert.equal(out.body.ok, true);
  assert.equal(out.headers['Cache-Control'], 'no-store');
  assert.match(out.body.summary, /#17253/);
  assert.match(out.body.summary, /Lion Parcel/);
  assert.match(out.body.summary, /11LP1794499838883/);
});

// --- the guide on the AI Agent menu -----------------------------------------------------------

import { renderAgent } from '../src/pages/agent.js';
import { loadAgentConfig } from '../src/agent/config-store.js';

const guide = async (klikresi) => renderAgent({
  catalog: { status: 503, body: {}, warnings: [] }, meta: await loadAgentConfig(), endpoint: 'https://api.example/api/catalog', keyed: true,
  keys: [], klikresi, today: '2026-12-20', user: { id: 'o', email: 'o@x.id', name: 'O', role: 'owner', status: 'active' }, csrf: 'c', flash: null,
  range: { preset: '7d', from: '2026-12-14', to: '2026-12-20', label: '7 hari', clamped: false }, errors: {}, shopeeShop: null, generatedAt: Date.now(),
});

test('the AI Agent menu carries the order status flow, with the words the API really uses', async () => {
  const html = await guide(true);
  assert.match(html, /id="ag-h-flow"/);
  assert.match(html, /get_order_status/);
  assert.match(html, /\/api\/order-status/);
  assert.ok(html.includes(statusText('shipping')), 'the stage wording on the page is the API\'s');
  assert.ok(html.includes(trackerText('InTransit')));
  assert.match(html, /Klik Resi connected/);
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(body);
});

test('the guide says plainly when the Klik Resi key is missing, and never shows a key', async () => {
  const html = await guide(false);
  assert.match(html, /Klik Resi not set/);
  assert.match(html, /KLIKRESI_API_KEY/);
  assert.ok(!/[0-9a-f]{32,}/i.test(html.replace(/csrf[^"]*"[^"]*"/g, '')), 'a long secret-looking value is on the page');
});


// --- made for a model to read -----------------------------------------------------------------

test('a buyer who pastes the waybill number is found by it', async () => {
  const { deps } = world();
  const q = cleanLookup({ resi: ' 11LP1794499838883 ' });
  assert.equal(q.resi, '11LP1794499838883');
  const out = await lookupOrders(q, deps);
  assert.equal(out.found, true);
  assert.equal(out.orders[0].order_id, '#17253');
  const none = await lookupOrders(cleanLookup({ no_resi: 'JD0000000000' }), deps);
  assert.equal(none.found, false);
  assert.throws(() => cleanLookup({ awb: 'AB1' }), /resi/);
});

test('the answer opens with what to say and what to do next, before any data', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.deepEqual(Object.keys(out).slice(0, 3), ['ok', 'summary', 'next_step']);
  assert.ok(out.next_step.length > 20);
});

test('every situation tells the bot its next move, in plain words and without technical talk', async () => {
  const next = async (orders, q, opts) => { resetTrackerState(); return (await lookupOrders(cleanLookup(q), world(orders, opts).deps)).next_step; };
  assert.match(await next([order()], { order_id: '99999' }), /nomor pesanan/i);
  assert.match(await next([order({ stage: 'cancelled' })], { order_id: '#17253' }), /tim CS/i);
  assert.match(await next([order({ stage: 'unpaid', tracking: '' })], { order_id: '#17253' }), /pembayaran/i);
  assert.match(await next([order({ stage: 'to_ship', tracking: '' })], { order_id: '#17253' }), /belum diserahkan/i);
  assert.match(await next([order({ stage: 'delivered' })], { order_id: '#17253' }), /diterima/i);
  assert.match(await next([order()], { order_id: '#17253' }), /jangan.*tanggal|tanpa.*tanggal/i);
  const noNews = await next([order()], { order_id: '#17253' }, { tracker: new KlikResiError('tracking information not found or expired', { status: 400 }) });
  assert.match(noNews, /belum muncul/i);
  const down = await next([order()], { order_id: '#17253' }, { tracker: new KlikResiError('HTTP 500', { status: 500 }) });
  assert.match(down, /coba lagi/i);
  assert.ok(!/error|gagal|klik ?resi|api/i.test(down), 'the bot is not told to say anything technical');
  const stuck = await next([order()], { order_id: '#17253' }, { tracker: { status: 'FailedAttempt', deliveredAt: null, histories: [{ status: 'FailedAttempt', message: 'Penerima tidak di tempat', date: '2026-12-20T02:00:00.000Z' }] } });
  assert.match(stuck, /tim CS/i);
  const ambiguous = await next([order({ id: '#1', buyer: 'Komang Rahayu', buyerPhone: '+6281111112222' }), order({ id: '#2', buyer: 'Komang Rahayu', buyerPhone: '+6283333334444' })], { name: 'Komang Rahayu' });
  assert.match(ambiguous, /4 digit/i);
});

test('times read the way a person says them: today, yesterday, then the date', async () => {
  const { deps } = world();
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  const t = out.orders[0].shipping.tracker;
  assert.equal(t.last_update_text, 'hari ini, 10:00 WITA');
  assert.equal(t.history[1].at_text, '18 Des, 17:00 WITA');
  assert.equal(out.orders[0].ordered_ago, '2 hari lalu');
  assert.match(out.summary, /hari ini, 10:00 WITA/);
});

test('the guide hands over text to paste into Qontak, and it names every parameter the API reads', async () => {
  const html = await guide(true);
  for (const field of ['order_id', 'resi', 'name', 'phone', 'date', 'channel']) assert.match(html, new RegExp(`id="ag-flow-params"[^>]*>[^<]*${field} `), field);
  assert.match(html, /id="ag-flow-desc"/);
  assert.match(html, /next_step/);
  assert.match(html, /id="ag-flow-replies"/);
});

test('a first name alone never opens an order (#17228 found by "Krisna")', async () => {
  const { deps, calls } = world([order({ id: '#17228', buyer: 'Krisna Sudarma', tracking: '', stage: 'to_ship' })]);
  const out = await lookupOrders(cleanLookup({ name: 'Krisna', date: 'kemarin', channel: 'shopify' }, { now: NOW }), deps);
  assert.equal(out.needs_confirmation, true);
  assert.equal(out.confidence, 'partial');
  assert.equal(out.orders[0].order_id, undefined, 'the candidate does not name the order');
  assert.equal(out.orders[0].total, undefined);
  assert.equal(out.orders[0].buyer, 'Krisna S.');
  assert.match(out.next_step, /4 digit/);
  assert.equal(calls.track.length, 0);
});

test('the whole name, or the phone\'s last digits, is what opens it', async () => {
  const buyer = order({ id: '#17228', buyer: 'Krisna Sudarma', buyerPhone: '+6281999887766', tracking: '', stage: 'to_ship' });
  const whole = await lookupOrders(cleanLookup({ name: 'Krisna Sudarma' }), world([buyer]).deps);
  assert.deepEqual(whole.orders.map((o) => o.order_id), ['#17228']);
  const phone = await lookupOrders(cleanLookup({ name: 'Krisna', phone: '7766' }), world([buyer]).deps);
  assert.deepEqual(phone.orders.map((o) => o.order_id), ['#17228']);
  const partialName = await lookupOrders(cleanLookup({ name: 'Krisna Sud' }), world([buyer]).deps);
  assert.equal(partialName.needs_confirmation, true);
});

test('an order line is named as the catalog names it, with its key', async () => {
  const { deps } = world([order({ lines: [{ sku: 'OMC-270-001', name: 'Organic Moringa Capsules', variant: '3 months', qty: 1 }, { sku: 'GFT-MYST-001', name: 'Moringa  Seed Oil 3ml', variant: 'Default Title', qty: 1 }] })]);
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.deepEqual(out.orders[0].items, [
    { key: 'kapsul_270', name: 'Moringa Capsules 270 kapsul (3 bulan)', quantity: 1 },
    { name: 'Moringa Seed Oil 3ml', quantity: 1 },
  ]);
});

test('the courier\'s hub codes are readable in the journey', async () => {
  const { deps } = world([order()], { tracker: { status: 'InTransit', deliveredAt: null, histories: [{ status: 'InTransit', message: 'Paket akan dikirimkan ke JKT_GATEWAY. Mobil.', date: '2026-12-20T02:00:00.000Z' }] } });
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  assert.equal(out.orders[0].shipping.tracker.history[0].message, 'Paket akan dikirimkan ke hub Jakarta.');
});

test('when the courier says delivered, the order says delivered - not "in transit" beside "received"', async () => {
  const { deps } = world([order()], { tracker: { status: 'Delivered', deliveredAt: '2026-12-20T06:02:00.000Z', histories: [{ status: 'Delivered', message: 'Paketmu telah diterima', date: '2026-12-20T06:02:00.000Z' }] } });
  const out = await lookupOrders(cleanLookup({ order_id: '#17253' }), deps);
  const o = out.orders[0];
  assert.equal(o.status.stage, 'delivered');
  assert.equal(o.status.text, statusText('delivered'));
  assert.ok(!/dalam pengiriman/i.test(out.summary), out.summary);
  assert.match(out.next_step, /diterima/);
});
