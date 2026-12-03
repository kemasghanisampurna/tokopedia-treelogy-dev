import { readDoc, updateDoc } from './store/index.js';
import { cached, invalidate } from './cache.js';
import { findProduct, allProducts, isRemoved } from './master.js';
import { recipeOf } from './warehouse.js';
import { reserveFor, figuresFor } from './warehouse-reserve.js';
import { GIFT_CHANNELS, GIFT_STAGES } from './gift-lines.js';

/**
 * Gifts added to marketplace orders from the order popup (asked 3 Dec 2026): "add product
 * as a gift", only while the shelf can give it.
 *
 * Kept in one store document, keyed "channel:id", and laid over every order as it is read
 * (`withGifts`), the way Shopee's recipient names and the received money are. The platform
 * never hears about it - its order stays what the buyer bought - and the money never
 * does either (src/gift-lines.js). The shelf does: a gift is claimed the moment it is
 * added (the Stok page's "diproses"), held against "di rak" when the label is printed,
 * and taken off at the picklist with the rest of the parcel.
 *
 * Because the warehouse remembers what it counted for each order, every path that counts
 * an order against the shelf must see the same gifts, or the difference reads as an edit
 * and the gift goes back on. syncWarehouse therefore reads them strictly: a document that
 * cannot be read stops the count rather than letting it go ahead without them.
 *
 * Changes are allowed only while the parcel is still to be packed: paid or awaiting
 * payment, label not printed, not yet taken by the warehouse. After that the box is
 * closed, and the gift is shown, locked.
 */

export const GIFTS_DOC = 'orders/gifts.json';
export const emptyGifts = () => ({ version: 1, orders: {}, tokens: {} });

/** Most units of one product given with one order, and most products per order. */
export const GIFT_LIMITS = { qty: 20, lines: 8 };
/** Entries kept this long after their last change; an order that old is long packed. */
export const GIFT_KEEP_DAYS = 120;
const MAX_TOKENS = 500;

export const giftKey = (channel, id) => `${channel}:${id}`;

/** The gifts document, from a 3-second cache. Throws when the store cannot be read. */
export function loadGifts({ fresh = false } = {}) {
  if (fresh) invalidate('gifts');
  return cached('gifts', 3_000, async () => (await readDoc(GIFTS_DOC)) ?? emptyGifts());
}

/**
 * Lay the gifts over orders. Pure. An order with gifts gets `gifts`; one without loses any
 * `gifts` it carried (a stale copy, never the platform's), so the document is the only
 * truth. Orders that do not change are returned as they were.
 */
export function applyGifts(orders, doc) {
  const book = doc?.orders ?? {};
  return (orders ?? []).map((order) => {
    if (!order?.id || !order.channel) return order;
    const entry = GIFT_CHANNELS.has(order.channel) ? book[giftKey(order.channel, order.id)] : null;
    const lines = (entry?.lines ?? []).filter((l) => l?.sku && Number(l.qty) > 0);
    if (!lines.length) {
      if (!('gifts' in order)) return order;
      const { gifts: _drop, ...rest } = order;
      return rest;
    }
    return {
      ...order,
      gifts: lines.map((l) => {
        const product = findProduct(l.sku);
        return { sku: product?.sku ?? l.sku, name: product?.name ?? l.name ?? l.sku, variant: product ? (product.variant ?? '') : (l.variant ?? ''), qty: Number(l.qty), by: l.by ?? '', at: Number(l.at) || 0 };
      }),
    };
  });
}

/**
 * The gifts laid over orders, read from the store. `strict` throws when they cannot be
 * read (the warehouse count); otherwise the orders come back without gifts and a warning.
 */
export async function withGifts(orders, { strict = false, read = loadGifts } = {}) {
  if (!Array.isArray(orders) || orders.length === 0) return orders;
  try {
    return applyGifts(orders, await read());
  } catch (error) {
    if (strict) throw new Error(`hadiah pesanan tidak terbaca - ${error.message}`);
    console.warn(`hadiah: dokumen tidak terbaca, pesanan tampil tanpa hadiah - ${error.message}`);
    return orders;
  }
}

/**
 * Whether gifts on this order may still change. Pure.
 *
 * @param {object} order
 * @param {{printed?: object, warehouse?: object}} ctx the print ledger and the shelf
 * @returns {{ok: boolean, reason: string, text: string}}
 */
export function giftEligibility(order, { printed = {}, warehouse = null } = {}) {
  const no = (reason, text) => ({ ok: false, reason, text });
  if (!order) return no('not_found', 'pesanan tidak ditemukan');
  if (!GIFT_CHANNELS.has(order.channel)) return no('channel', 'hadiah hanya untuk pesanan Tokopedia, TikTok Shop dan Shopee');
  if (!GIFT_STAGES.has(order.stage)) return no('stage', 'pesanan ini sudah tidak dikemas lagi');
  if (printed?.[giftKey(order.channel, order.id)] ?? printed?.[order.id]) return no('printed', 'label sudah dicetak - isi paket sudah terkunci');
  const counted = warehouse?.orders?.[`${order.channel}|${order.id}`];
  if (counted && !counted.undone) return no('counted', 'barangnya sudah keluar dari gudang');
  return { ok: true, reason: 'ok', text: '' };
}

/**
 * How many units of each product the shelf can still give, for every product it can
 * measure: "tersedia" on the Stok page (di rak minus every paid, unprinted parcel's
 * claim, gifts included), divided by the product's recipe. A product without a recipe
 * cannot be measured and is not offered.
 *
 * @returns {Map<string, number>} master SKU -> units
 */
export function giftStock(warehouse, openOrders) {
  const reserve = reserveFor(warehouse, openOrders ?? []);
  const edited = warehouse?.recipes ?? {};
  const out = new Map();
  for (const product of allProducts()) {
    if (isRemoved(product.sku)) continue;
    const recipe = recipeOf(product.sku, edited);
    if (!recipe || !Object.keys(recipe).length) continue;
    let units = Infinity;
    for (const [code, per] of Object.entries(recipe)) {
      if (!warehouse?.items?.[code]) { units = 0; break; }
      const { available } = figuresFor(warehouse.items[code], reserve, code);
      units = Math.min(units, Math.floor(Math.max(0, available) / Math.max(Number(per) || 1, 1)));
    }
    out.set(product.sku, Number.isFinite(units) ? units : 0);
  }
  return out;
}

/**
 * The products the picker offers, gifts first, each with what the shelf can give.
 * @returns {Array<{sku, name, variant, img, gift: boolean, available: number}>}
 */
export function giftCatalog(stock, images = {}) {
  const rows = [];
  for (const [sku, available] of stock) {
    const product = findProduct(sku);
    if (!product) continue;
    const hit = images?.[product.sku];
    rows.push({ sku: product.sku, name: product.name, variant: product.variant ?? '', img: hit?.thumb || hit?.url || '', gift: product.gift === true, available });
  }
  return rows.sort((a, b) => Number(b.gift) - Number(a.gift) || Number(b.available > 0) - Number(a.available > 0)
    || a.name.localeCompare(b.name) || a.variant.localeCompare(b.variant, 'id', { numeric: true }));
}

const trimTokens = (tokens) => {
  const keys = Object.keys(tokens);
  if (keys.length <= MAX_TOKENS) return tokens;
  const keep = keys.sort((a, b) => tokens[b] - tokens[a]).slice(0, MAX_TOKENS);
  return Object.fromEntries(keep.map((k) => [k, tokens[k]]));
};

/**
 * One change to one order's gifts. Pure: the document in, the next document out.
 *
 * Adding a product the order already has as a gift adds to it. Adding is measured against
 * `available` - what the shelf can still give, worked out by the caller against this very
 * document - and refused when it does not cover the units asked. Removing takes the
 * product off entirely.
 *
 * @param {object} doc the gifts document
 * @param {{key: string, sku: string, qty?: number, mode: 'add'|'remove', by: string, token?: string, available?: number|null}} change
 * @returns {{doc: object, line: object|null, duplicate?: boolean}}
 */
export function changeGifts(doc, { key, sku, qty = 0, mode, by = '', token = '', available = null }, { now = Date.now() } = {}) {
  const base = { ...emptyGifts(), ...(doc ?? {}) };
  if (token && base.tokens?.[token]) return { doc: base, line: null, duplicate: true };
  const product = findProduct(sku);
  if (!product) throw new Error(`produk ${sku || '(kosong)'} tidak dikenal`);
  const name = [product.name, product.variant].filter(Boolean).join(' ');
  const at = Math.floor(now / 1000);
  const entry = base.orders?.[key] ?? { lines: [] };
  const lines = (entry.lines ?? []).map((l) => ({ ...l }));
  const index = lines.findIndex((l) => (findProduct(l.sku)?.sku ?? l.sku) === product.sku);
  let line = null;

  if (mode === 'add') {
    if (!Number.isInteger(qty) || qty < 1) throw new Error('jumlah hadiah harus bilangan bulat, minimal 1');
    const total = (index >= 0 ? Number(lines[index].qty) || 0 : 0) + qty;
    if (total > GIFT_LIMITS.qty) throw new Error(`paling banyak ${GIFT_LIMITS.qty} ${name} sebagai hadiah per pesanan`);
    if (index < 0 && lines.length >= GIFT_LIMITS.lines) throw new Error(`paling banyak ${GIFT_LIMITS.lines} produk hadiah per pesanan`);
    if (available === null || available === undefined) throw new Error(`stok ${name} tidak bisa diukur, jadi tidak bisa dijadikan hadiah`);
    if (available < qty) throw new Error(available <= 0 ? `stok ${name} habis - tidak bisa ditambahkan` : `stok ${name} tidak cukup: tersedia ${available}, diminta ${qty}`);
    line = { sku: product.sku, name: product.name, variant: product.variant ?? '', qty: total, by, at };
    if (index >= 0) lines[index] = line; else lines.push(line);
  } else if (mode === 'remove') {
    if (index < 0) throw new Error(`${name} bukan hadiah pada pesanan ini`);
    line = lines[index];
    lines.splice(index, 1);
  } else {
    throw new Error('perubahan hadiah tidak dikenal');
  }

  const orders = { ...(base.orders ?? {}) };
  if (lines.length) orders[key] = { lines, updatedAt: at, updatedBy: by };
  else delete orders[key];
  const cutoff = at - GIFT_KEEP_DAYS * 86400;
  for (const [k, e] of Object.entries(orders)) if ((Number(e.updatedAt) || 0) < cutoff) delete orders[k];
  const tokens = token ? trimTokens({ ...(base.tokens ?? {}), [token]: at }) : (base.tokens ?? {});
  return { doc: { ...base, orders, tokens }, line };
}

/**
 * Change an order's gifts in one transaction, measuring the shelf against the document as
 * it stands inside it - so two people giving the last pouch at the same moment cannot
 * both succeed. The order must already have been read fresh and judged eligible.
 *
 * @param {{order: object, sku: string, qty?: number, mode: 'add'|'remove', by: string, token?: string}} input
 * @param {{warehouse: object, openOrders: object[]}} shelf the shelf and every open order, read fresh
 * @returns {Promise<{line: object|null, duplicate: boolean, left: number|null}>}
 */
export async function saveGift(input, { warehouse, openOrders }, { now = Date.now(), update = updateDoc } = {}) {
  const key = giftKey(input.order.channel, input.order.id);
  const product = findProduct(input.sku);
  let out = { line: null, duplicate: false, left: null };
  await update(GIFTS_DOC, (current) => {
    const doc = current ?? emptyGifts();
    // The open orders as they would be with the gifts as stored right now, plus this order
    // even if it is not on the worklist yet (an unpaid one claims nothing until paid).
    const open = applyGifts(openOrders ?? [], doc);
    const stock = input.mode === 'add' && product ? giftStock(warehouse, open) : new Map();
    const available = product && stock.has(product.sku) ? stock.get(product.sku) : null;
    const next = changeGifts(doc, { key, sku: input.sku, qty: input.qty, mode: input.mode, by: input.by, token: input.token, available }, { now });
    out = { line: next.line, duplicate: Boolean(next.duplicate), left: available === null ? null : available - (input.mode === 'add' ? input.qty : 0) };
    return next.doc;
  }, emptyGifts());
  invalidate('gifts');
  invalidate('orders');
  return out;
}
