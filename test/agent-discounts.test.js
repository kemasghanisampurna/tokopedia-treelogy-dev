import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDiscount, fetchDiscounts, loadDiscounts, forgetDiscounts, toVoucher, CODE_DISCOUNTS_QUERY } from '../src/agent/discounts.js';
import { buildCatalog, VARIANT_MAP } from '../src/agent/catalog.js';
import { defaultConfig, saveItem, deleteItem } from '../src/agent/config-store.js';
import { loadCatalog } from '../src/agent/service.js';
import { renderAgent } from '../src/pages/agent.js';

/**
 * Discount vouchers come from Shopify, read-only: the codes the team made in Shopify are the
 * codes the bot may offer, so nothing is typed in twice and nothing can drift. The dashboard
 * lists them and searches them; it never creates one.
 */

const node = (over = {}) => ({
  id: 'gid://shopify/DiscountCodeNode/1',
  discount: {
    __typename: 'DiscountCodeBasic', title: 'Potongan 10%', summary: '10% off entire order • Minimum purchase of Rp700,000', status: 'ACTIVE',
    startsAt: '2026-12-01T00:00:00Z', endsAt: '2026-12-31T16:00:00Z', usageLimit: null, asyncUsageCount: 3,
    context: { __typename: 'DiscountBuyerSelectionAll' }, codes: { nodes: [{ code: 'HEMAT10' }] }, ...over,
  },
});

test('a Shopify code discount becomes one tidy row, dates read as WITA', () => {
  assert.deepEqual(normalizeDiscount(node()), {
    id: '1', code: 'HEMAT10', codes: ['HEMAT10'], name: 'Potongan 10%', kind: 'amount_off', audience: 'everyone',
    summary: '10% off entire order • Minimum purchase of Rp700,000', status: 'active',
    starts_at: '2026-12-01', ends_at: '2027-01-01', usage_limit: null, times_used: 3,
  });
});

test('every kind of code discount is read, and one without a code is not a voucher', () => {
  assert.equal(normalizeDiscount(node({ __typename: 'DiscountCodeFreeShipping' })).kind, 'free_shipping');
  assert.equal(normalizeDiscount(node({ __typename: 'DiscountCodeBxgy' })).kind, 'buy_x_get_y');
  assert.equal(normalizeDiscount(node({ __typename: 'DiscountCodeApp', summary: undefined })).summary, '');
  assert.equal(normalizeDiscount(node({ codes: { nodes: [] } })), null);
  assert.equal(normalizeDiscount({ id: 'gid://shopify/DiscountCodeNode/2', discount: null }), null);
});

test('statuses are Shopify\'s own words, lower-cased', () => {
  assert.equal(normalizeDiscount(node({ status: 'EXPIRED' })).status, 'expired');
  assert.equal(normalizeDiscount(node({ status: 'SCHEDULED' })).status, 'scheduled');
});

test('the list is read page by page and shown active first', async () => {
  const pages = [
    { discountNodes: { pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [node({ title: 'Lama', status: 'EXPIRED', codes: { nodes: [{ code: 'OLD' }] } })] } },
    { discountNodes: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [node({ title: 'Baru', codes: { nodes: [{ code: 'NEW' }] } }), node({ title: 'Nanti', status: 'SCHEDULED', codes: { nodes: [{ code: 'SOON' }] } })] } },
  ];
  const seen = [];
  const graphql = async (query, vars) => { seen.push(vars.cursor ?? null); return pages[seen.length - 1]; };
  const rows = await fetchDiscounts({ graphql });
  assert.deepEqual(seen, [null, 'c1']);
  assert.deepEqual(rows.map((r) => r.code), ['NEW', 'SOON', 'OLD']);
});

test('the query asks for code discounts only, and only reads', () => {
  assert.match(CODE_DISCOUNTS_QUERY, /method:code/);
  assert.ok(!/mutation/i.test(CODE_DISCOUNTS_QUERY));
});

test('a missing permission is told apart from an outage', async () => {
  forgetDiscounts();
  const noScope = await loadDiscounts({ fetch: async () => { throw new Error('Access denied for discountNodes field. Required access: `read_discounts` access scope.'); }, configured: () => true, force: true });
  assert.equal(noScope.status, 'no_access');
  assert.match(noScope.problem, /read_discounts/);
  forgetDiscounts();
  const down = await loadDiscounts({ fetch: async () => { throw new Error('HTTP 502'); }, configured: () => true, force: true });
  assert.equal(down.status, 'unavailable');
  forgetDiscounts();
  const ok = await loadDiscounts({ fetch: async () => [normalizeDiscount(node())], configured: () => true, force: true });
  assert.deepEqual([ok.status, ok.items.length], ['ok', 1]);
  forgetDiscounts();
  assert.equal((await loadDiscounts({ configured: () => false, force: true })).status, 'not_configured');
});

// --- what the bot is told ---------------------------------------------------------------

const rows = () => [
  normalizeDiscount(node()),
  normalizeDiscount(node({ title: 'Lama', status: 'EXPIRED', codes: { nodes: [{ code: 'OLD' }] } })),
  normalizeDiscount(node({ title: 'Habis', usageLimit: 5, asyncUsageCount: 5, codes: { nodes: [{ code: 'FULL' }] } })),
  normalizeDiscount(node({ title: 'Nanti', status: 'SCHEDULED', codes: { nodes: [{ code: 'SOON' }] } })),
];

const storefront = () => VARIANT_MAP.map((r) => ({ handle: r.handle, variants: [{ id: r.id, title: r.title, price: '100000.00', available: true }] }));

test('the bot is offered only the codes a buyer can use today', () => {
  const body = buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard', discounts: { status: 'ok', items: rows() } }).body;
  assert.deepEqual(body.vouchers.map((v) => v.code), ['HEMAT10']);
  assert.deepEqual(Object.keys(body.vouchers[0]), ['id', 'name', 'code', 'detail', 'ends_at']);
  assert.equal(body.vouchers_status, 'ok');
  assert.equal(body.vouchers[0].detail, '10% off entire order • Minimum purchase of Rp700,000');
});

test('when Shopify cannot be read the bot is told so, not that there are no codes', () => {
  for (const status of ['unavailable', 'no_access', 'not_configured']) {
    const body = buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard', discounts: { status, items: [] } }).body;
    assert.deepEqual(body.vouchers, []);
    assert.equal(body.vouchers_status, 'unavailable', status);
  }
  const absent = buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard' }).body;
  assert.equal(absent.vouchers_status, 'unavailable');
});

test('vouchers typed into the dashboard config no longer reach the bot', () => {
  const config = defaultConfig();
  assert.ok(config.vouchers.length > 0, 'the repo default still carries one');
  const body = buildCatalog({ storefrontProducts: storefront(), config, configSource: 'dashboard', discounts: { status: 'ok', items: [] } }).body;
  assert.deepEqual(body.vouchers, []);
});

test('the catalog loader reads the discounts too, and survives them failing', async () => {
  const products = async () => storefront();
  const config = async () => ({ config: defaultConfig(), source: 'dashboard', problem: null, updatedAt: null, updatedBy: null });
  const good = await loadCatalog({ products, config, discounts: async () => ({ status: 'ok', items: rows() }) });
  assert.deepEqual(good.body.vouchers.map((v) => v.code), ['HEMAT10']);
  const bad = await loadCatalog({ products, config, discounts: async () => { throw new Error('boom'); } });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.vouchers_status, 'unavailable');
});

test('a voucher can no longer be created, changed or deleted from the dashboard', async () => {
  const by = { id: 'o', name: 'O', email: 'o@x.id' };
  await assert.rejects(() => saveItem('vouchers', { name: 'V', code: 'ABC', detail: 'x' }, '', by), /Shopify/);
  await assert.rejects(() => deleteItem('vouchers', 'hargatetap', by), /Shopify/);
});

// --- the page ---------------------------------------------------------------------------

const page = async ({ discounts, role = 'owner' }) => renderAgent({
  catalog: { status: 503, body: {}, warnings: [] }, meta: { config: defaultConfig(), source: 'dashboard', problem: null, updatedAt: null, updatedBy: null },
  endpoint: 'https://api.example/api/catalog', keyed: true, keys: [], discounts, shopAdminUrl: 'https://admin.shopify.com/store/treelogy/discounts',
  today: '2026-12-20', user: { id: 'o', email: 'o@x.id', name: 'O', role, status: 'active' }, csrf: 'c', flash: null,
  range: { preset: '7d', from: '2026-12-14', to: '2026-12-20', label: '7 hari', clamped: false }, errors: {}, shopeeShop: null, generatedAt: Date.now(),
});

test('the section is "Discount voucher", lists what Shopify has, searchable, with nothing to add', async () => {
  const html = await page({ discounts: { status: 'ok', items: rows() } });
  assert.match(html, /<h3 id="ag-h-discounts">Discount voucher/);
  assert.match(html, /1 active of 4/);
  for (const code of ['HEMAT10', 'OLD', 'FULL', 'SOON']) assert.ok(html.includes(`>${code}<`), code);
  assert.match(html, /id="ag-dc-search"/);
  assert.match(html, /admin\.shopify\.com\/store\/treelogy\/discounts/);
  assert.ok(!/Add voucher/i.test(html));
  assert.ok(!/data-ag-new="vouchers"/.test(html));
  assert.ok(!/id="ag-h-vouchers"/.test(html));
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(body);
});

test('without the permission the page says exactly what to grant', async () => {
  const html = await page({ discounts: { status: 'no_access', items: [], problem: 'needs read_discounts' } });
  assert.match(html, /read_discounts/);
  assert.match(html, /Shopify/);
});

test('an outage offers a retry and does not pretend there are no discounts', async () => {
  const html = await page({ discounts: { status: 'unavailable', items: [] } });
  assert.match(html, /Try again/);
  assert.ok(!/No discount codes/i.test(html));
});

test('a viewer sees the same list', async () => {
  const html = await page({ discounts: { status: 'ok', items: rows() }, role: 'viewer' });
  assert.ok(html.includes('>HEMAT10<'));
});

test('the toVoucher shape is what the bot has always had', () => {
  assert.deepEqual(toVoucher(normalizeDiscount(node())), { id: '1', name: 'Potongan 10%', code: 'HEMAT10', detail: '10% off entire order • Minimum purchase of Rp700,000', ends_at: '2027-01-01' });
});

// --- a personal code is not for the bot to hand out -------------------------------------------

test('who a code is for is read from Shopify\'s own buyer selection', () => {
  const audience = (typename) => normalizeDiscount(node({ context: typename ? { __typename: typename } : undefined })).audience;
  assert.equal(audience('DiscountBuyerSelectionAll'), 'everyone');
  assert.equal(audience('DiscountCustomers'), 'customers');
  assert.equal(audience('DiscountCustomerSegments'), 'segments');
  assert.equal(audience('DiscountMarkets'), 'restricted');
  assert.equal(audience(undefined), 'restricted', 'not knowing who it is for is not "everyone"');
});

test('only a code for everyone is offered: CARE10163BACK (100% off, one customer) never reaches the bot', () => {
  const personal = normalizeDiscount(node({ title: 'CARE10163BACK', summary: '100% off Organic Moringa Capsules (2 months) • For 1 customer', context: { __typename: 'DiscountCustomers' }, codes: { nodes: [{ code: 'CARE10163BACK' }] } }));
  const segment = normalizeDiscount(node({ context: { __typename: 'DiscountCustomerSegments' }, codes: { nodes: [{ code: 'WHATSAPP5' }] } }));
  const open = normalizeDiscount(node());
  const body = buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard', discounts: { status: 'ok', items: [personal, segment, open] } }).body;
  assert.deepEqual(body.vouchers.map((v) => v.code), ['HEMAT10']);
});

test('the page shows a personal code but says it is not sent to the bot', async () => {
  const personal = normalizeDiscount(node({ context: { __typename: 'DiscountCustomers' }, codes: { nodes: [{ code: 'CARE10163BACK' }] } }));
  const html = await page({ discounts: { status: 'ok', items: [normalizeDiscount(node()), personal] } });
  assert.match(html, /1 active of 2/);
  assert.match(html, /specific customers/i);
  assert.match(html, />CARE10163BACK</);
  assert.match(html, /not sent to the bot/i);
});
