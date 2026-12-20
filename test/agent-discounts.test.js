import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDiscount, fetchDiscounts, loadDiscounts, forgetDiscounts, toVoucher, CODE_DISCOUNTS_QUERY } from '../src/agent/discounts.js';
import { buildCatalog, VARIANT_MAP } from '../src/agent/catalog.js';
import { defaultConfig, saveItem, deleteItem } from '../src/agent/config-store.js';
import { loadCatalog } from '../src/agent/service.js';
import { loadPicks, addPicks, removePick, PICKS_DOC } from '../src/agent/discount-picks.js';
import { deleteDoc, closeStore } from '../src/store/index.js';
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

test.after(async () => { await closeStore(); });
test.beforeEach(async () => { await deleteDoc(PICKS_DOC); });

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
rows().forEach((r, i) => { r.id = String(i + 1); });
const withIds = () => rows().map((r, i) => ({ ...r, id: String(i + 1) }));

const storefront = () => VARIANT_MAP.map((r) => ({ handle: r.handle, variants: [{ id: r.id, title: r.title, price: '100000.00', available: true }] }));
const pick = (id, code = 'X') => ({ id, code, name: code, added_by: { name: 'Dewi', email: 'd@x.id' }, added_at: 1 });
const catalogWith = (discounts, picks) => buildCatalog({ storefrontProducts: storefront(), config: defaultConfig(), configSource: 'dashboard', discounts, picks }).body;

test('nothing is sent to the bot until somebody chooses it', () => {
  const body = catalogWith({ status: 'ok', items: withIds() }, []);
  assert.deepEqual(body.vouchers, []);
  assert.equal(body.vouchers_status, 'ok', 'an empty choice is a known state, not an outage');
  assert.deepEqual(catalogWith({ status: 'ok', items: withIds() }).vouchers, []);
});

test('the bot is given exactly the codes that were chosen, in the shape it has always had', () => {
  const body = catalogWith({ status: 'ok', items: withIds() }, [pick('1')]);
  assert.deepEqual(body.vouchers.map((v) => v.code), ['HEMAT10']);
  assert.deepEqual(Object.keys(body.vouchers[0]), ['id', 'name', 'code', 'detail', 'ends_at']);
  assert.equal(body.vouchers[0].detail, '10% off entire order • Minimum purchase of Rp700,000');
});

test('a chosen code that has since ended, run out or vanished from Shopify is no longer offered', () => {
  const body = catalogWith({ status: 'ok', items: withIds() }, [pick('1'), pick('2'), pick('3'), pick('4'), pick('99')]);
  assert.deepEqual(body.vouchers.map((v) => v.code), ['HEMAT10']);
});

test('when Shopify cannot be read the bot is told so, not that there are no codes', () => {
  for (const status of ['unavailable', 'no_access', 'not_configured']) {
    const body = catalogWith({ status, items: [] }, [pick('1')]);
    assert.deepEqual(body.vouchers, []);
    assert.equal(body.vouchers_status, 'unavailable', status);
  }
  assert.equal(catalogWith(undefined, [pick('1')]).vouchers_status, 'unavailable');
});

test('vouchers typed into the dashboard config no longer reach the bot', () => {
  const config = defaultConfig();
  assert.ok(config.vouchers.length > 0, 'the repo default still carries one');
  assert.deepEqual(buildCatalog({ storefrontProducts: storefront(), config, configSource: 'dashboard', discounts: { status: 'ok', items: withIds() }, picks: [] }).body.vouchers, []);
});

test('the catalog loader reads the choices too, and survives them failing', async () => {
  const products = async () => storefront();
  const config = async () => ({ config: defaultConfig(), source: 'dashboard', problem: null, updatedAt: null, updatedBy: null });
  const good = await loadCatalog({ products, config, discounts: async () => ({ status: 'ok', items: withIds() }), picks: async () => [pick('1')] });
  assert.deepEqual(good.body.vouchers.map((v) => v.code), ['HEMAT10']);
  const bad = await loadCatalog({ products, config, discounts: async () => { throw new Error('boom'); }, picks: async () => [pick('1')] });
  assert.equal(bad.status, 200);
  assert.equal(bad.body.vouchers_status, 'unavailable');
  const noPicks = await loadCatalog({ products, config, discounts: async () => ({ status: 'ok', items: withIds() }), picks: async () => { throw new Error('store down'); } });
  assert.deepEqual(noPicks.body.vouchers, [], 'a choice that cannot be read sends nothing');
});

// --- choosing ---------------------------------------------------------------------------------

const by = { id: 'u1', name: 'Dewi', email: 'dewi@treelogy.com' };
const shopify = async () => ({ status: 'ok', items: withIds() });

test('nothing is chosen at first', async () => {
  assert.deepEqual(await loadPicks(), []);
});

test('choosing a code stores which one, who chose it and when', async () => {
  const out = await addPicks(['1'], by, { discounts: shopify, now: () => 1_000 });
  assert.deepEqual(out.added.map((p) => p.code), ['HEMAT10']);
  const stored = await loadPicks();
  assert.deepEqual(stored.map((p) => [p.id, p.code, p.added_by.name, p.added_at]), [['1', 'HEMAT10', 'Dewi', 1_000]]);
});

test('choosing the same code twice keeps one, and several can be chosen at once', async () => {
  await addPicks(['1'], by, { discounts: shopify });
  const again = await addPicks(['1'], by, { discounts: shopify });
  assert.deepEqual(again.added, []);
  assert.equal((await loadPicks()).length, 1);
  const rowsMore = async () => ({ status: 'ok', items: [...withIds(), { ...normalizeDiscount(node({ codes: { nodes: [{ code: 'B2' }] } })), id: '7' }, { ...normalizeDiscount(node({ codes: { nodes: [{ code: 'B3' }] } })), id: '8' }] });
  const many = await addPicks(['7', '8'], by, { discounts: rowsMore });
  assert.deepEqual(many.added.map((p) => p.code), ['B2', 'B3']);
  assert.equal((await loadPicks()).length, 3);
});

test('only a code that exists in Shopify and is active can be chosen', async () => {
  await assert.rejects(() => addPicks(['99'], by, { discounts: shopify }), /not in Shopify/);
  await assert.rejects(() => addPicks(['2'], by, { discounts: shopify }), /not active/);
  await assert.rejects(() => addPicks([], by, { discounts: shopify }), /choose/i);
  await assert.rejects(() => addPicks(['1'], by, { discounts: async () => ({ status: 'no_access', items: [] }) }), /could not be read/);
  assert.deepEqual(await loadPicks(), []);
});

test('a choice can be taken back', async () => {
  await addPicks(['1'], by, { discounts: shopify });
  const out = await removePick('1', by);
  assert.equal(out.removed.code, 'HEMAT10');
  assert.deepEqual(await loadPicks(), []);
  await assert.rejects(() => removePick('1', by), /no longer/);
});

// --- the page ---------------------------------------------------------------------------------

const page = async ({ discounts, picks = [], role = 'owner' }) => renderAgent({
  catalog: { status: 503, body: {}, warnings: [] }, meta: { config: defaultConfig(), source: 'dashboard', problem: null, updatedAt: null, updatedBy: null },
  endpoint: 'https://api.example/api/catalog', keyed: true, keys: [], discounts, picks, shopAdminUrl: 'https://admin.shopify.com/store/treelogy/discounts',
  today: '2026-12-20', user: { id: 'o', email: 'o@x.id', name: 'O', role, status: 'active' }, csrf: 'c', flash: null,
  range: { preset: '7d', from: '2026-12-14', to: '2026-12-20', label: '7 hari', clamped: false }, errors: {}, shopeeShop: null, generatedAt: Date.now(),
});

test('the section starts empty, with one button, and the list and search are behind it', async () => {
  const html = await page({ discounts: { status: 'ok', items: withIds() } });
  assert.match(html, /<h3 id="ag-h-discounts">Discount voucher/);
  assert.match(html, /0 sent to the AI agent/);
  assert.match(html, /No discount is sent to the AI agent/);
  assert.match(html, /Add discount to AI agent/);
  // The list of everything Shopify has lives in the picker, which opens from the button.
  assert.match(html, /<dialog[^>]*id="ag-dc-pick"/);
  assert.match(html, /id="ag-dc-search"/);
  // The picker lists Shopify's active codes; an ended or not-yet-started one is not choosable at all,
  // and one that has run out is shown but cannot be ticked.
  const picker = html.split('id="ag-dc-pick"')[1].split('</dialog>')[0];
  assert.ok(picker.includes('>HEMAT10<'));
  assert.ok(picker.includes('>FULL<') && /value="3"[^>]*disabled/.test(picker));
  assert.ok(!picker.includes('>OLD<') && !picker.includes('>SOON<'));
  assert.ok(!html.split('id="ag-dc-pick"')[0].includes('>HEMAT10<'), 'nothing from Shopify is listed outside the picker until it is chosen');
  assert.ok(!/Add voucher/i.test(html));
  assert.ok(!/id="ag-h-vouchers"/.test(html));
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(body);
});

test('a chosen code is listed under the section, with a way to take it back', async () => {
  const html = await page({ discounts: { status: 'ok', items: withIds() }, picks: [pick('1', 'HEMAT10')] });
  assert.match(html, /1 sent to the AI agent/);
  assert.match(html, /agent_discount_remove/);
  assert.ok(!/No discount is sent to the AI agent/.test(html));
  const sent = html.split('id="ag-dc-sent"')[1].split('</ul>')[0];
  assert.ok(sent.includes('>HEMAT10<'));
  assert.ok(!sent.includes('>OLD<'));
});

test('a chosen code that Shopify has ended says so instead of pretending to be sent', async () => {
  const html = await page({ discounts: { status: 'ok', items: withIds() }, picks: [pick('2', 'OLD')] });
  assert.match(html, /Not being sent/i);
  assert.match(html, /0 sent to the AI agent/);
});

test('the picker marks a code for one customer or a segment, so nobody sends it by accident', async () => {
  const personal = { ...normalizeDiscount(node({ context: { __typename: 'DiscountCustomers' }, codes: { nodes: [{ code: 'CARE10163BACK' }] } })), id: '9' };
  const html = await page({ discounts: { status: 'ok', items: [...withIds(), personal] } });
  assert.match(html, /For specific customers/);
  assert.match(html, />CARE10163BACK</);
});

test('a code already chosen is not offered again in the picker', async () => {
  const html = await page({ discounts: { status: 'ok', items: withIds() }, picks: [pick('1', 'HEMAT10')] });
  const picker = html.split('id="ag-dc-pick"')[1].split('</dialog>')[0];
  assert.ok(!picker.includes('>HEMAT10<'));
});

test('a viewer sees what is sent but has no button to change it', async () => {
  const html = await page({ discounts: { status: 'ok', items: withIds() }, picks: [pick('1', 'HEMAT10')], role: 'viewer' });
  assert.ok(html.includes('>HEMAT10<'));
  assert.ok(!/Add discount to AI agent/.test(html));
  assert.ok(!/id="ag-dc-pick"/.test(html));
  assert.ok(!/agent_discount_remove/.test(html));
});

test('without the permission the page says exactly what to grant', async () => {
  const html = await page({ discounts: { status: 'no_access', items: [], problem: 'needs read_discounts' } });
  assert.match(html, /read_discounts/);
  assert.ok(!/Add discount to AI agent/.test(html), 'nothing to choose from');
});

test('an outage offers a retry and does not pretend there are no discounts', async () => {
  const html = await page({ discounts: { status: 'unavailable', items: [] } });
  assert.match(html, /Try again/);
  assert.ok(!/No discount codes/i.test(html));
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

// --- through the dashboard's write path -----------------------------------------------------

const { handleWrite } = await import('../api/dashboard.js');
const owner = { id: 'owner', email: 'o@x', name: 'Owner', role: 'owner', status: 'active' };
const viewer = { id: 'v', email: 'v@x', name: 'Viewer', role: 'viewer', status: 'active' };
const form = (pairs) => { const f = new URLSearchParams(); for (const [k, v] of pairs) f.append(k, v); return f; };

test('a viewer can neither add nor take back a discount for the AI agent', async () => {
  await assert.rejects(() => handleWrite(form([['action', 'agent_discount_add'], ['id', '1']]), '127.0.0.1', viewer, 'c'), /can only view/);
  await assert.rejects(() => handleWrite(form([['action', 'agent_discount_remove'], ['id', '1']]), '127.0.0.1', viewer, 'c'), /can only view/);
});

test('adding with nothing ticked, or while Shopify cannot be read, is refused and stores nothing', async () => {
  await assert.rejects(() => handleWrite(form([['action', 'agent_discount_add']]), '127.0.0.1', owner, 'c'), /choose at least one/);
  await assert.rejects(() => handleWrite(form([['action', 'agent_discount_add'], ['id', '1']]), '127.0.0.1', owner, 'c'), /could not be read/);
  assert.deepEqual(await loadPicks(), []);
});

test('taking back a discount that is not chosen says so, and is logged as a refusal by the caller', async () => {
  await assert.rejects(() => handleWrite(form([['action', 'agent_discount_remove'], ['id', '1']]), '127.0.0.1', owner, 'c'), /no longer chosen/);
});
