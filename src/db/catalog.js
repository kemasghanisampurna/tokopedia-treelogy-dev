import { createHash } from 'node:crypto';
import { request, isSupabaseConfigured, loadSupabaseConfig } from './client.js';
import { allProducts, isRemoved, isBundle, findProduct } from '../master.js';
import { WAREHOUSE_DOC, OPENING_ITEMS, UNTRACKED, recipeOf, shelfItemName, openWarehouse, emptyWarehouse } from '../warehouse.js';
import { readDoc } from '../store/index.js';

/**
 * The product catalogue, published into the shared Supabase database.
 *
 * The Finance app lives in another repository but reads the same Postgres. To book an
 * order it has to know what this process knows and the marketplaces do not: that OMC90,
 * FREE-OMC-90-001 and 1731010208236603355 are all one jar, that a Discovery Pack is a
 * powder, an oil and a capsule jar, and what each of those takes off the shelf. Copying
 * that knowledge into the other codebase would mean two catalogues drifting apart, so
 * this one is the source and the database is only its mirror.
 *
 * Two tables, both written whole from a snapshot:
 *
 *   catalog_products     every master product, removed ones included - an old order still
 *                        names them and Finance must still resolve its spelling;
 *   catalog_shelf_items  every warehouse item a recipe can name, minus the packaging that
 *                        is not tracked at all.
 *
 * A row that is no longer in the snapshot is not deleted but marked removed, for the same
 * reason the master never deletes: something already booked may point at it.
 *
 * The secret key is the only thing that can write here (RLS on, no policies - the same as
 * public.orders), so this runs only on the server, never in a page.
 */

/** How often the long-running process republishes as a safety net. */
export const CATALOG_REPUBLISH_MS = 10 * 60_000;

/* ------------------------------------------------------------------ snapshot */

/** An object with its keys in order, so the same recipe always hashes the same. */
const sortedObject = (map) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

const bySku = (a, b) => (a.sku < b.sku ? -1 : a.sku > b.sku ? 1 : 0);
const byCode = (a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0);

/**
 * One master product as Finance reads it.
 *
 * `family` and `variant` are published as the master holds them, empty when unset - not
 * filled from the name the way the products page groups them - so a reader can tell "no
 * family" from "a family that happens to equal the name". `category` is the key
 * (powder, capsules, bundle...), the stable half; the label is display text.
 *
 * `components` are the bundle's master parts, resolved to their master SKU in case one
 * was typed as an alias; `recipe` is what one unit takes off the shelf with bundles
 * already resolved and every edit from the Stok page applied - recipeOf's answer, the
 * same one the picklist moves stock by. Null when the product takes nothing.
 */
function productRow(product, recipes) {
  const recipe = recipeOf(product.sku, recipes);
  return {
    sku: product.sku,
    name: String(product.name ?? product.sku),
    variant: String(product.variant ?? ''),
    family: String(product.family ?? ''),
    category: String(product.category ?? ''),
    aliases: [...new Set((product.aliases ?? []).map(String).filter((a) => a && a !== product.sku))],
    components: isBundle(product)
      ? product.components.map((c) => ({ sku: findProduct(c.sku)?.sku ?? c.sku, qty: Number(c.qty) }))
      : [],
    recipe: recipe && Object.keys(recipe).length ? sortedObject(recipe) : null,
    gift: Boolean(product.gift),
    removed: isRemoved(product.sku),
  };
}

/**
 * The shelf items, as the warehouse document holds them.
 *
 * openWarehouse has already put the sheet's opening items into a document that lacks
 * them, so OPENING_ITEMS here only covers a document that somehow has no items at all.
 * The name is the one every screen reads (shelfItemName): the catalogue's name where a
 * single product stands for the item - M-036 is "Moringa Capsules 90 caps" - and the
 * shelf's own where none does (Bowl, Wooden Box).
 */
function shelfRows(doc) {
  const items = doc?.items && Object.keys(doc.items).length
    ? doc.items
    : Object.fromEntries(OPENING_ITEMS.map(([code, name, uom, group]) => [code, { name, uom, group }]));
  const named = { ...doc, items };
  return Object.entries(items)
    .filter(([code]) => !UNTRACKED.has(code))
    .map(([code, item]) => ({
      code,
      name: String(shelfItemName(named, code) || item?.name || code),
      unit: String(item?.uom || item?.unit || 'PCS'),
      grp: String(item?.group || 'goods'),
      removed: false,
    }))
    .sort(byCode);
}

/**
 * Everything Finance needs, built from what this process holds right now. Pure.
 *
 * Products come from allProducts(), which is built from the whole index - removed
 * products included - rather than from PRODUCTS, which leaves them out.
 *
 * @param {object} warehouseDoc  the opened warehouse document (its items and recipes)
 * @returns {{products: object[], shelfItems: object[]}}
 */
export function buildCatalogSnapshot(warehouseDoc) {
  const recipes = warehouseDoc?.recipes ?? {};
  return {
    products: allProducts().map((product) => productRow(product, recipes)).sort(bySku),
    shelfItems: shelfRows(warehouseDoc),
  };
}

/** A fingerprint of a snapshot. The timestamp is not part of it: only content counts. */
export const snapshotHash = (snapshot) => createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');

/**
 * A PostgREST `in` list, every value quoted.
 *
 * SKUs carry characters that mean something to PostgREST's own grammar (the comma and
 * the parentheses of the list) and to a URL (`&`, `+`, a space in an alias). Inside
 * double quotes PostgREST reads the value literally, with `\` escaping `"` and itself;
 * the URL half is left to URLSearchParams in the client, which percent-encodes `&` and
 * `+` so they arrive as themselves.
 */
export function inList(values) {
  const quote = (v) => `"${String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  return `(${values.map(quote).join(',')})`;
}

/* ------------------------------------------------------------------ publish */

/** The warehouse document as the Stok page sees it: opened, untracked items forgotten. */
async function loadWarehouseDoc() {
  const doc = await readDoc(WAREHOUSE_DOC);
  return openWarehouse(doc ?? emptyWarehouse());
}

/** What this process last published, for the skip and for /api/status. */
const MEMORY = { hash: null };
const STATE = {
  last_attempt_at: null,
  last_published_at: null,
  last_result: null,
  reason: null,
  products: null,
  shelf_items: null,
  marked_removed: null,
  error: null,
};

/**
 * Write the snapshot: upsert both tables, then mark what has left the snapshot removed.
 *
 * Skipped when the snapshot is exactly the one this process last published - the safety
 * net runs every ten minutes and nearly always finds nothing new, and rewriting forty
 * rows to say so would only churn updated_at. The memory is per process and starts empty,
 * so every restart publishes once whatever the table holds; that is the point of the
 * publish at start.
 *
 * The upsert comes first and the sweep second. A product restored on the products page is
 * in the snapshot with removed=false, so the upsert brings its row back before the sweep
 * looks; the sweep only ever touches rows that are absent from the snapshot and not
 * already marked, so a quiet run changes no timestamps.
 *
 * @returns {Promise<{published: boolean, skipped?: string, products?: number, shelfItems?: number, markedRemoved?: number, hash?: string}>}
 */
export async function publishCatalog({
  doc = null,
  config = loadSupabaseConfig(),
  now = Date.now(),
  memory = MEMORY,
  force = false,
} = {}) {
  if (!isSupabaseConfigured(config)) return { published: false, skipped: 'unconfigured' };

  const warehouse = doc ?? await loadWarehouseDoc();
  const snapshot = buildCatalogSnapshot(warehouse);
  // An empty list would make the sweep below mark every row in the table removed. The
  // master always holds its base products, so this can only mean something upstream
  // broke - refuse loudly rather than tell Finance the catalogue is gone.
  if (snapshot.products.length === 0) throw new Error('snapshot katalog kosong - tidak diterbitkan');

  const hash = snapshotHash(snapshot);
  if (!force && memory.hash === hash) return { published: false, skipped: 'unchanged', hash };

  const at = new Date(now).toISOString();
  const common = { config, prefer: 'resolution=merge-duplicates,return=minimal' };
  await request('catalog_products', {
    ...common, method: 'POST', params: { on_conflict: 'sku' },
    body: snapshot.products.map((row) => ({ ...row, updated_at: at })),
  });
  if (snapshot.shelfItems.length) {
    await request('catalog_shelf_items', {
      ...common, method: 'POST', params: { on_conflict: 'code' },
      body: snapshot.shelfItems.map((row) => ({ ...row, updated_at: at })),
    });
  }

  // Rows the snapshot no longer has: a product dropped from the dashboard entirely, an
  // item no longer on the shelf. Marked, not deleted.
  const sweep = async (table, key, keys) => {
    if (keys.length === 0) return 0;
    const { body } = await request(table, {
      config,
      method: 'PATCH',
      params: { [key]: `not.in.${inList(keys)}`, removed: 'is.false', select: key },
      prefer: 'return=representation',
      body: { removed: true, updated_at: at },
    });
    return Array.isArray(body) ? body.length : 0;
  };
  const markedRemoved = await sweep('catalog_products', 'sku', snapshot.products.map((p) => p.sku))
    + await sweep('catalog_shelf_items', 'code', snapshot.shelfItems.map((i) => i.code));

  memory.hash = hash;
  return { published: true, products: snapshot.products.length, shelfItems: snapshot.shelfItems.length, markedRemoved, hash };
}

/* ------------------------------------------------------------------ triggers */

/**
 * One publish at a time, and at most one waiting behind it.
 *
 * A bulk removal on the products page saves one SKU after another, each asking for a
 * publish; ten requests in a row become the one running and one more that reads the
 * catalogue after the last save - not ten round trips racing each other into the table.
 */
let chain = Promise.resolve();
let waiting = null;

/**
 * Ask for a publish. Never throws and never needs awaiting: the save that asked has
 * already happened, and a database that is down must not turn it into an error on the
 * operator's screen. A failure is a warning in the log and the ten-minute net retries.
 *
 * Without Supabase credentials - the test runner, a laptop without .env - this does
 * nothing at all, not even read the warehouse document.
 */
export function requestCatalogPublish(reason = '') {
  if (!isSupabaseConfigured()) return Promise.resolve({ published: false, skipped: 'unconfigured' });
  if (waiting) return waiting;
  waiting = chain = chain.then(async () => {
    waiting = null;
    STATE.last_attempt_at = new Date().toISOString();
    STATE.reason = reason || null;
    try {
      const out = await publishCatalog();
      STATE.last_result = out.published ? 'published' : out.skipped;
      STATE.error = null;
      if (out.published) {
        STATE.last_published_at = STATE.last_attempt_at;
        STATE.products = out.products;
        STATE.shelf_items = out.shelfItems;
        STATE.marked_removed = out.markedRemoved;
        console.log(`katalog: ${out.products} produk dan ${out.shelfItems} barang gudang diterbitkan ke Supabase${reason ? ` (${reason})` : ''}${out.markedRemoved ? `; ${out.markedRemoved} ditandai dihapus` : ''}`);
      }
      return out;
    } catch (error) {
      STATE.last_result = 'error';
      STATE.error = error.message;
      console.warn(`katalog: gagal diterbitkan ke Supabase${reason ? ` (${reason})` : ''} - ${error.message}`);
      return { published: false, skipped: 'error', error: error.message };
    }
  });
  return waiting;
}

/**
 * The long-running server's half: publish once now - the master overlay is already laid
 * over the base list by the time this is called - and again every ten minutes, which
 * also carries over a change made by another process (the overlay is re-read every
 * minute, the warehouse document on every publish). The timer is unref'd so it never
 * holds a stopping process open.
 */
export function startCatalogPublisher({ intervalMs = CATALOG_REPUBLISH_MS } = {}) {
  void requestCatalogPublish('server mulai');
  const timer = setInterval(() => { void requestCatalogPublish('berkala'); }, intervalMs);
  timer.unref?.();
  return timer;
}

/** What /api/status reports: this process's last publish, never a network call. */
export function catalogPublishState() {
  return { configured: isSupabaseConfigured(), ...STATE };
}
