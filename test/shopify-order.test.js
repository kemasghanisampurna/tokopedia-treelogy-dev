import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * A payment link is a Shopify draft order tagged "AI agent"; a paid link is that draft completed as paid.
 * Shopify is faked at the GraphQL boundary; its answers have the shapes the Admin API returns.
 */

const { ensureDraft, ensureShopifyOrder, dropDraft, draftInput, paymentRefForOrder, AI_AGENT_TAG } = await import('../src/payments/shopify-order.js');
const { settleFromXendit } = await import('../src/payments/checkout.js');
const { readDoc, writeDoc, resetStore, closeStore } = await import('../src/store/index.js');

process.env.XENDIT_SECRET_KEY = 'xnd_development_rahasia_uji';

test.after(async () => { await closeStore(); });
test.beforeEach(async () => { await resetStore(); });

function fakeShopify({ total = 922000, failComplete = 0, failCreate = 0 } = {}) {
  const drafts = new Map();
  const calls = [];
  let completeFailures = failComplete;
  let createFailures = failCreate;
  const graphql = async (query, variables) => {
    const op = /\b(draftOrder(?:Create|Complete|Delete|s)?)\s*\(/.exec(query)?.[1];
    calls.push(op);
    if (op === 'draftOrders') return { draftOrders: { nodes: [...drafts.values()].filter((d) => d.input.tags.includes(variables.query.replace('tag:', ''))).map(({ id, name, status, order }) => ({ id, name, status, order })).slice(0, 1) } };
    if (op === 'draftOrderCreate') {
      if (createFailures > 0) { createFailures -= 1; return { draftOrderCreate: { draftOrder: null, userErrors: [{ field: ['input'], message: 'Shopify sedang sibuk' }] } }; }
      const id = `gid://shopify/DraftOrder/${drafts.size + 1}`;
      drafts.set(id, { id, name: `#D${drafts.size + 9}`, status: 'OPEN', order: null, input: variables.input });
      return { draftOrderCreate: { draftOrder: { id, name: drafts.get(id).name, totalPriceSet: { shopMoney: { amount: String(total), currencyCode: 'IDR' } } }, userErrors: [] } };
    }
    if (op === 'draftOrder') return { draftOrder: drafts.get(variables.id) ?? null };
    if (op === 'draftOrderComplete') {
      if (completeFailures > 0) { completeFailures -= 1; return { draftOrderComplete: { draftOrder: null, userErrors: [{ field: ['id'], message: 'Stok tidak cukup' }] } }; }
      const d = drafts.get(variables.id);
      d.status = 'COMPLETED'; d.order = { id: 'gid://shopify/Order/9', name: '#17271' };
      return { draftOrderComplete: { draftOrder: { id: d.id, name: d.name, status: d.status, order: d.order }, userErrors: [] } };
    }
    if (op === 'draftOrderDelete') { drafts.delete(variables.input.id); return { draftOrderDelete: { deletedId: variables.input.id, userErrors: [] } }; }
    throw new Error(`unexpected Shopify call: ${op}`);
  };
  return { graphql, drafts, calls };
}

const record = (over = {}) => ({
  ref: 'TLG-AAA1', status: 'PENDING', total: 922000, subtotal: 920000, discount: 10000, voucher_code: 'HEMAT', note: 'tolong bubble wrap',
  items: [{ name: 'Moringa Capsules 90 kapsul (1 bulan)', quantity: 2, price: 455000, variant_id: 'gid://shopify/ProductVariant/44527085617340' }],
  gifts: [{ name: 'Moringa Seed Oil 3 ml' }], shipping: { method: 'regular', rate_handle: 'h', title: 'Domestic Shipping', cost: 12000 },
  customer: { name: 'Budi Santoso', phone: '6281234567890', email: 'budi@example.com' },
  shipping_address: { name: 'Budi Santoso', phone: '6281234567890', address1: 'Jl. Melati No. 5', address2: '', district: 'Coblong', city: 'Bandung', province: 'Jawa Barat', zip: '40132', country: 'ID' },
  xendit_id: 'inv-1', created_at: '2026-12-21T02:00:00.000Z', paid_at: null, ...over,
});
const seed = (over) => writeDoc('payments/TLG-AAA1', record(over));
const stored = () => readDoc('payments/TLG-AAA1');
const alerts = () => { const list = []; return { list, alert: async (text, k) => { list.push({ text, k }); } }; };

test('the draft carries what was quoted, the tag "AI agent" and the payment reference', () => {
  const input = draftInput(record());
  assert.equal(AI_AGENT_TAG, 'AI agent');
  assert.deepEqual(input.tags, ['AI agent', 'xendit', 'TLG-AAA1']);
  assert.deepEqual(input.lineItems, [{ variantId: 'gid://shopify/ProductVariant/44527085617340', quantity: 2 }]);
  assert.deepEqual(input.shippingLine, { title: 'Domestic Shipping', price: '12000.00' });
  assert.deepEqual(input.appliedDiscount, { title: 'HEMAT', description: 'Voucher HEMAT', value: 10000, valueType: 'FIXED_AMOUNT' });
  assert.equal(input.shippingAddress.address1, 'Jl. Melati No. 5');
  assert.equal(input.shippingAddress.address2, 'Coblong');
  assert.deepEqual([input.shippingAddress.city, input.shippingAddress.province, input.shippingAddress.zip, input.shippingAddress.countryCode], ['Bandung', 'Jawa Barat', '40132', 'ID']);
  assert.deepEqual([input.shippingAddress.firstName, input.shippingAddress.lastName, input.shippingAddress.phone], ['Budi', 'Santoso', '+6281234567890']);
  assert.equal(input.phone, '+6281234567890');
  assert.equal(input.email, 'budi@example.com');
  assert.match(input.note, /Dibayar lewat link TLG-AAA1/);
  assert.match(input.note, /HADIAH: Moringa Seed Oil 3 ml/);
  assert.match(input.note, /voucher HEMAT/);
  assert.match(input.note, /tolong bubble wrap/);
  assert.deepEqual(input.customAttributes, [{ key: 'Xendit ref', value: 'TLG-AAA1' }, { key: 'Hadiah', value: 'Moringa Seed Oil 3 ml' }]);
  const plain = draftInput(record({ discount: 0, voucher_code: '', gifts: [], note: '', customer: { name: 'Budi', phone: '6281234567890', email: 'bukan-email' } }));
  assert.equal('appliedDiscount' in plain, false);
  assert.equal('email' in plain, false);
  assert.deepEqual(plain.customAttributes, [{ key: 'Xendit ref', value: 'TLG-AAA1' }]);
});

test('a new link gets one draft, remembered on the payment, and asking again makes no second one', async () => {
  await seed();
  const shop = fakeShopify();
  const first = await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  assert.deepEqual([first.created, first.draft_name], [true, '#D9']);
  const again = await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  assert.equal(again.created, false);
  assert.equal(shop.drafts.size, 1);
  const doc = await stored();
  assert.deepEqual([doc.shopify_draft_id, doc.shopify_draft_name], ['gid://shopify/DraftOrder/1', '#D9']);
  assert.equal(doc.order_id, undefined, 'a draft is not an order');
});

test('a draft that could not be made now does not matter: the link stands, and the payment makes it', async () => {
  await seed();
  const shop = fakeShopify({ failCreate: 1 });
  const out = await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  assert.match(out.error, /Shopify sedang sibuk/);
  assert.equal((await stored()).shopify_draft_id, undefined);
  await writeDoc('payments/TLG-AAA1', { ...(await stored()), status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const paid = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() });
  assert.deepEqual([paid.order_id, paid.created], ['#17271', true]);
});

test('paid: the draft is completed as paid, the order name becomes the payment\'s order_id, and it happens once', async () => {
  await seed();
  const shop = fakeShopify();
  await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  await writeDoc('payments/TLG-AAA1', { ...(await stored()), status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const first = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() });
  assert.deepEqual([first.order_id, first.created], ['#17271', true]);
  const second = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() });
  assert.deepEqual([second.order_id, second.created], ['#17271', false]);
  assert.equal(shop.calls.filter((c) => c === 'draftOrderComplete').length, 1);
  assert.equal(shop.calls.filter((c) => c === 'draftOrderCreate').length, 1);
  const doc = await stored();
  assert.deepEqual([doc.order_id, doc.shopify_order_id, doc.order_error], ['#17271', 'gid://shopify/Order/9', null]);
  assert.equal(await paymentRefForOrder('#17271'), 'TLG-AAA1', 'a later change request finds the payment from the order name');
  assert.equal(await paymentRefForOrder('#99999'), null);
  // Not a pending payment any more: no further draft is made for it.
  assert.equal((await ensureDraft('TLG-AAA1', { graphql: shop.graphql })).skipped, 'not_pending');
});

test('a payment that is not paid makes no order', async () => {
  await seed();
  const shop = fakeShopify();
  assert.deepEqual(await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() }), { order_id: null, created: false });
  assert.deepEqual(shop.calls, []);
  assert.deepEqual(await ensureShopifyOrder('TLG-NONE', { graphql: shop.graphql, ...alerts() }), { order_id: null, created: false });
});

test('two confirmations at the same moment make one order and one draft', async () => {
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const shop = fakeShopify();
  const a = alerts();
  const out = await Promise.all([1, 2, 3].map(() => ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...a })));
  assert.deepEqual(out.map((o) => o.order_id), ['#17271', '#17271', '#17271']);
  assert.equal(shop.calls.filter((c) => c === 'draftOrderCreate').length, 1);
  assert.equal(shop.calls.filter((c) => c === 'draftOrderComplete').length, 1);
});

test('the link-time draft and the payment confirmation racing each other make one draft', async () => {
  await seed();
  const shop = fakeShopify();
  const early = ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  await writeDoc('payments/TLG-AAA1', { ...(await stored()), status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const [, paid] = await Promise.all([early, ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() })]);
  assert.equal(paid.order_id, '#17271');
  assert.equal(shop.drafts.size, 1);
});

test('Shopify refusing: the payment stays paid, the team is told with the draft to look at, and a later check heals it', async () => {
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const shop = fakeShopify({ failComplete: 1 });
  const a = alerts();
  const out = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...a });
  assert.equal(out.order_id, null);
  assert.match(out.error, /Stok tidak cukup/);
  assert.equal(a.list.length, 1);
  assert.match(a.list[0].text, /LUNAS/);
  assert.match(a.list[0].text, /#D9/);
  const doc = await stored();
  assert.equal(doc.status, 'PAID');
  assert.match(doc.order_error, /Stok tidak cukup/);
  const retry = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...a });
  assert.deepEqual([retry.order_id, retry.created], ['#17271', true]);
  assert.equal((await stored()).order_error, null);
  assert.equal(shop.drafts.size, 1, 'the same draft is completed, not a second one made');
});

test('a draft deleted in the Shopify admin is made again; a draft whose id was never saved is found by its tag', async () => {
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z', shopify_draft_id: 'gid://shopify/DraftOrder/404', shopify_draft_name: '#D1' });
  const shop = fakeShopify();
  const out = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() });
  assert.equal(out.order_id, '#17271');
  assert.equal(shop.drafts.size, 1);

  await resetStore();
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const lost = fakeShopify();
  await lost.graphql('mutation M($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id } } }', { input: draftInput(record()) }); // made earlier, the save of its id was lost
  const found = await ensureShopifyOrder('TLG-AAA1', { graphql: lost.graphql, ...alerts() });
  assert.equal(found.order_id, '#17271');
  assert.equal(lost.drafts.size, 1, 'no second draft');
});

test('a draft that was already completed (the record was lost after Shopify answered) is recorded, not completed twice', async () => {
  await seed();
  const shop = fakeShopify();
  await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  await writeDoc('payments/TLG-AAA1', { ...(await stored()), status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const draft = [...shop.drafts.values()][0];
  draft.status = 'COMPLETED'; draft.order = { id: 'gid://shopify/Order/9', name: '#17271' };
  const out = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...alerts() });
  assert.deepEqual([out.order_id, out.created], ['#17271', false]);
  assert.equal(shop.calls.includes('draftOrderComplete'), false);
});

test('a total in Shopify that differs from what was paid is flagged to the team, and the order is still made', async () => {
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const shop = fakeShopify({ total: 935000 });
  const a = alerts();
  const out = await ensureShopifyOrder('TLG-AAA1', { graphql: shop.graphql, ...a });
  assert.equal(out.order_id, '#17271');
  assert.equal(a.list.length, 1);
  assert.match(a.list[0].text, /935\.000/);
  assert.match(a.list[0].text, /922\.000/);
  const exact = fakeShopify({ total: 922000 });
  await resetStore();
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const quiet = alerts();
  await ensureShopifyOrder('TLG-AAA1', { graphql: exact.graphql, ...quiet });
  assert.equal(quiet.list.length, 0);
});

test('an expired link has its unpaid draft deleted; a paid or completed one is never touched', async () => {
  await seed();
  const shop = fakeShopify();
  await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  assert.deepEqual(await dropDraft('TLG-AAA1', { graphql: shop.graphql }), { skipped: 'nothing_to_drop' }, 'still pending: left alone');
  await writeDoc('payments/TLG-AAA1', { ...(await stored()), status: 'EXPIRED' });
  assert.deepEqual(await dropDraft('TLG-AAA1', { graphql: shop.graphql }), { dropped: true });
  assert.equal(shop.drafts.size, 0);
  assert.equal((await stored()).shopify_draft_id, null);

  await resetStore();
  await seed({ status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' });
  const kept = fakeShopify();
  await ensureShopifyOrder('TLG-AAA1', { graphql: kept.graphql, ...alerts() });
  assert.deepEqual(await dropDraft('TLG-AAA1', { graphql: kept.graphql }), { skipped: 'nothing_to_drop' });
  assert.equal(kept.drafts.size, 1);
});

test('the Xendit confirmation completes the draft: settle asks for the order and returns its Shopify name', async () => {
  await seed({ xendit_id: 'inv-1' });
  const shop = fakeShopify();
  await ensureDraft('TLG-AAA1', { graphql: shop.graphql });
  const invoice = { id: 'inv-1', external_id: 'TLG-AAA1', amount: 922000, status: 'PAID', paid_at: '2026-12-21T03:00:00.000Z' };
  const fetchImpl = async () => ({ ok: true, status: 200, json: async () => invoice, text: async () => JSON.stringify(invoice) });
  const out = await settleFromXendit('TLG-AAA1', { fetchImpl, orderHooks: { graphql: shop.graphql, ...alerts() }, notify: async () => {} });
  assert.deepEqual([out.status, out.order_id], ['PAID', '#17271']);
  assert.equal((await stored()).order_id, '#17271');

  // The other way out: unpaid and expired.
  await resetStore();
  await seed({ xendit_id: 'inv-1' });
  const lapsing = fakeShopify();
  await ensureDraft('TLG-AAA1', { graphql: lapsing.graphql });
  const expired = { ...invoice, status: 'EXPIRED' };
  await settleFromXendit('TLG-AAA1', { fetchImpl: async () => ({ ok: true, status: 200, json: async () => expired, text: async () => JSON.stringify(expired) }), orderHooks: { graphql: lapsing.graphql } });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(lapsing.drafts.size, 0, 'the expired link\'s draft is cleared away');
});
