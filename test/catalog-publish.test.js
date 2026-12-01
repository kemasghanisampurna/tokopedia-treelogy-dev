import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalogSnapshot, publishCatalog, requestCatalogPublish, snapshotHash, inList } from '../src/db/catalog.js';
import { applyMasterOverlay } from '../src/master.js';
import { openWarehouse, emptyWarehouse, setRecipe, OPENING_AT } from '../src/warehouse.js';

/**
 * The catalogue as the Finance app reads it from Supabase. What matters is that the
 * mirror says exactly what this process believes - aliases, bundle parts, the recipe the
 * picklist actually moves stock by - and that a product taken off the products page is
 * marked, never silently missing or silently live.
 */

const opened = () => openWarehouse(emptyWarehouse(), { now: (OPENING_AT + 3600) * 1000 });
const row = (snapshot, sku) => snapshot.products.find((p) => p.sku === sku);

/** Every test leaves the catalogue as it found it: the base list, no overlay. */
const withOverlay = async (overlay, fn) => {
  applyMasterOverlay(overlay);
  try { return await fn(); } finally { applyMasterOverlay(null); }
};

test('a bundle carries its aliases, its master parts and the shelf items they resolve to', () => {
  const snapshot = buildCatalogSnapshot(opened());
  assert.deepEqual(row(snapshot, 'Discovery-Pack'), {
    sku: 'Discovery-Pack', name: 'The Discovery Pack', variant: '', family: '', category: 'bundle',
    aliases: ['The-Discovery-Pack', 'The Discovery Pack'],
    components: [{ sku: 'OMP-45-001', qty: 1 }, { sku: 'OMO-30-001', qty: 1 }, { sku: 'OMC-90-001', qty: 1 }],
    recipe: { 'M-035': 1, 'M-036': 1, 'M-038': 1 },
    gift: false, removed: false,
  });
  // A bundle of a bundle: MRS-002 is the Ritual Set plus powder, resolved all the way down.
  assert.deepEqual(row(snapshot, 'MRS-002').recipe, { 'M-035': 1, 'M-091': 1, 'M-092': 1, 'M-093': 1, 'M-094': 1 });
  assert.deepEqual(row(snapshot, 'MRS-002').components, [{ sku: 'MRS-001', qty: 1 }, { sku: 'OMP-45-001', qty: 1 }]);
});

test('a product that is not a bundle has no components, and its recipe may be several of one item', () => {
  const snapshot = buildCatalogSnapshot(opened());
  const caps270 = row(snapshot, 'OMC-270-001');
  assert.deepEqual(caps270.components, []);
  assert.deepEqual(caps270.recipe, { 'M-036': 3 });
  assert.deepEqual(caps270.aliases, []);
  // The set on its own is not a bundle of master products, but four shelf items.
  const ritual = row(snapshot, 'MRS-001');
  assert.deepEqual(ritual.components, []);
  assert.equal(ritual.family, 'Moringa Ritual Set');
  assert.equal(ritual.variant, 'tanpa powder');
  assert.deepEqual(ritual.recipe, { 'M-091': 1, 'M-092': 1, 'M-093': 1, 'M-094': 1 });
  // A gift is flagged; aliases from three channels all reach Finance.
  const gift = row(snapshot, 'Mystery-Gift');
  assert.equal(gift.gift, true);
  assert.deepEqual(gift.aliases, ['GFT-MYST-001', 'Mystery Gift', 'Oil-3ml']);
});

test('a recipe edited on the Stok page is the one published, and bundles built on it follow', () => {
  // Powder 45 g now takes two jars - the Discovery Pack and Ritual Set + 45 g change with it.
  const { doc } = setRecipe(opened(), { sku: 'OMP-45-001', parts: [{ code: 'M-035', qty: 2 }] });
  const snapshot = buildCatalogSnapshot(doc);
  assert.deepEqual(row(snapshot, 'OMP-45-001').recipe, { 'M-035': 2 });
  assert.equal(row(snapshot, 'Discovery-Pack').recipe['M-035'], 2);
  assert.equal(row(snapshot, 'MRS-002').recipe['M-035'], 2);

  // A recipe removed on the page ("takes nothing") is published as null, not as {}.
  const { doc: none } = setRecipe(opened(), { sku: 'Travel-Pouch', remove: true });
  assert.equal(row(buildCatalogSnapshot(none), 'Travel-Pouch').recipe, null);
});

test('removed products are published, marked removed; products added from the dashboard are too', () => withOverlay({
  products: { 'NEW-001': { name: 'Produk Baru', category: 'powder', aliases: ['NEW1'] } },
  removed: ['OMO-60-001'],
}, () => {
  const snapshot = buildCatalogSnapshot(opened());
  assert.equal(row(snapshot, 'OMO-60-001').removed, true, 'still resolvable, so still published');
  assert.deepEqual(row(snapshot, 'OMO-60-001').aliases, ['OMO60', '1731010063360886747']);
  assert.equal(row(snapshot, 'OMO-30-001').removed, false);
  assert.deepEqual(row(snapshot, 'NEW-001'), {
    sku: 'NEW-001', name: 'Produk Baru', variant: '', family: '', category: 'powder',
    aliases: ['NEW1'], components: [], recipe: null, gift: false, removed: false,
  });
}));

test('shelf items come from the warehouse document, untracked packaging left out', () => {
  const snapshot = buildCatalogSnapshot(opened());
  assert.equal(snapshot.shelfItems.length, 14);
  assert.deepEqual(snapshot.shelfItems.find((i) => i.code === 'M-093'), { code: 'M-093', name: 'Bowl', unit: 'PCS', grp: 'set', removed: false });
  // The name every screen reads: the catalogue's where one product is exactly that item.
  assert.equal(snapshot.shelfItems.find((i) => i.code === 'M-036').name, 'Moringa Capsules 90 caps');

  // A document still holding packaging (not opened, so not yet cleaned) does not publish it.
  const raw = { items: { 'M-036': { name: 'Caps', uom: 'PCS', group: 'goods', qty: 1 }, 'M-049': { name: 'Mailerbox', uom: 'PCS', group: 'set', qty: 9 } }, recipes: {} };
  assert.deepEqual(buildCatalogSnapshot(raw).shelfItems.map((i) => i.code), ['M-036']);
  // A document with no items at all falls back to the sheet's opening list.
  const codes = buildCatalogSnapshot({ items: {}, recipes: {} }).shelfItems.map((i) => i.code);
  assert.equal(codes.length, 14);
  assert.ok(!codes.includes('M-049'));
});

test('an in-list quotes every value, so & + and spaces arrive as themselves', () => {
  assert.equal(inList(['A', 'The-Movement-&-Relief', 'Inside-Out-60-Protocol180+30']), '("A","The-Movement-&-Relief","Inside-Out-60-Protocol180+30")');
  assert.equal(inList(['a"b', 'c\\d']), '("a\\"b","c\\\\d")');
});

/* ------------------------------------------------------------------ the publisher */

/** A host that does not exist, and fetch replaced: nothing here can reach Supabase. */
const FAKE = { url: 'http://127.0.0.1:1', secretKey: 'bukan-kunci' };

function stubFetch(handler) {
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => handler(String(url), init ?? {});
  return () => { globalThis.fetch = real; };
}
const answer = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: () => null },
  text: async () => (body === null ? '' : JSON.stringify(body)),
});

function recorder() {
  const calls = [];
  const restore = stubFetch((url, init) => {
    calls.push({ url: new URL(url), method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : null });
    if (init.method === 'PATCH') return answer(url.includes('catalog_products') ? [{ sku: 'OLD-001' }] : []);
    return answer(null, 201);
  });
  return { calls, restore };
}

test('the publisher upserts both tables, then marks whatever left the snapshot removed', async () => {
  const { calls, restore } = recorder();
  const now = Date.parse('2026-12-01T03:00:00Z');
  try {
    const out = await publishCatalog({ doc: opened(), config: FAKE, now, memory: {} });
    assert.equal(out.published, true);
    assert.equal(out.markedRemoved, 1);
  } finally { restore(); }

  assert.equal(calls.length, 4);
  const [products, shelf, sweepProducts, sweepShelf] = calls;

  assert.equal(products.method, 'POST');
  assert.equal(products.url.pathname, '/rest/v1/catalog_products');
  assert.equal(products.url.searchParams.get('on_conflict'), 'sku');
  assert.equal(products.headers.prefer, 'resolution=merge-duplicates,return=minimal');
  assert.equal(products.headers.authorization, `Bearer ${FAKE.secretKey}`);
  assert.equal(products.headers.apikey, FAKE.secretKey);
  const pack = products.body.find((p) => p.sku === 'Discovery-Pack');
  assert.equal(pack.updated_at, '2026-12-01T03:00:00.000Z');
  assert.deepEqual(pack.recipe, { 'M-035': 1, 'M-036': 1, 'M-038': 1 });
  // PostgREST needs every object of a bulk insert to carry the same keys.
  const keys = JSON.stringify(Object.keys(products.body[0]));
  assert.ok(products.body.every((p) => JSON.stringify(Object.keys(p)) === keys));

  assert.equal(shelf.method, 'POST');
  assert.equal(shelf.url.pathname, '/rest/v1/catalog_shelf_items');
  assert.equal(shelf.url.searchParams.get('on_conflict'), 'code');
  assert.equal(shelf.body.length, 14);
  assert.ok(shelf.body.every((i) => i.updated_at === '2026-12-01T03:00:00.000Z'));

  assert.equal(sweepProducts.method, 'PATCH');
  assert.equal(sweepProducts.url.pathname, '/rest/v1/catalog_products');
  assert.deepEqual(sweepProducts.body, { removed: true, updated_at: '2026-12-01T03:00:00.000Z' });
  // Only rows not already marked, so a quiet run moves no timestamps.
  assert.equal(sweepProducts.url.searchParams.get('removed'), 'is.false');
  const filter = sweepProducts.url.searchParams.get('sku');
  assert.match(filter, /^not\.in\.\(/);
  assert.ok(filter.includes('"The-Movement-&-Relief"'), filter);
  assert.ok(filter.includes('"Inside-Out-60-Protocol180+30"'), filter);
  assert.ok(filter.includes('"The-Inside-&-Out180+30"'), filter);
  // On the wire & and + are escaped, or PostgREST would read them as a new parameter and a space.
  const raw = sweepProducts.url.search;
  assert.ok(raw.includes('The-Movement-%26-Relief') && raw.includes('Protocol180%2B30'), raw);
  assert.ok(!/[&]Relief|180\+30/.test(raw), raw);

  assert.equal(sweepShelf.method, 'PATCH');
  assert.equal(sweepShelf.url.pathname, '/rest/v1/catalog_shelf_items');
  assert.match(sweepShelf.url.searchParams.get('code'), /^not\.in\.\("M-033",/);
});

test('an unchanged catalogue is not written twice; a change is', async () => {
  const memory = {};
  const doc = opened();
  let { calls, restore } = recorder();
  try {
    assert.equal((await publishCatalog({ doc, config: FAKE, memory })).published, true);
    const second = await publishCatalog({ doc, config: FAKE, memory });
    assert.equal(second.published, false);
    assert.equal(second.skipped, 'unchanged');
    assert.equal(calls.length, 4, 'the second publish sent nothing');
  } finally { restore(); }

  // Removing a product changes the snapshot, so it goes out again.
  ({ calls, restore } = recorder());
  try {
    await withOverlay({ removed: ['OMC-270-001'] }, async () => {
      const out = await publishCatalog({ doc, config: FAKE, memory });
      assert.equal(out.published, true);
    });
    assert.equal(calls[0].body.find((p) => p.sku === 'OMC-270-001').removed, true);
  } finally { restore(); }

  // A failed write is not remembered: the next run tries again rather than skipping.
  const failing = stubFetch(() => answer({ message: 'relation does not exist' }, 404));
  const fresh = {};
  try {
    await assert.rejects(publishCatalog({ doc, config: FAKE, memory: fresh }), /relation does not exist/);
    assert.equal(fresh.hash, undefined);
  } finally { failing(); }
});

test('the snapshot hash depends on content only', () => {
  const a = buildCatalogSnapshot(opened());
  const b = buildCatalogSnapshot(opened());
  assert.equal(snapshotHash(a), snapshotHash(b));
  const { doc } = setRecipe(opened(), { sku: 'OMC-270-001', parts: [{ code: 'M-037', qty: 1 }, { code: 'M-036', qty: 1 }] });
  assert.notEqual(snapshotHash(buildCatalogSnapshot(doc)), snapshotHash(a));
});

test('under the test runner a publish request never reaches the network or the store', async () => {
  let fetched = 0;
  const restore = stubFetch(() => { fetched += 1; return answer(null, 201); });
  try {
    const out = await requestCatalogPublish('uji');
    assert.deepEqual(out, { published: false, skipped: 'unconfigured' });
  } finally { restore(); }
  assert.equal(fetched, 0);
});
