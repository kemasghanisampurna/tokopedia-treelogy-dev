import test from 'node:test';
import assert from 'node:assert/strict';
import { openWarehouse, emptyWarehouse, applyOrders, itemsForOrder, OPENING_AT } from '../src/warehouse.js';
import { reserveFor } from '../src/warehouse-reserve.js';
import { applyGifts, giftEligibility, changeGifts, giftStock, giftCatalog, saveGift, emptyGifts, withGifts, GIFT_LIMITS } from '../src/order-gifts.js';
import { goodsLinesOf } from '../src/gift-lines.js';
import { fakturLines } from '../src/faktur.js';
import { packList } from '../src/pack-list.js';
import { orderDetail, renderDashboard } from '../src/dashboard-page.js';
import { summarize } from '../src/omni.js';

/**
 * Gifts added from the order popup (3 Dec 2026). The cases that would corrupt a count or
 * mislead a person: a gift the shelf does not have, two people giving the last pouch, a
 * gift that leaks into the money, a printed parcel changed after its label, and a
 * warehouse that reads an order without its gift and puts the gift back on the shelf.
 */

const shelf = () => openWarehouse(emptyWarehouse(), { now: (OPENING_AT + 3600) * 1000 });
const order = (id, stage = 'to_ship', lines = [['OMC-90-001', 1]], channel = 'shopee') => ({
  id, channel, stage, createdAt: OPENING_AT + 600, lines: lines.map(([sku, qty]) => ({ sku, qty, name: sku })),
});
const book = (entries) => ({ ...emptyGifts(), orders: entries });
const gifted = (o, lines) => applyGifts([o], book({ [`${o.channel}:${o.id}`]: { lines, updatedAt: OPENING_AT + 700 } }))[0];

test('gifts are laid over marketplace orders only, and a stale copy is dropped', () => {
  const doc = book({
    'shopee:A': { lines: [{ sku: 'Travel-Pouch', qty: 1 }] },
    'shopify:#1': { lines: [{ sku: 'Travel-Pouch', qty: 1 }] },
  });
  const [a, s, b] = applyGifts([order('A'), order('#1', 'to_ship', [['OMC-90-001', 1]], 'shopify'), { ...order('B'), gifts: [{ sku: 'Travel-Pouch', qty: 9 }] }], doc);
  assert.deepEqual(a.gifts.map((g) => [g.sku, g.qty, g.name]), [['Travel-Pouch', 1, 'Travel Pouch']]);
  assert.equal(s.gifts, undefined, 'Shopify tidak menerima hadiah dari sini');
  assert.equal(b.gifts, undefined, 'salinan lama tanpa catatan di dokumen dibuang');
  assert.equal(a.lines.length, 1, 'baris pesanan platform tidak berubah');
});

test('a gift is goods: the shelf, the claim and the packer all count it; the money does not', () => {
  const o = gifted(order('A'), [{ sku: 'Travel-Pouch', qty: 2 }]);
  assert.deepEqual(itemsForOrder(o).items, { 'M-036': 1, 'M-051': 2 });
  assert.deepEqual(reserveFor(shelf(), [o]).items, { 'M-036': 1, 'M-051': 2 }, 'diproses naik saat hadiah ditambahkan');
  const pack = packList(o);
  assert.ok(pack.goods.some((g) => g.gift && g.sku === 'Travel-Pouch' && g.qty === 2), 'packer melihat hadiahnya');
  assert.equal(pack.units, 3);
  const rows = fakturLines({ ...o, finance: { lines: [{ sku: 'OMC-90-001', name: 'Capsules', qty: 1, unitPrice: 565000 }] } });
  assert.equal(rows.length, 2);
  assert.equal(rows[1].amount, 0, 'hadiah di faktur bernilai Rp0');
  assert.match(rows[1].name, /Hadiah/);
});

test('the same product bought and given stays two lines for the packer', () => {
  const o = gifted(order('A', 'to_ship', [['Travel-Pouch', 1]]), [{ sku: 'Travel-Pouch', qty: 1 }]);
  const { goods } = packList(o);
  assert.equal(goods.length, 2);
  assert.deepEqual(goods.map((g) => Boolean(g.gift)), [false, true]);
  assert.equal(goodsLinesOf(o).length, 2);
});

test('the warehouse counts the gift once, and a re-read with the same gift moves nothing', () => {
  const o = gifted(order('A', 'shipping'), [{ sku: 'Travel-Pouch', qty: 1 }]);
  const first = applyOrders(shelf(), [o], { admit: true });
  assert.equal(first.doc.items['M-051'].qty, shelf().items['M-051'].qty - 1);
  const again = applyOrders(first.doc, [o], { admit: true });
  assert.equal(again.moved.length, 0);
  // The danger syncWarehouse guards against: the same order read without its gift is an
  // edit to the shelf, and the pouch would go back on. Pinned so the strict read stays.
  const bare = applyOrders(first.doc, [order('A', 'shipping')], { admit: true });
  assert.equal(bare.doc.items['M-051'].qty, shelf().items['M-051'].qty, 'tanpa hadiah = dianggap diubah');
});

test('withGifts strict refuses to go on without the gifts; lenient shows the orders bare', async () => {
  const broken = () => Promise.reject(new Error('redis mati'));
  await assert.rejects(withGifts([order('A')], { strict: true, read: broken }), /order gifts could not be read/);
  const out = await withGifts([order('A')], { read: broken });
  assert.equal(out[0].gifts, undefined);
});

test('a gift can change only while the parcel is still to be packed', () => {
  const ok = giftEligibility(order('A'), { printed: {}, warehouse: shelf() });
  assert.equal(ok.ok, true);
  assert.equal(giftEligibility(order('A', 'unpaid'), {}).ok, true);
  assert.equal(giftEligibility(order('A', 'shipping'), {}).reason, 'stage');
  assert.equal(giftEligibility(order('A', 'to_ship', [], 'shopify'), {}).reason, 'channel');
  assert.equal(giftEligibility(order('A', 'to_ship', [], 'manual'), {}).reason, 'channel');
  assert.equal(giftEligibility(order('A'), { printed: { 'shopee:A': { at: 1 } } }).reason, 'printed');
  const counted = { ...shelf(), orders: { 'shopee|A': { at: 1 } } };
  assert.equal(giftEligibility(order('A'), { warehouse: counted }).reason, 'counted');
  assert.equal(giftEligibility(order('A', 'to_ship', [], 'tiktok_shop'), {}).ok, true);
  assert.equal(giftEligibility(order('A', 'to_ship', [], 'tokopedia'), {}).ok, true);
});

test('adding is refused when the shelf cannot give it, and merges when it can', () => {
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'Travel-Pouch', qty: 1, mode: 'add', available: 0 }), /out of stock/);
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'Travel-Pouch', qty: 3, mode: 'add', available: 2 }), /2 available, 3 requested/);
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'Travel-Pouch', qty: 1, mode: 'add', available: null }), /cannot be measured/);
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'Travel-Pouch', qty: 0, mode: 'add', available: 9 }), /at least 1/);
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'NOPE', qty: 1, mode: 'add', available: 9 }), /unknown product/);
  assert.throws(() => changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'Travel-Pouch', qty: GIFT_LIMITS.qty + 1, mode: 'add', available: 999 }), /at most/);
  let { doc } = changeGifts(emptyGifts(), { key: 'shopee:A', sku: 'GFT-POUCH-001', qty: 1, mode: 'add', available: 5, by: 'Agas', token: 'tok-aaaaaaaaaaaaaaaa' });
  assert.deepEqual(doc.orders['shopee:A'].lines.map((l) => [l.sku, l.qty]), [['Travel-Pouch', 1]], 'alias disimpan sebagai SKU induk');
  ({ doc } = changeGifts(doc, { key: 'shopee:A', sku: 'Travel-Pouch', qty: 2, mode: 'add', available: 4 }));
  assert.equal(doc.orders['shopee:A'].lines[0].qty, 3);
  const twice = changeGifts(doc, { key: 'shopee:A', sku: 'Travel-Pouch', qty: 1, mode: 'add', available: 9, token: 'tok-aaaaaaaaaaaaaaaa' });
  assert.equal(twice.duplicate, true, 'tekan dua kali dicatat sekali');
  ({ doc } = changeGifts(doc, { key: 'shopee:A', sku: 'Travel-Pouch', mode: 'remove' }));
  assert.equal(doc.orders['shopee:A'], undefined);
  assert.throws(() => changeGifts(doc, { key: 'shopee:A', sku: 'Travel-Pouch', mode: 'remove' }), /is not a gift/);
});

test('the stock offered is "tersedia": di rak minus every open claim, gifts included', () => {
  const base = shelf();
  const pouches = base.items['M-051'].qty;
  const open = [gifted(order('A'), [{ sku: 'Travel-Pouch', qty: 2 }]), order('B', 'to_ship', [['Travel-Pouch', 1]])];
  const stock = giftStock(base, open);
  assert.equal(stock.get('Travel-Pouch'), pouches - 3);
  assert.equal(stock.get('OMC-270-001'), Math.floor((base.items['M-036'].qty - 1) / 3), 'resep dibagi');
  const catalog = giftCatalog(stock);
  assert.equal(catalog[0].gift, true, 'produk hadiah di depan');
  assert.ok(catalog.every((p) => Number.isInteger(p.available)));
});

test('two people giving the last pouch: the second is refused inside the write', async () => {
  const base = shelf();
  const one = { ...base, items: { ...base.items, 'M-051': { ...base.items['M-051'], qty: 1 } } };
  let stored = null;
  const update = async (_key, fn) => { stored = fn(stored); return stored; };
  const a = order('A');
  const b = order('B');
  const out = await saveGift({ order: a, sku: 'Travel-Pouch', qty: 1, mode: 'add', by: 'X', token: 'tok-aaaaaaaaaaaaaaa1' }, { warehouse: one, openOrders: [a, b] }, { update });
  assert.equal(out.left, 0);
  await assert.rejects(
    saveGift({ order: b, sku: 'Travel-Pouch', qty: 1, mode: 'add', by: 'Y', token: 'tok-aaaaaaaaaaaaaaa2' }, { warehouse: one, openOrders: [a, b] }, { update }),
    /out of stock/,
  );
  assert.deepEqual(Object.keys(stored.orders), ['shopee:A']);
});

test('the popup offers gifts only while packable, and every gift form asks first', () => {
  const ctx = { catalog: [{ sku: 'Travel-Pouch', name: 'Travel Pouch', variant: '', img: '', gift: true, available: 4 }, { sku: 'Mystery-Gift', name: 'Moringa Seed Oil 3 ml', variant: '', img: '', gift: true, available: 0 }], printed: {}, warehouse: shelf(), token: '11111111-2222-3333-4444-555555555555' };
  ctx.bySku = new Map(ctx.catalog.map((p) => [p.sku, p]));
  const open = orderDetail(gifted(order('A'), [{ sku: 'Travel-Pouch', qty: 1 }]), 0, { csrf: 'c', back: 'view=orders', gifts: ctx });
  assert.match(open, /data-gift-open/);
  assert.match(open, /name="action" value="gift_remove"/);
  const forms = open.match(/<form[^>]*method="post"[^>]*>/g) ?? [];
  for (const tag of forms) assert.match(tag, /data-confirm(-text)?="[^"]+"/, `form tanpa konfirmasi: ${tag}`);

  const printed = orderDetail(gifted(order('A'), [{ sku: 'Travel-Pouch', qty: 1 }]), 0, { csrf: 'c', gifts: { ...ctx, printed: { 'shopee:A': { at: 1 } } } });
  assert.doesNotMatch(printed, /data-gift-open|gift_remove/);
  assert.match(printed, /label is already printed/);
  assert.match(printed, /Travel Pouch/, 'hadiahnya tetap terlihat, terkunci');

  assert.equal(orderDetail(order('A', 'to_ship', [], 'shopify'), 0, { csrf: 'c', gifts: ctx }).includes('class="gf'), false);
  assert.equal(orderDetail(order('A'), 0, {}).includes('class="gf'), false, 'tanpa hak tulis tanpa hadiah, tidak ada apa-apa');
});

test('the picker greys out what the shelf has none of, and its form asks first', () => {
  const ctx = { catalog: [{ sku: 'Travel-Pouch', name: 'Travel Pouch', variant: '', img: '', gift: true, available: 4 }, { sku: 'Mystery-Gift', name: 'Moringa Seed Oil 3 ml', variant: '', img: '', gift: true, available: 0 }], printed: {}, warehouse: shelf(), token: '11111111-2222-3333-4444-555555555555' };
  const summary = summarize([order('A')]);
  const html = renderDashboard({ orders: [order('A')], summary, errors: {}, range: { preset: '7d', from: '2026-12-01', to: '2026-12-03', label: '7 hari' }, generatedAt: Date.now(), csrf: 'c', gifts: ctx });
  const picker = html.slice(html.indexOf('<template id="gift-picker">'), html.indexOf('</template>', html.indexOf('<template id="gift-picker">')));
  assert.match(picker, /<form class="gp" method="post" data-gift-form data-confirm-text="[^"]+"/);
  assert.match(picker, /value="Mystery-Gift" required disabled/);
  assert.match(picker, /Out of stock/);
  assert.doesNotMatch(picker, /value="Travel-Pouch" required disabled/);
});
