import test from 'node:test';
import assert from 'node:assert/strict';
import { PROMO, inPromo, recipesForOrder, setPromoEnded, promoPhase, PROMO_DOC, PROMO_PACKS, promoPacksOf } from '../src/promo.js';
import { summarizePromo } from '../src/omni.js';
import { noteCapsOrders, noteWebhookOrder, endIfDue } from '../src/promo-run.js';
import { writeDoc, readDoc } from '../src/store/index.js';
import { itemsForOrder, openWarehouse, emptyWarehouse, applyOrders, OPENING_AT } from '../src/warehouse.js';
import { planPromoNames, writePromoNames, tagPromoOrders, promoScopes, flagPromoEnded, PROMO_HANDLES, pollCapsOrders } from '../src/shopify/promo-names.js';
import { promoChip, promoStrip, renderProcess } from '../src/dashboard-page.js';

/**
 * The 12.12 offer: a Shopify order placed from 10 Dec 00:01 WITA ships more than the
 * pack's usual contents, and treelogy.com's names say so. What would go wrong for real:
 * a marketplace order or an order from before the start taking the offer's goods, an
 * order placed during the offer counted with the usual ones because it was packed after
 * the end, and the names not coming back exactly as they were.
 */

const order = (sku, createdAt, channel = 'shopify', qty = 1) => ({ id: `${channel}-${sku}-${createdAt}`, channel, stage: 'to_ship', createdAt, lines: [{ sku, qty }] });

test.afterEach(() => { setPromoEnded(null); });

test('starts at 10 Dec 2026 00:01 WITA', () => {
  assert.equal(new Date(PROMO.from * 1000).toISOString(), '2026-12-09T16:01:00.000Z');
});

test('only Shopify orders placed from the start get the offer', () => {
  assert.equal(inPromo(order('OMC-270-001', PROMO.from)), true);
  assert.equal(inPromo(order('OMC-270-001', PROMO.from - 1)), false);
  assert.equal(inPromo(order('OMC-270-001', PROMO.from + 60, 'tokopedia')), false);
  assert.equal(inPromo(order('OMC-270-001', PROMO.from + 60, 'shopee')), false);
  assert.equal(inPromo(order('OMC-270-001', PROMO.from + 60, 'manual')), false);
});

test('3 months ships two 180-capsule tins; the protocols ship 60 mL oil', () => {
  assert.deepEqual(itemsForOrder(order('OMC-270-001', PROMO.from + 60)).items, { 'M-037': 2 });
  assert.deepEqual(itemsForOrder(order('Inside-Out-Protocol', PROMO.from + 60)).items, { 'M-036': 1, 'M-039': 1 });
  assert.deepEqual(itemsForOrder(order('Inside-Out-60-Protocol180+30', PROMO.from + 60)).items, { 'M-037': 1, 'M-039': 1 });
  // The same packs before the offer, or on a marketplace, are the usual contents.
  assert.deepEqual(itemsForOrder(order('OMC-270-001', PROMO.from - 60)).items, { 'M-036': 3 });
  assert.deepEqual(itemsForOrder(order('Inside-Out-Protocol', PROMO.from + 60, 'tiktok')).items, { 'M-036': 1, 'M-038': 1 });
  // A product outside the offer is untouched.
  assert.deepEqual(itemsForOrder(order('OMC-90-001', PROMO.from + 60)).items, { 'M-036': 1 });
});

test('an order placed before the end keeps the offer even when packed after it', () => {
  const end = PROMO.from + 3 * 86400;
  setPromoEnded(end);
  assert.deepEqual(itemsForOrder(order('OMC-270-001', end - 60)).items, { 'M-037': 2 });
  assert.deepEqual(itemsForOrder(order('OMC-270-001', end + 60)).items, { 'M-036': 3 });
  assert.equal(promoPhase(end * 1000), 'ended');
});

test('the picklist takes the offer\'s goods off the shelf', () => {
  const doc = openWarehouse(emptyWarehouse(), { now: (OPENING_AT + 3600) * 1000 });
  const before = { m36: doc.items['M-036'].qty, m37: doc.items['M-037'].qty, m38: doc.items['M-038'].qty, m39: doc.items['M-039'].qty };
  const { doc: after } = applyOrders(doc, [order('OMC-270-001', PROMO.from + 60), order('Inside-Out-Protocol', PROMO.from + 120)], { admit: true, now: (PROMO.from + 600) * 1000 });
  assert.equal(after.items['M-037'].qty, before.m37 - 2);
  assert.equal(after.items['M-036'].qty, before.m36 - 1);
  assert.equal(after.items['M-039'].qty, before.m39 - 1);
  assert.equal(after.items['M-038'].qty, before.m38, 'no 30 mL oil leaves for an offer order');
});

test('the page edits stay, with the offer on top, and the same object comes back', () => {
  const edited = { 'OMC-90-001': { 'M-036': 1, 'M-051': 1 } };
  const a = recipesForOrder(edited, order('OMC-270-001', PROMO.from + 1));
  assert.deepEqual(a['OMC-90-001'], { 'M-036': 1, 'M-051': 1 });
  assert.deepEqual(a['OMC-270-001'], { 'M-037': 2 });
  assert.equal(recipesForOrder(edited, order('OMC-270-001', PROMO.from + 2)), a);
  assert.equal(recipesForOrder(edited, order('OMC-270-001', PROMO.from - 2)), edited);
});

/** A shop as GraphQL sees it, recording every write. */
function fakeShop() {
  const values = {
    'gid://shopify/ProductOptionValue/270': { name: '3 months', id: '3 bulan' },
    'gid://shopify/ProductOptionValue/90': { name: '1 month', id: '1 bulan' },
    'gid://shopify/ProductOptionValue/io90': { name: '90 Moringa Capsules  + 30ml Moringa Oil', id: '90 Kapsul Moringa  + 30ml Minyak Moringa' },
  };
  const metafields = { 'gid://shopify/Metafield/l90': { value: '90 Capsules + 30ml Oil', id: '90 Kapsul + 30ml Oil' } };
  const writes = [];
  const products = {
    'organic-moringa-capsules': { id: 'gid://shopify/Product/caps', handle: 'organic-moringa-capsules', variants: { nodes: [
      { id: 'v90', sku: 'OMC-90-001', selectedOptions: [{ optionValue: { id: 'gid://shopify/ProductOptionValue/90', name: '1 month' } }], label: null },
      { id: 'v270', sku: 'OMC-270-001', selectedOptions: [{ optionValue: { id: 'gid://shopify/ProductOptionValue/270', name: '3 months' } }], label: null },
    ] } },
    'moringa-inside-out-protocol': { id: 'gid://shopify/Product/io', handle: 'moringa-inside-out-protocol', variants: { nodes: [
      { id: 'vio90', sku: 'Inside-Out-Protocol', selectedOptions: [{ optionValue: { id: 'gid://shopify/ProductOptionValue/io90', name: values['gid://shopify/ProductOptionValue/io90'].name } }],
        label: { id: 'gid://shopify/Metafield/l90', type: 'single_line_text_field', value: metafields['gid://shopify/Metafield/l90'].value } },
    ] } },
  };
  const gql = async (query, vars = {}) => {
    if (query.includes('productByIdentifier')) {
      // Names as they stand now, after any write.
      const p = structuredClone(products[vars.handle] ?? null);
      for (const v of p?.variants.nodes ?? []) for (const o of v.selectedOptions) o.optionValue.name = values[o.optionValue.id].name;
      return { productByIdentifier: p };
    }
    if (query.includes('translatableResource')) {
      const v = values[vars.id] ?? metafields[vars.id];
      const key = values[vars.id] ? 'name' : 'value';
      return { translatableResource: { translatableContent: [{ key, value: values[vars.id]?.name ?? v.value, digest: `d-${vars.id}` }], translations: [{ key, value: v.id }] } };
    }
    if (query.includes('product(id:')) return { product: { options: [{ id: `opt-${vars.id}`, optionValues: Object.keys(values).map((id) => ({ id })) }] } };
    if (query.includes('productOptionUpdate')) { writes.push(['name', vars.values[0].id, vars.values[0].name]); values[vars.values[0].id].name = vars.values[0].name; return { productOptionUpdate: { userErrors: [] } }; }
    if (query.includes('metafieldsSet')) { writes.push(['label', vars.metafields[0].ownerId, vars.metafields[0].value]); return { metafieldsSet: { userErrors: [] } }; }
    if (query.includes('translationsRegister')) { writes.push(['id', vars.resourceId, vars.translations[0].value]); return { translationsRegister: { userErrors: [] } }; }
    throw new Error(`unexpected query ${query.slice(0, 40)}`);
  };
  return { gql, writes };
}

test('the names: 3 months gains a free month, the protocols\' oil reads 60ml, in both languages', async () => {
  const shop = fakeShop();
  const plan = await planPromoNames(shop.gql);
  assert.deepEqual(plan.map((c) => [c.sku, c.kind, c.to, c.idTo]), [
    ['OMC-270-001', 'option', '3 months + 1 month free', '3 bulan + 1 bulan gratis'],
    ['Inside-Out-Protocol', 'option', '90 Moringa Capsules  + 60ml Moringa Oil', '90 Kapsul Moringa  + 60ml Minyak Moringa'],
    ['Inside-Out-Protocol', 'label', '90 Capsules + 60ml Oil', '90 Kapsul + 60ml Oil'],
  ]);
  const forward = await writePromoNames(plan, { gql: shop.gql });
  assert.ok(forward.every((r) => r.ok));
  shop.writes.length = 0;
  const back = await writePromoNames(forward, { forward: false, gql: shop.gql });
  assert.ok(back.every((r) => r.ok));
  assert.deepEqual(shop.writes, [
    ['name', 'gid://shopify/ProductOptionValue/270', '3 months'], ['id', 'gid://shopify/ProductOptionValue/270', '3 bulan'],
    ['name', 'gid://shopify/ProductOptionValue/io90', '90 Moringa Capsules  + 30ml Moringa Oil'], ['id', 'gid://shopify/ProductOptionValue/io90', '90 Kapsul Moringa  + 30ml Minyak Moringa'],
    ['label', 'vio90', '90 Capsules + 30ml Oil'], ['id', 'gid://shopify/Metafield/l90', '90 Kapsul + 30ml Oil'],
  ]);
});

test('a second plan after the names changed finds nothing more to change', async () => {
  const shop = fakeShop();
  await writePromoNames(await planPromoNames(shop.gql), { gql: shop.gql });
  const again = (await planPromoNames(shop.gql)).filter((c) => c.kind === 'option');
  assert.deepEqual(again, []);
});

test('tags only Shopify orders with an offer SKU, placed in the window', async () => {
  const at = (s) => new Date(s * 1000).toISOString();
  const tagged = [];
  const gql = async (query, vars) => {
    if (query.includes('orders(')) {
      assert.match(vars.query, /created_at:>='2026-12-09T16:01:00.000Z' -tag:'12.12 offer'/);
      return { orders: { pageInfo: { hasNextPage: false }, nodes: [
        { id: 'o1', name: '#1001', createdAt: at(PROMO.from + 10), tags: [], lineItems: { nodes: [{ sku: 'OMC-270-001' }] } },
        { id: 'o2', name: '#1002', createdAt: at(PROMO.from + 20), tags: [], lineItems: { nodes: [{ sku: 'OMP-45-001' }] } },
        { id: 'o3', name: '#1003', createdAt: at(PROMO.from + 9000), tags: [], lineItems: { nodes: [{ sku: 'Inside-Out-Protocol' }] } },
      ] } };
    }
    tagged.push(vars.id);
    return { tagsAdd: { userErrors: [] } };
  };
  assert.deepEqual(await tagPromoOrders({ endedAt: PROMO.from + 3600, gql }), ['#1001']);
  assert.deepEqual(tagged, ['o1']);
});

test('the header counts down, then says 12.12 is live now', () => {
  assert.match(promoChip((PROMO.from - 3661) * 1000), /12\.12 in <b class="mono" data-promo-left>01:01:01<\/b>/);
  assert.match(promoChip(PROMO.from * 1000), /12\.12 is live now/);
  setPromoEnded(PROMO.from + 100);
  assert.equal(promoChip((PROMO.from + 200) * 1000), '');
});

test('the scope check names the app and what it still lacks', async () => {
  const gql = async () => ({ currentAppInstallation: { app: { title: 'Omni', apiKey: 'abc' }, accessScopes: ['write_products', 'read_orders', 'write_orders'].map((handle) => ({ handle })) } });
  const res = await promoScopes(gql);
  assert.deepEqual(res.missing, ['read_translations', 'write_translations']);
  assert.deepEqual(res.app, { title: 'Omni', clientId: 'abc' });
  assert.equal(res.scopes.write_products, true);
});

test('after the quota closes the whole offer is over: 3 months and Inside Out are the usual packs again', () => {
  const closed = PROMO.from + 7200;
  setPromoEnded(closed);
  assert.deepEqual(itemsForOrder(order('OMC-270-001', closed - 1)).items, { 'M-037': 2 }, 'placed before the close: free month kept');
  assert.deepEqual(itemsForOrder(order('OMC-270-001', closed + 1)).items, { 'M-036': 3 });
  assert.deepEqual(itemsForOrder(order('Inside-Out-Protocol', closed - 1)).items, { 'M-036': 1, 'M-039': 1 });
  assert.deepEqual(itemsForOrder(order('Inside-Out-Protocol', closed + 1)).items, { 'M-036': 1, 'M-038': 1 });
});

test('the quota counts units by order, once each, and the order that reaches 1850 closes it', async () => {
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5, plan: [] });
  const now = (PROMO.from + 3600) * 1000;
  const at = PROMO.from + 60;
  await noteCapsOrders([{ id: 'o1', at, units: 1000 }, { id: 'o2', at, units: 800 }], { now, onClose: () => {} });
  // The same order again (webhook retry, poll) is not counted twice.
  let doc = await noteCapsOrders([{ id: 'o2', at, units: 800 }], { now, onClose: () => {} });
  assert.equal(doc.caps.closedAt, undefined);
  // Before the start, and on the wrong side of the window, nothing counts.
  await noteCapsOrders([{ id: 'early', at: PROMO.from - 10, units: 500 }], { now, onClose: () => {} });
  doc = await noteCapsOrders([{ id: 'o3', at, units: 60 }], { now, onClose: () => {} });
  assert.equal(doc.caps.closedAt, PROMO.from + 3600);
  // Reaching the quota ends the whole offer, Inside Out included.
  assert.equal(doc.endedAt, PROMO.from + 3600);
  assert.match(doc.endedBy, /kuota 1850/);
  assert.deepEqual(itemsForOrder(order('Inside-Out-Protocol', PROMO.from + 3700)).items, { 'M-036': 1, 'M-038': 1 });
  assert.equal(Object.values(doc.caps.units).reduce((a, b) => a + b, 0), 1860);
  // An order placed after the close does not count against a quota that is gone.
  doc = await noteCapsOrders([{ id: 'late', at: PROMO.from + 3700, units: 2 }], { now: now + 200_000, onClose: () => {} });
  assert.equal(doc.caps.units.late, undefined);
  assert.deepEqual(itemsForOrder(order('OMC-270-001', PROMO.from + 3700)).items, { 'M-036': 3 });
});

test('a webhook body counts current quantities of the 3 months SKU only, and a cancel frees nothing twice', async () => {
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5 });
  const created = new Date((PROMO.from + 30) * 1000).toISOString();
  const body = { admin_graphql_api_id: 'gid://shopify/Order/9', created_at: created, financial_status: 'paid', line_items: [
    { sku: 'OMC-270-001', quantity: 3, current_quantity: 2 }, { sku: 'Inside-Out-Protocol', quantity: 1 } ] };
  let doc = await noteWebhookOrder(body);
  assert.equal(doc.caps.units['gid://shopify/Order/9'], 2);
  doc = await noteWebhookOrder({ ...body, cancelled_at: created });
  assert.equal(doc.caps.units['gid://shopify/Order/9'], 0);
  // An order-edit body carries no lines; the poll counts it instead.
  assert.equal(await noteWebhookOrder({ id: 1, admin_graphql_api_id: 'gid://shopify/Order/1' }), null);
  assert.ok(await readDoc(PROMO_DOC));
});

test('an older version of an order arriving late does not overwrite a newer count', async () => {
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5 });
  const now = (PROMO.from + 600) * 1000;
  const at = PROMO.from + 60;
  await noteCapsOrders([{ id: 'e1', at, updated: 2000, units: 1 }], { now, onClose: () => {} });
  const doc = await noteCapsOrders([{ id: 'e1', at, updated: 1000, units: 3 }], { now, onClose: () => {} });
  assert.equal(doc.caps.units.e1, 1);
});

test('ending flags every offer product for both rollout themes, and one refusal does not stop the rest', async () => {
  const set = [];
  const gql = async (q, v) => {
    if (q.includes('productByIdentifier')) return { productByIdentifier: v.handle === 'inside-out-moringa-protocol' ? null : { id: `gid://shopify/Product/${v.handle}` } };
    set.push(...v.metafields);
    return { metafieldsSet: { metafields: [{ id: 'm' }], userErrors: [] } };
  };
  const res = await flagPromoEnded({ gql });
  assert.deepEqual(res.done, ['organic-moringa-capsules', 'moringa-inside-out-protocol']);
  assert.equal(res.errors.length, 1);
  assert.ok(set.every((m) => m.namespace === 'promo1212' && m.key === 'ended' && m.type === 'boolean' && m.value === 'true'));
  const again = await flagPromoEnded({ gql, skip: res.done });
  assert.deepEqual(again.done, []);
  assert.equal(PROMO_HANDLES.length, 3);
});

test('an order counts toward the quota only once it is paid', async () => {
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5 });
  const created = new Date((PROMO.from + 30) * 1000).toISOString();
  const body = { admin_graphql_api_id: 'gid://shopify/Order/77', created_at: created, line_items: [{ sku: 'OMC-270-001', quantity: 4, current_quantity: 4 }] };
  let doc = await noteWebhookOrder({ ...body, financial_status: 'pending', updated_at: created });
  assert.equal(doc.caps.units['gid://shopify/Order/77'], undefined);
  doc = await noteWebhookOrder({ ...body, financial_status: 'authorized', updated_at: created });
  assert.equal(doc.caps.units['gid://shopify/Order/77'], undefined);
  const paidAt = new Date((PROMO.from + 90) * 1000).toISOString();
  doc = await noteWebhookOrder({ ...body, financial_status: 'paid', updated_at: paidAt });
  assert.equal(doc.caps.units['gid://shopify/Order/77'], 4);
  // A late, older "pending" delivery does not take it back off.
  doc = await noteWebhookOrder({ ...body, financial_status: 'pending', updated_at: created });
  assert.equal(doc.caps.units['gid://shopify/Order/77'], 4);
});

test('the poll counts paid orders only', async () => {
  const node = (id, status, qty) => ({ id, name: id, createdAt: new Date((PROMO.from + 30) * 1000).toISOString(), updatedAt: new Date().toISOString(), cancelledAt: null, displayFinancialStatus: status, lineItems: { nodes: [{ sku: 'OMC-270-001', currentQuantity: qty }] } });
  const gql = async () => ({ orders: { pageInfo: { hasNextPage: false }, nodes: [node('a', 'PAID', 2), node('b', 'PENDING', 3), node('c', 'PARTIALLY_REFUNDED', 1), node('d', 'AUTHORIZED', 5)] } });
  const list = await pollCapsOrders({ since: new Date().toISOString(), gql });
  assert.deepEqual(list.map((o) => [o.id, o.units]), [['a', 2], ['b', 0], ['c', 1], ['d', 0]]);
});

test('the offer runs until 14 Dec 23:59 WITA and ends by itself then', async () => {
  assert.equal(new Date(PROMO.until * 1000).toISOString(), '2026-12-14T15:59:00.000Z');
  assert.equal(inPromo(order('Inside-Out-Protocol', PROMO.until - 1)), true);
  assert.equal(inPromo(order('Inside-Out-Protocol', PROMO.until)), false);
  assert.equal(promoPhase(PROMO.until * 1000), 'ended');
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5 });
  assert.equal(await endIfDue((PROMO.until - 1) * 1000), null);
  const doc = await endIfDue((PROMO.until + 40) * 1000);
  assert.equal(doc.endedAt, PROMO.until);
  assert.match(doc.endedBy, /jadwal/);
  // A quota end that already happened is kept.
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5, endedAt: PROMO.from + 900, endedBy: 'kuota 1850 Capsules 3 months' });
  assert.equal((await endIfDue((PROMO.until + 40) * 1000)).endedAt, PROMO.from + 900);
});

test('orders placed after the scheduled end never count toward the quota', async () => {
  await writeDoc(PROMO_DOC, { activatedAt: PROMO.from + 5 });
  const doc = await noteCapsOrders([{ id: 'after', at: PROMO.until + 5, units: 3 }], { now: (PROMO.until + 10) * 1000, onClose: () => {} });
  assert.equal(doc.caps.units.after, undefined);
});

test('every badge pack is an offer recipe, so a badge never disagrees with the warehouse', () => {
  for (const pack of PROMO_PACKS) for (const sku of pack.skus) assert.ok(PROMO.recipes[sku], sku);
  assert.deepEqual(PROMO_PACKS.flatMap((p) => p.skus).sort(), Object.keys(PROMO.recipes).sort());
});

test('the 12.12 badges: which packs an offer order holds, none outside the offer', () => {
  const both = { ...order('OMC-270-001', PROMO.from + 60), lines: [{ sku: 'OMC-270-001', qty: 2 }, { sku: 'Inside-Out-60-Protocol180+30', qty: 1 }, { sku: 'M-040', qty: 1 }] };
  assert.deepEqual(promoPacksOf(both).map((p) => p.id), ['caps', 'io']);
  assert.deepEqual(promoPacksOf(order('Inside-Out-Protocol', PROMO.from + 60)).map((p) => p.id), ['io']);
  assert.deepEqual(promoPacksOf(order('OMC-270-001', PROMO.from - 60)), []);
  assert.deepEqual(promoPacksOf(order('OMC-270-001', PROMO.from + 60, 'shopee')), []);
  assert.deepEqual(promoPacksOf(order('OMC-270-001', PROMO.from + 60, 'shopify', 0)), []);
  assert.deepEqual(promoPacksOf(order('OMC-090-001', PROMO.from + 60)), []);
});

test('12.12 so far: paid offer orders only, units per pack, revenue as the cards count it', () => {
  const at = PROMO.from + 60;
  const paid = (sku, qty, total, stage = 'to_ship') => ({ ...order(sku, at, 'shopify', qty), stage, total });
  const so = summarizePromo([
    paid('OMC-270-001', 2, 2_290_000),
    paid('Inside-Out-Protocol', 1, 900_000, 'completed'),
    paid('OMC-270-001', 5, 5_000_000, 'cancelled'),
    paid('OMC-270-001', 1, 1_145_000, 'unpaid'),
    paid('OMC-090-001', 1, 400_000),
    { ...order('OMC-270-001', at, 'shopee', 3), total: 3_000_000 },
    { ...order('OMC-270-001', PROMO.from - 60, 'shopify', 1), total: 1_145_000 },
  ]);
  assert.deepEqual(so, { orders: 2, revenue: 3_190_000, units: { caps: 2, io: 1 } });
});

test('the orders page strip shows 12.12 revenue and Capsules 270 sold, and nothing before it opens', () => {
  assert.equal(promoStrip(null), '');
  const html = promoStrip({ orders: 12, revenue: 13_740_000, units: { caps: 24, io: 3 }, at: Date.parse('2026-12-10T00:30:00Z') });
  assert.match(html, /Rp13\.740\.000/);
  assert.match(html, /data-p12="caps">24</);
  assert.match(html, /data-p12="io">3</);
  assert.match(html, /07:30:00 WIB/);
});

test('Process: each offer row carries its badge and the 12.12 filters count them', () => {
  const at = PROMO.from + 60;
  const orders = [
    { ...order('OMC-270-001', at), id: '#1', buyer: 'A', total: 1 },
    { ...order('Inside-Out-Protocol', at), id: '#2', buyer: 'B', total: 1 },
    { ...order('OMC-090-001', at), id: '#3', buyer: 'C', total: 1 },
  ];
  const html = renderProcess({ orders, range: { label: '7 days' }, errors: {}, generatedAt: Date.now(), csrf: 'x' });
  assert.match(html, /data-promo="12\.12 Capsules 270"[^>]*>12\.12 Capsules 270 <b>1<\/b>/);
  assert.match(html, /data-promo="12\.12 Inside Out"[^>]*>12\.12 Inside Out <b>1<\/b>/);
  assert.equal((html.match(/class="p12"/g) ?? []).length, 2);
});

test('Process: an "only" chip counts parcels holding that pack and nothing else sold', () => {
  const at = PROMO.from + 60;
  const multi = (id, skus) => ({ ...order(skus[0], at), id, buyer: id, total: 1, lines: skus.map((sku) => ({ sku, qty: 1 })) });
  const orders = [
    multi('#1', ['OMC-270-001']),
    multi('#2', ['OMC-270-001', 'OMC-090-001']),
    multi('#3', ['OMC-270-001', 'Inside-Out-Protocol']),
    multi('#4', ['Inside-Out-Protocol']),
  ];
  const html = renderProcess({ orders, range: { label: '7 days' }, errors: {}, generatedAt: Date.now(), csrf: 'x' });
  assert.match(html, /data-promo="12\.12 Capsules 270"[^>]*>12\.12 Capsules 270 <b>3<\/b>/);
  assert.match(html, /data-promo="12\.12 Capsules 270 only"[^>]*>12\.12 Capsules 270 only <b>1<\/b>/);
  assert.match(html, /data-promo="12\.12 Inside Out only"[^>]*>12\.12 Inside Out only <b>1<\/b>/);
  // The only-form rides on the row beside the pack, which is what the Labels list reads.
  assert.match(html, /data-promo="12\.12 Capsules 270\|12\.12 Capsules 270 only"/);
});

test('the packer\'s breakdown follows the offer: offer contents for an offer order, the usual ones otherwise', async () => {
  const { packList } = await import('../src/pack-list.js');
  const said = (o) => packList(o).goods.map((g) => g.parts.map((p) => `${p.name}|${p.variant}|${p.qty}`));
  const line = (sku, at, channel = 'shopify') => ({ id: '#1', channel, createdAt: at, lines: [{ sku, qty: 2 }] });
  const inside = PROMO.from + 60, before = PROMO.from - 3600;

  assert.deepEqual(said(line('OMC-270-001', inside)), [['Moringa Capsules|180 caps|4']], 'two 180-cap tins each, 360 capsules');
  assert.deepEqual(said(line('OMC-270-001', before)), [['Moringa Capsules|90 caps|6']], 'the usual three jars');
  assert.deepEqual(said(line('OMC-270-001', inside, 'shopee')), [['Moringa Capsules|90 caps|6']], 'a marketplace order is not in the offer');
  const oil = (o) => said(o)[0].find((p) => /Oil/.test(p));
  assert.match(oil(line('Inside-Out-Protocol', inside)), /\|60 ml\|2$/);
  assert.match(oil(line('Inside-Out-Protocol', before)), /\|30 ml\|2$/);
});

test('the assignment board lists an offer parcel by the offer contents, like the packer sheet', async () => {
  const { boardSnapshot } = await import('../src/label-board.js');
  const NOW_S = PROMO.from + 3600;
  const mk = (id, createdAt) => ({ id, channel: 'shopify', stage: 'to_ship', buyer: id, createdAt, lines: [{ sku: 'OMC-270-001', qty: 1 }] });
  const open = [mk('#1', PROMO.from + 60), mk('#2', PROMO.from - 3600)];
  const snap = boardSnapshot({
    assignments: { orders: { 'shopify:#1': { to: 'a@x', at: NOW_S * 1000 }, 'shopify:#2': { to: 'a@x', at: NOW_S * 1000 } } },
    outstanding: open, arranged: Object.fromEntries(open.map((o) => [o.id, { at: NOW_S }])), now: NOW_S,
  });
  const said = (id) => snap.pending.find((c) => c.id === id).goods[0].parts.map((p) => `${p.variant}|${p.qty}`);
  assert.deepEqual(said('#1'), ['180 caps|2']);
  assert.deepEqual(said('#2'), ['90 caps|3']);
});

test('while 12.12 is live a marketplace parcel takes the shelf before a Shopify parcel that was handed out first', async (t) => {
  const { shortagesInTurn } = await import('../src/warehouse-reserve.js');
  const shelf = { items: { 'M-036': { qty: 1, name: 'Capsules 90' } }, orders: {}, recipes: {} };
  const o = (channel, id) => ({ id, channel, stage: 'to_ship', createdAt: OPENING_AT + 86400 * 400, lines: [{ sku: 'OMC90', qty: 1 }] });
  const shopify = o('shopify', '#1'), shopee = o('shopee', 'S1');
  const handed = { orders: { 'shopify:#1': { to: 'a@x', at: 1 } } };
  const verdict = () => { const m = shortagesInTurn(shelf, [shopify, shopee], handed, { fresh: ['shopee:S1'] }); return [m.get('shopify:#1').length, m.get('shopee:S1').length]; };

  t.mock.timers.enable({ apis: ['Date'], now: (PROMO.from + 3600) * 1000 });
  assert.deepEqual(verdict(), [1, 0], 'live: the marketplace parcel fits, the Shopify one is the one short');
  t.mock.timers.setTime((PROMO.until + 3600) * 1000);
  assert.deepEqual(verdict(), [0, 1], 'after the offer: the parcel handed out first keeps its goods, as before');
});
