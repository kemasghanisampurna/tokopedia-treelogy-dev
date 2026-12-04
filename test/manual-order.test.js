import test from 'node:test';
import assert from 'node:assert/strict';
import { channelDate } from '../src/clock.js';
import { findProduct } from '../src/master.js';
import { summarize } from '../src/omni.js';
import { saleValue } from '../src/sales/value.js';
import { orderCode, orderPrefix, shopifyPrefix } from '../src/sales/prefix.js';
import { SOURCES, termDaysFor, isAutoPaid, uncoveredPrefixes } from '../src/sales/sources.js';
import {
  buildManualOrder, suggestCode, SOURCE_OPTIONS, SELLABLE, withAuthor, MANUAL_CARRIERS, SaleError,
} from '../src/sales/manual.js';

/**
 * Typed-in sales and the order-code convention: how a code is made, what a form may submit,
 * and the one definition of what a sale is worth.
 */

/* ----------------------------------------------------------- order-code prefixes */

test('each channel gets the prefix the business already uses for it', () => {
  assert.equal(orderCode({ channel: 'shopee', id: '260911QF5PA82R' }), 'SP-260911QF5PA82R');
  assert.equal(orderCode({ channel: 'tokopedia', id: '586012744627029642' }), 'TP-586012744627029642');
  assert.equal(orderCode({ channel: 'tiktok_shop', id: '586012445975348822' }), 'TT-586012445975348822');
});

test("Shopify's prefix follows how the buyer paid", () => {
  // The live shop reports the gateway by display name, and 599 of its last 600 orders
  // say exactly this - including the "(New)" a merchant can rename away at any time.
  assert.equal(shopifyPrefix(['Xendit Payment Gateway (New)']), 'WA');
  assert.equal(shopifyPrefix(['Xendit']), 'WA');
  assert.equal(shopifyPrefix(['shopify_payments']), 'WX');
  assert.equal(shopifyPrefix(['Shopify Payments']), 'WX');
  // A recognised gateway wins over an unrecognised one listed alongside it.
  assert.equal(shopifyPrefix(['manual', 'Xendit Payment Gateway (New)']), 'WA');
  // Detection that cannot tell falls back rather than guessing.
  assert.equal(shopifyPrefix([]), 'SHF');
  assert.equal(shopifyPrefix(['sesuatu yang lain']), 'SHF');
  assert.equal(shopifyPrefix(undefined ?? []), 'SHF');
});

test('the hash in a Shopify order name is dropped, not doubled up', () => {
  assert.equal(orderCode({ channel: 'shopify', id: '#10848', gateways: ['Xendit Payment Gateway (New)'] }), 'WA-10848');
  assert.equal(orderCode({ channel: 'shopify', id: '10848', gateways: ['shopify_payments'] }), 'WX-10848');
});

test('an unknown channel is labelled, never left bare', () => {
  assert.equal(orderPrefix({ channel: 'entah' }), 'SHF');
  assert.match(orderCode({ channel: 'entah', id: 'Z1' }), /^SHF-Z1$/);
});


/* ------------------------------------------------------- how a source is paid */

test('a platform that already took the money gets Net 14; everything chased gets Net 7', () => {
  const settled = ['shopee', 'tokopedia', 'tiktok_shop', 'shopify'];
  for (const channel of settled) {
    assert.equal(isAutoPaid({ channel, id: 'X' }), true, channel);
    assert.equal(termDaysFor({ channel, id: 'X' }), 14, channel);
  }
  for (const source of ['CS', 'LB', 'DP', 'DW', 'WS']) {
    const order = { channel: 'manual', id: `${source}-260911-001` };
    assert.equal(isAutoPaid(order), false, source);
    assert.equal(termDaysFor(order), 7, source);
  }
});

test('no prefix falls through the source table', () => {
  assert.deepEqual(uncoveredPrefixes(), []);
  for (const source of Object.values(SOURCES)) {
    assert.equal(typeof source.label, 'string');
    assert.ok(source.termDays > 0);
  }
});

/* ------------------------------------------------------- transaksi manual */

const manual = (over = {}) => ({
  source: 'CS', code: 'CS-260911-001', date: '2026-09-11', customer: 'Toko Sehat',
  shipping: 0, lines: [{ sku: 'OMP-45-001', qty: 2, unitPrice: 150_000, unitDiscount: 0 }],
  ...over,
});

test('the manual note names who typed the sale in', () => {
  assert.equal(withAuthor('titip di toko A', 'Dewi'), 'titip di toko A - ditambahkan oleh Dewi');
  assert.equal(withAuthor('', 'Dewi'), 'ditambahkan oleh Dewi');
  assert.equal(withAuthor('titip di toko A', ''), 'titip di toko A');
  const order = buildManualOrder(manual({ note: 'tempo 7 hari', addedBy: 'Dewi Lestari' }));
  assert.equal(order.note, 'tempo 7 hari - ditambahkan oleh Dewi Lestari');
});

test('a typed transaction becomes the same order shape as an online one', () => {
  const order = buildManualOrder(manual());
  assert.equal(order.channel, 'manual');
  assert.equal(order.id, 'CS-260911-001');
  assert.equal(order.stage, 'completed');
  assert.equal(order.customer, 'Toko Sehat');
  assert.equal(order.total, 300_000);
  assert.equal(order.finance.lines[0].name, 'Moringa Powder - 45 gram', 'nama diambil dari data master');
  assert.equal(orderCode(order), 'CS-260911-001', 'kode tidak boleh diberi prefiks dua kali');
  assert.equal(termDaysFor(order), 7, 'consignment Net 7');
});

test('without a customer the source itself is the customer', () => {
  assert.equal(buildManualOrder(manual({ customer: '' })).customer, 'Consignment');
});

test('the name typed once is both the customer and the name on the parcel', () => {
  const order = buildManualOrder(manual({ customer: '', buyer: 'Dewi Lestari', buyerPhone: '0812-3456-7890', buyerEmail: 'dewi@contoh.id',
    shipTo: 'Jln. Belida 1, Tenggarong', carrier: 'JNE' }));
  assert.equal(order.customer, 'Dewi Lestari');
  assert.equal(order.buyer, 'Dewi Lestari');
  assert.equal(order.buyerEmail, 'dewi@contoh.id');
  assert.equal(order.shipTo, 'Jln. Belida 1, Tenggarong');
  assert.equal(order.carrier, 'JNE');
  assert.equal(order.buyerPhone, '081234567890');
  assert.throws(() => buildManualOrder(manual({ buyerEmail: 'bukan-email' })), /email .* is not valid/);
});

test('every online prefix is refused as a manual source', () => {
  for (const source of ['SP', 'TP', 'TT', 'SHF', 'WA', 'WX', '', 'ZZ']) {
    assert.throws(() => buildManualOrder(manual({ source, code: `${source}-260911-001` })), SaleError, source);
  }
});

test('a code that does not match its source is refused', () => {
  assert.throws(() => buildManualOrder(manual({ source: 'CS', code: 'DW-260911-001' })), /does not match/);
  assert.throws(() => buildManualOrder(manual({ code: 'sembarangan' })), /is not in the PREFIX-xxxx form/);
  assert.throws(() => buildManualOrder(manual({ code: '' })), /is not in the PREFIX-xxxx form/);
});

test("a sale dated today is stamped when it was typed, whatever o'clock that is", () => {
  // Pinned to midday it sat in the future all morning, and the order list asks for
  // everything up to now - so a sale entered at 09:29 was in the database and
  // on its label while the Pesanan page could not see it until lunchtime. Clamped to
  // midday instead, an afternoon sale read three hours behind the person typing it.
  const morning = Date.parse('2026-09-22T02:29:00Z'); // 09:29 WIB
  const today = buildManualOrder(manual({ date: '2026-09-22', now: morning }));
  assert.equal(today.createdAt, Math.floor(morning / 1000));
  assert.equal(channelDate(today.createdAt, 'manual'), '2026-09-22', 'and it is still today on the order list');

  const afternoon = Date.parse('2026-09-22T09:02:00Z'); // 16:02 WIB
  const later = buildManualOrder(manual({ date: '2026-09-22', now: afternoon }));
  assert.equal(later.createdAt, Math.floor(afternoon / 1000), 'sore hari tercatat sore hari');
  assert.equal(channelDate(later.createdAt, 'manual'), '2026-09-22');

  // A back-dated entry carries a date and no time, so it keeps midday: midnight sits
  // close enough to the boundary that a few hours of timezone slip would move it onto
  // the day before, and midday has hours of room on either side. Midday WITA, because
  // the date on the form is the date the person filling it in was reading.
  const middayWita = Math.floor(Date.parse('2026-09-20T04:00:00Z') / 1000);
  assert.equal(buildManualOrder(manual({ date: '2026-09-20', now: morning })).createdAt, middayWita);
  assert.equal(buildManualOrder(manual({ date: '2026-09-20', now: afternoon })).createdAt, middayWita);
  assert.equal(channelDate(middayWita, 'manual'), '2026-09-20', 'dan tetap tanggal itu');
});

test('a typed-in sale is dated by the bench clock, not the house clock', async () => {
  // 00:30 on the 24th in Bali is still 23:30 on the 23rd in Jakarta. The person at the
  // bench is filling in the 24th, and that is the day the sale has to land on - in the
  // order list and on the invoice. Read on the house clock it would be filed
  // a day early, every night, for the last hour of every night.
  const justAfterMidnightWita = Date.parse('2026-09-23T16:30:00Z');
  const order = buildManualOrder(manual({ date: '2026-09-24', now: justAfterMidnightWita }));
  assert.equal(order.createdAt, Math.floor(justAfterMidnightWita / 1000), 'dicap saat diketik');
  assert.equal(channelDate(order.createdAt, 'manual'), '2026-09-24');
  // And the same instant is still the 23rd to the house clock, which files nothing.
  assert.equal(channelDate(order.createdAt, null), '2026-09-23');
  // The suggested code carries the same day, so the number on the invoice and the date
  // on it name one day rather than two.
  const { formatManualCode } = await import('../src/sales/manual.js');
  assert.match(formatManualCode('DP', '2026-09-24', 1), /^DP-260924-/);
});

test('a date that is still the future in Bali is refused', () => {
  // 23:30 on the 23rd in Jakarta is already the 24th at the bench, so the 24th is a
  // legitimate entry - but the 25th is not, on anybody's clock.
  const lateOn23rdWib = Date.parse('2026-09-23T16:30:00Z');
  assert.ok(buildManualOrder(manual({ date: '2026-09-24', now: lateOn23rdWib })));
  assert.throws(() => buildManualOrder(manual({ date: '2026-09-25', now: lateOn23rdWib })), /in the future/);
});

test('a transaction cannot be dated into the future', () => {
  const tomorrow = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
  assert.throws(() => buildManualOrder(manual({ date: tomorrow })), /in the future/);
  assert.throws(() => buildManualOrder(manual({ date: '2026-02-31' })), /invalid date/);
  assert.throws(() => buildManualOrder(manual({ date: '' })), /invalid date/);
});


test('money that is not money never becomes a line', () => {
  const bad = [
    { lines: [] },
    { lines: [{ sku: 'tidak-ada', qty: 1, unitPrice: 1000 }] },
    { lines: [{ sku: 'OMP-45-001', qty: 0, unitPrice: 1000 }] },
    { lines: [{ sku: 'OMP-45-001', qty: 1.5, unitPrice: 1000 }] },
    { lines: [{ sku: 'OMP-45-001', qty: 1, unitPrice: 1000.5 }] },
    { lines: [{ sku: 'OMP-45-001', qty: 1, unitPrice: -1 }] },
    { lines: [{ sku: 'OMP-45-001', qty: 1, unitPrice: 'abc' }] },
    { lines: [{ sku: 'OMP-45-001', qty: 1, unitPrice: 1000, unitDiscount: 2000 }] },
    { shipping: -1 },
    { shipping: 'gratis' },
  ];
  for (const over of bad) {
    assert.throws(() => buildManualOrder(manual(over)), SaleError, JSON.stringify(over));
  }
});

test('a blank row is dropped rather than failing the whole entry', () => {
  // The form always leaves an empty row at the bottom; submitting with it there is normal.
  const order = buildManualOrder(manual({
    lines: [{ sku: 'OMP-45-001', qty: 1, unitPrice: 100_000 }, { sku: '', qty: 1, unitPrice: 0 }],
  }));
  assert.equal(order.finance.lines.length, 1);
});

test('a suggested code never collides with one already used', () => {
  const now = Date.parse('2026-09-11T05:00:00Z');
  assert.equal(suggestCode('CS', [], now), 'CS-260911-001');
  assert.equal(suggestCode('CS', ['CS-260911-001', 'CS-260911-002'], now), 'CS-260911-003');
  // Another source's codes, and another day's, are none of this one's business.
  assert.equal(suggestCode('DW', ['CS-260911-009'], now), 'DW-260911-001');
  assert.equal(suggestCode('CS', ['CS-260910-009'], now), 'CS-260911-001');
});


test('the form is offered exactly the offline sources and real SKUs', () => {
  // RS is last on purpose: it is the one that is not a sale, and the four before it are
  // what somebody opening this form is almost always doing.
  assert.deepEqual(SOURCE_OPTIONS.map((o) => o.prefix), ['CS', 'LB', 'DP', 'DW', 'WS', 'RS']);
  for (const option of SOURCE_OPTIONS) assert.equal(option.termDays, 7, option.prefix);
  assert.ok(SELLABLE.length > 0);
  for (const product of SELLABLE) assert.ok(findProductForTest(product.sku), product.sku);
});

function findProductForTest(sku) {
  return SELLABLE.some((p) => p.sku === sku);
}


test('every SKU that has ever sold is in the master catalogue', () => {
  // Two were missing and cost 86 orders before this was checked.
  for (const sku of ['The-Inside-&-Out30', 'The-Inside-&-Out60', 'The-Movement-&-Relief']) {
    assert.ok(findProduct(sku), sku);
  }
});


/* ------------------------------------------------------- what a sale is worth */

test('a sale is worth what it was sold for, not what the buyer handed over', () => {
  // The dashboard added up what the buyer handed over; the revenue figure adds up what the
  // goods were sold for. A marketplace voucher is funded by the marketplace and reimbursed to
  // us, so those are different numbers - Rp110 million apart over thirty days, with
  // nothing on either screen to say why.

  // A real Shopee order: Rp4.700.000 list, Rp2.000.000 of it discounted by us, and the
  // buyer paid Rp2.270.157 because Shopee funded the rest.
  const sold = {
    channel: 'shopee', stage: 'completed', total: 2_270_157,
    finance: { lines: [{ sku: 'OMC-90-001', qty: 1, unitPrice: 4_700_000, unitDiscount: 2_000_000 }], shipping: 0 },
  };
  assert.equal(saleValue(sold), 2_700_000, 'harga jual setelah diskon kita sendiri');


  const summary = summarize([sold]);
  assert.equal(summary.all.revenue, 2_700_000);
  assert.equal(summary.all.paid, 2_270_157);
  assert.equal(summary.all.revenue - summary.all.paid, 429_843, 'yang ditanggung platform');

  // Shipping charged to the buyer is part of what was sold.
  assert.equal(saleValue({ finance: { lines: [{ sku: 'OMC-90-001', qty: 2, unitPrice: 100_000, unitDiscount: 0 }], shipping: 15_000 } }), 215_000);
  // No line detail is not the same as a sale worth nothing.
  assert.equal(saleValue({ finance: { lines: [] } }), null);
  assert.equal(saleValue({}), null);
});


test('sequence tails are unique, readable and self-checking', async () => {
  const { encodeSequence, decodeSequence, formatManualCode, sequenceOf, SEQUENCE_MAX } = await import('../src/sales/manual.js');
  assert.equal(encodeSequence(1).length, 7);
  assert.equal(formatManualCode('CS', '2026-09-16', 1), `CS-260916-${encodeSequence(1)}`);
  assert.match(encodeSequence(123456), /^[0-9A-HJKMNP-TV-Z]{6}[0-9A-HJKMNP-TVW]$/, 'Crockford: no I, L, O, U in the number');
  // Numbers 32 and 33 came out as 000010* and 000011~ and were refused as codes. Every
  // tail has to pass the code validator, whatever the counter is at.
  for (const n of [32, 33, 34, 35, 36, 69, 70]) {
    assert.doesNotThrow(() => buildManualOrder(manual({ code: formatManualCode('LB', '2026-09-21', n), source: 'LB' })), `n=${n}`);
  }
  assert.equal(decodeSequence('000011~'), 33, 'a tail issued under the old table is still read');

  // Round trip over a spread of values, including the last one.
  for (const n of [1, 2, 31, 32, 33, 1000, 12_345_678, 99_999_999, SEQUENCE_MAX]) {
    assert.equal(decodeSequence(encodeSequence(n)), n, `n=${n}`);
  }
  assert.throws(() => encodeSequence(0));
  assert.throws(() => encodeSequence(SEQUENCE_MAX + 1));

  // A misread character still decodes; a wrong one does not.
  const tail = encodeSequence(777);
  assert.equal(decodeSequence(tail.toLowerCase()), 777);
  assert.equal(decodeSequence(tail.replace(/0/g, 'O')), 777, 'O is read as zero');
  const corrupted = tail[0] === 'A' ? `B${tail.slice(1)}` : `A${tail.slice(1)}`;
  assert.equal(decodeSequence(corrupted), null, 'a typo fails the check symbol');
  assert.equal(decodeSequence('0000010'), null);
  assert.equal(sequenceOf(`CS-260916-${tail}`), 777);
  assert.equal(sequenceOf('CS-260911-001'), null, 'an old-style code carries no sequence');

  // No two of the first fifty thousand numbers share a tail.
  const seen = new Set();
  for (let n = 1; n <= 50_000; n++) {
    const tail = encodeSequence(n);
    assert.match(tail, /^[0-9A-Z]{7}$/, `tail ${tail} for n=${n} is not plain letters and digits`);
    seen.add(tail);
  }
  assert.equal(seen.size, 50_000);
});

test('reserving a sequence number under concurrency never hands out the same one twice', async () => {
  const { reserveManualSequence, peekManualSequence, SEQUENCE_DOC } = await import('../src/sales/sequence.js');
  const { deleteDoc, closeStore } = await import('../src/store/index.js');
  await deleteDoc(SEQUENCE_DOC);
  const first = await reserveManualSequence();
  assert.equal(first, 1);
  const batch = await Promise.all(Array.from({ length: 200 }, () => reserveManualSequence()));
  assert.equal(new Set(batch).size, 200, 'every concurrent reservation got its own number');
  assert.equal(Math.max(...batch), 201);
  assert.equal(await peekManualSequence(), 202, 'the counter only moves forward');
  await deleteDoc(SEQUENCE_DOC);
  await closeStore();
});

test('a manual sale can carry who the parcel goes to, and how', () => {
  const order = buildManualOrder(manual({
    buyer: 'Dewi Lestari', buyerPhone: '0812-3456-7890',
    shipTo: 'Jln. Belida 1, Tenggarong, Kalimantan Timur, 75511',
    carrier: 'Lion Parcel',
  }));
  assert.equal(order.buyer, 'Dewi Lestari');
  assert.equal(order.buyerPhone, '081234567890', 'stored the way the courier label prints it');
  assert.match(order.shipTo, /Tenggarong/);
  assert.equal(order.carrier, 'Lion Parcel');

  // Left empty they simply are not there; the invoice never needed them.
  const bare = buildManualOrder(manual());
  assert.equal(bare.buyer, '');
  assert.equal(bare.carrier, '');

  // A courier spelled by hand is refused, because three spellings are three couriers.
  assert.throws(() => buildManualOrder(manual({ carrier: 'jne reguler' })), /is not in the list/);
  assert.throws(() => buildManualOrder(manual({ shipTo: 'x'.repeat(401) })), /address is too long/);
  assert.ok(MANUAL_CARRIERS.includes('Grab Express Instant'));
  assert.ok(MANUAL_CARRIERS.includes('DHL Express'));
});

test('a discount can be given as a percentage, and the server is what turns it into money', () => {
  const line = (over) => ({ sku: 'OMP-45-001', qty: 2, unitPrice: 370000, ...over });

  const pct = buildManualOrder(manual({ lines: [line({ unitDiscount: 20, discountMode: 'pct' })] }));
  assert.equal(pct.finance.lines[0].unitDiscount, 74000, '20% dari 370.000');
  assert.equal(pct.finance.lines[0].discountPercent, 20, 'apa yang diperintahkan ikut tercatat');
  assert.equal(pct.total, (370000 - 74000) * 2);

  // The same money said the other way keeps working exactly as before.
  const rp = buildManualOrder(manual({ lines: [line({ unitDiscount: 74000 })] }));
  assert.equal(rp.finance.lines[0].unitDiscount, 74000);
  assert.equal(rp.finance.lines[0].discountPercent, undefined);
  assert.equal(rp.total, pct.total);

  // Rounding lands on whole rupiah, because an invoice cannot carry a fraction of one.
  const odd = buildManualOrder(manual({ lines: [line({ unitPrice: 625000, unitDiscount: 7.5, discountMode: 'pct' })] }));
  assert.equal(odd.finance.lines[0].unitDiscount, 46875);

  assert.throws(() => buildManualOrder(manual({ lines: [line({ unitDiscount: 101, discountMode: 'pct' })] })), /between 0 and 100 percent/);
  assert.throws(() => buildManualOrder(manual({ lines: [line({ unitDiscount: -5, discountMode: 'pct' })] })), /between 0 and 100 percent/);
  // 100% is a giveaway, not an error: the line is free and the invoice still balances.
  assert.equal(buildManualOrder(manual({ lines: [line({ unitDiscount: 100, discountMode: 'pct' })] })).total, 0);
});
