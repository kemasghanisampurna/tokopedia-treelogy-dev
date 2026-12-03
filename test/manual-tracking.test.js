import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planManualTracking, attachManualTracking, cleanItem, namesAgree, markManualDelivered, MANUAL_WINDOW_DAYS,
} from '../src/shipments/manual.js';
import { trackingAuthorized } from '../api/manual-tracking.js';
import { syncShipments } from '../src/shipments/sync.js';
import { normaliseTracking } from '../src/shipments/klikresi.js';

/**
 * Waybills for WhatsApp parcels, handed over by Receipt Sales. All on fakes: the real route
 * writes live orders, and the real Klik Resi bills per answer.
 */

const NOW = Date.parse('2026-12-03T05:00:00Z');
const sec = (hoursAgo) => Math.floor((NOW - hoursAgo * 3600_000) / 1000);
const dp = (id, phone, { hoursAgo = 5, stage = 'to_ship', tracking = '', carrier = 'Lion Parcel', customer = 'Yani Yani', source = 'DP' } = {}) => ({
  channel: 'manual', id, source, stage, status: 'MANUAL', createdAt: sec(hoursAgo), buyerPhone: phone, customer, buyer: customer, carrier, tracking,
});
const item = (over = {}) => cleanItem({ ref: '1', awb: '11LP1794499838883', courier: 'lion', phone: '+6281234567890', name: 'YANI', ...over });

test('a waybill lands on the open WhatsApp order of the same phone number, whatever way the number was written', () => {
  const [v] = planManualTracking([item({ phone: '0812-3456-7890' })], [dp('DP-1', '081234567890')], { now: NOW });
  assert.equal(v.outcome, 'attach');
  assert.equal(v.orderId, 'DP-1');
  assert.equal(v.carrier, 'Lion Parcel');
});

test('the label\'s courier wins over the one typed on the order, a same-courier name is kept as typed', () => {
  const [a] = planManualTracking([item({ awb: 'JD0605968343', courier: 'jnt' })], [dp('DP-1', '081234567890', { carrier: 'Lion Parcel' })], { now: NOW });
  assert.equal(a.carrier, 'J&T');
  const [b] = planManualTracking([item({ awb: 'CM52959065211', courier: 'jne' })], [dp('DP-1', '081234567890', { carrier: 'JNE' })], { now: NOW });
  assert.equal(b.carrier, 'JNE');
});

test('asking twice changes nothing: a waybill already on an order is "already"', () => {
  const [v] = planManualTracking([item()], [dp('DP-1', '081234567890', { stage: 'shipping', tracking: '11LP1794499838883' })], { now: NOW });
  assert.equal(v.outcome, 'already');
  assert.equal(v.orderId, 'DP-1');
});

test('no open order is not_found, and says when the number already has another waybill', () => {
  const [none] = planManualTracking([item()], [], { now: NOW });
  assert.equal(none.outcome, 'not_found');
  const [other] = planManualTracking([item()], [dp('DP-1', '081234567890', { stage: 'shipping', tracking: '11LP0000000000001' })], { now: NOW });
  assert.equal(other.outcome, 'not_found');
  assert.match(other.note, /DP-1.*11LP0000000000001/);
});

test('only typed-in sources that ship, alive and inside the window, can take a waybill', () => {
  const orders = [
    dp('DW-1', '081234567890', { source: 'DW' }),
    dp('DP-2', '081234567890', { stage: 'cancelled' }),
    dp('DP-3', '081234567890', { hoursAgo: (MANUAL_WINDOW_DAYS + 1) * 24 }),
    { ...dp('X', '081234567890'), channel: 'shopify' },
  ];
  assert.equal(planManualTracking([item()], orders, { now: NOW })[0].outcome, 'not_found');
  assert.equal(planManualTracking([item()], [dp('RS-1', '081234567890', { source: 'RS' })], { now: NOW })[0].orderId, 'RS-1');
});

test('a buyer with two open parcels gets one waybill each, newest first, and the name narrows a shared number', () => {
  const orders = [dp('DP-NEW', '081234567890', { hoursAgo: 2 }), dp('DP-OLD', '081234567890', { hoursAgo: 28 * 24 })];
  const [single] = planManualTracking([item()], orders, { now: NOW });
  assert.equal(single.orderId, 'DP-NEW', 'a month-old open order is likelier forgotten than this label\'s');
  const plan = planManualTracking([item({ ref: 'a' }), item({ ref: 'b', awb: '11LP1794499838884' })], orders, { now: NOW });
  assert.deepEqual(plan.map((p) => p.orderId), ['DP-NEW', 'DP-OLD']);
  assert.match(plan[0].note, /2 order terbuka/);

  const family = [dp('DP-A', '081234567890', { hoursAgo: 30, customer: 'Budi Santoso' }), dp('DP-B', '081234567890', { hoursAgo: 2, customer: 'Yani Yani' })];
  assert.equal(planManualTracking([item({ name: 'IBU YANI' })], family, { now: NOW })[0].orderId, 'DP-B');
});

test('a waybill already on a Shopify parcel never lands on a WhatsApp order of the same number', () => {
  const taken = new Map([['11LP1794499838883', 'shopify #14950']]);
  const [v] = planManualTracking([item()], [dp('DP-1', '081234567890')], { now: NOW, taken });
  assert.equal(v.outcome, 'not_found');
  assert.match(v.note, /shopify #14950/);
});

test('unusable items are named, never guessed', () => {
  assert.equal(cleanItem({ awb: 'x y', courier: 'lion', phone: '0812' }).error, 'nomor resi tidak valid');
  assert.match(cleanItem({ awb: '11LP1794499838883', courier: 'sicepat', phone: '081234567890' }).error, /kurir/);
  assert.match(cleanItem({ awb: '11LP1794499838883', courier: 'lion', phone: '123' }).error, /HP/);
  assert.equal(planManualTracking([cleanItem({ awb: '', courier: 'lion' })], [], { now: NOW })[0].outcome, 'invalid');
});

test('names agree loosely: titles dropped, a shared word or prefix is enough', () => {
  assert.ok(namesAgree('IBU SITI AMINAH', 'Siti'));
  assert.ok(namesAgree('Kak Yan', 'Yani Yani'));
  assert.ok(!namesAgree('Budi', 'Yani'));
  assert.ok(!namesAgree('', 'Yani'));
});

test('attached means read back: the stored order carries the waybill and is Dikirim', async () => {
  const store = new Map([['DP-1', dp('DP-1', '081234567890')]]);
  const deps = {
    now: NOW,
    readOrders: async () => [...store.values()],
    save: async (orders) => { for (const o of orders) store.set(o.id, o); return { rejected: [] }; },
    readBack: async (sel) => sel.map((s) => store.get(s.id)),
  };
  const out = await attachManualTracking([{ ref: '1', awb: '11lp1794499838883', courier: 'lion', phone: '081234567890', name: 'Yani' }], deps);
  assert.equal(out.attached, 1);
  assert.equal(out.results[0].outcome, 'attached');
  const saved = store.get('DP-1');
  assert.equal(saved.tracking, '11LP1794499838883');
  assert.equal(saved.stage, 'shipping');
  assert.equal(saved.carrier, 'Lion Parcel');
  assert.equal(saved.shippedAt, Math.floor(NOW / 1000));
  assert.ok(!('order' in out.results[0]), 'the full order is not echoed back');

  // Second blast of the same label: nothing written.
  let writes = 0;
  const again = await attachManualTracking([{ ref: '1', awb: '11LP1794499838883', courier: 'lion', phone: '081234567890' }], { ...deps, save: async () => { writes += 1; return { rejected: [] }; } });
  assert.equal(again.results[0].outcome, 'already');
  assert.equal(writes, 0);
});

test('a write the database does not show is unconfirmed, a refused one failed; dry-run writes nothing', async () => {
  const orders = [dp('DP-1', '081234567890')];
  const base = { now: NOW, readOrders: async () => orders };
  const silent = await attachManualTracking([{ awb: '11LP1794499838883', courier: 'lion', phone: '081234567890' }], { ...base, save: async () => ({ rejected: [] }), readBack: async () => orders });
  assert.equal(silent.results[0].outcome, 'unconfirmed');
  assert.equal(silent.attached, 0);
  const refused = await attachManualTracking([{ awb: '11LP1794499838883', courier: 'lion', phone: '081234567890' }], { ...base, save: async () => ({ rejected: [{ id: 'DP-1', error: 'nope' }] }), readBack: async () => [] });
  assert.equal(refused.results[0].outcome, 'failed');
  let wrote = false;
  const dry = await attachManualTracking([{ awb: '11LP1794499838883', courier: 'lion', phone: '081234567890' }], { ...base, dryRun: true, save: async () => { wrote = true; }, readBack: async () => [] });
  assert.equal(dry.results[0].outcome, 'attach');
  assert.equal(wrote, false);
});

test('the route needs its secret: unset answers 503, wrong or short answers 401', () => {
  const secret = 'x'.repeat(32);
  assert.equal(trackingAuthorized('Bearer ' + secret, ''), null);
  assert.equal(trackingAuthorized('Bearer short', 'short'), null);
  assert.equal(trackingAuthorized('Bearer ' + secret, secret), true);
  assert.equal(trackingAuthorized(secret, secret), true);
  assert.equal(trackingAuthorized('Bearer ' + 'y'.repeat(32), secret), false);
  assert.equal(trackingAuthorized(undefined, secret), false);
});

test('Terkirim only on the same waybill, and only when read back', async () => {
  let order = dp('DP-1', '081234567890', { stage: 'shipping', tracking: '11LP1794499838883' });
  const deps = { read: async () => order, save: async ([o]) => { order = o; return { rejected: [] }; } };
  assert.deepEqual(await markManualDelivered('DP-1', { awb: '11LP1794499838883', happenedAt: '2026-12-05T07:00:00Z' }, deps), { outcome: 'confirmed' });
  assert.equal(order.stage, 'delivered');
  assert.equal(order.deliveredAt, Math.floor(Date.parse('2026-12-05T07:00:00Z') / 1000));

  const other = dp('DP-2', '081234567890', { stage: 'shipping', tracking: 'JD0605968343' });
  const r = await markManualDelivered('DP-2', { awb: '11LP1794499838883' }, { read: async () => other, save: async () => assert.fail('must not write') });
  assert.equal(r.outcome, 'failed');

  const stuck = dp('DP-3', '081234567890', { stage: 'shipping', tracking: '11LP1794499838883' });
  const u = await markManualDelivered('DP-3', { awb: '11LP1794499838883' }, { read: async () => stuck, save: async () => ({ rejected: [] }) });
  assert.equal(u.outcome, 'unconfirmed');
});

test('the daily pull tracks WhatsApp parcels too, without asking Shopify, and marks them Terkirim', async () => {
  const hoursAgoIso = (h) => new Date(NOW - h * 3600_000).toISOString();
  const manual = [
    { channel: 'manual', orderId: 'DP-1', gid: null, awb: '11LP1794499838883', carrier: 'Lion Parcel', createdAt: hoursAgoIso(100), stage: 'shipping', shippedAt: hoursAgoIso(72) },
    { channel: 'manual', orderId: 'DP-2', gid: null, awb: '11LP1794499838884', carrier: 'Lion Parcel', createdAt: hoursAgoIso(30), stage: 'shipping', shippedAt: hoursAgoIso(10) },
    { channel: 'manual', orderId: 'DP-3', gid: null, awb: '11LP1794499838885', carrier: 'Lion Parcel', createdAt: hoursAgoIso(200), stage: 'delivered', shippedAt: hoursAgoIso(190) },
  ];
  const tracked = [];
  const marked = [];
  let shopifyAsked = 0;
  const saved = new Map();
  const r = await syncShipments({
    now: NOW,
    readShipments: async () => [],
    readManual: async () => manual.map((m) => ({ ...m })),
    readRows: async () => new Map(),
    saveRows: async (rows) => { for (const x of rows) saved.set(x.order_id, x); return rows.length; },
    readShopify: async () => { shopifyAsked += 1; return new Map(); },
    balance: async () => 1000,
    track: async (awb, courier) => {
      tracked.push([awb, courier]);
      return normaliseTracking({ status: 'Delivered', histories: [{ status: 'Delivered', message: 'diterima', date: '2026-12-02T07:00:00Z' }] });
    },
    mark: async () => assert.fail('Shopify is never asked about a WhatsApp parcel'),
    markManual: async (id, ev) => { marked.push([id, ev.awb, ev.happenedAt]); return { outcome: 'confirmed' }; },
  });
  assert.equal(r.manual, 3);
  assert.equal(shopifyAsked, 0);
  assert.deepEqual(tracked, [['11LP1794499838883', 'lion']], 'DP-2 is too fresh, DP-3 already delivered');
  assert.equal(r.skipped.tooFresh, 1);
  assert.equal(r.skipped.finished, 1);
  assert.deepEqual(marked, [['DP-1', '11LP1794499838883', '2026-12-02T07:00:00.000Z']]);
  assert.equal(saved.get('DP-1').channel, 'manual');
  assert.equal(saved.get('DP-1').shopify_status, 'DELIVERED');
  assert.ok(saved.get('DP-1').shopify_marked_at);
});
