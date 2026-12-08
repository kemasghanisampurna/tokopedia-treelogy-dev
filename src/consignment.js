import { phoneForWa } from './phone.js';
import { itemsForOrder, linesOf, shelfMove, trimWarehouse, RECEIPT_LIMITS } from './warehouse.js';

/**
 * Consignment: goods that sit on somebody else's shelf until they sell.
 *
 * A consignment shop is sent goods from the warehouse; from then on those goods are the
 * shop's stock, not ours on the rack. A consignment slip (a CS sale typed in on the
 * Transaksi manual form) names the shop it came from and takes its goods off *that shop's*
 * stock - never off the warehouse, which let them go when they were sent.
 *
 * Kept inside the warehouse document (`doc.consign`) on purpose: sending goods out is one
 * movement with two ends - the rack goes down, the shop goes up - and both ends have to
 * be written in the same transaction or neither.
 *
 *   consign.stores  id -> {id, name, phone, phoneRaw?, address, at}
 *   consign.stock   id -> {code: qty}   the shop's own count, by warehouse item
 *   consign.moves   every change to a shop's stock, newest last
 *   consign.sales   "manual|CS-..." -> {store, lines, items, at} - what a slip took, once
 *
 * The invariant, as on the rack: stock[store][code] === folded[store|code] + Σ moves.
 */

export const CONSIGN_SOURCE = 'CS';

/**
 * The consignment shops as they stood in the team's contact sheet (Dec 2026), name,
 * mobile as it was typed there, and billing address. Seeded once; added, edited or
 * removed on the Consignment tab after that.
 */
export const SEED_STORES = [
  ['Alchemy Canggu', '0821-4690-8910', 'Jl. Tanah Barak No.1a, Canggu, Kec. Kuta Utara, Kabupaten Badung, Bali 80361'],
  ['Alchemy Ubud', '0821-4690-8910', 'Jl. Penestanan No.75, Sayan, Kecamatan Ubud, Kabupaten Gianyar, Bali 80571'],
  ['Alchemy Uluwatu', '0821-4690-8910', 'Jl Pantai Bingin Pecatu Uluwatu'],
  ['Alive Wholefoods', '62 817-0776-374', 'Jl. Pantai Kedungu Kedungu No.1969, Belalang, Kec. Kediri, Kabupaten Tabanan'],
  ['Bali Buda Kerobokan', '62 887-3808-775', 'Jl. Banjar Anyar No.24, Kerobokan, Kuta Utara, Badung Regency'],
  ['Bali Buda Ubud', '62 887-3808-775', 'Jalan Raya Ubud, Next To Ganesha Book Shop, Padang Tegal Kaja, Jl. Jembawan No.2, Ubud'],
  ['Bali Buda Cannggu', '62 887-3808-775', 'Jl. Pantai Batu Mejan No.67A, Canggu, Kec. Kuta Utara, Kabupaten Badung'],
  ['Bali Buda Renon', '62 887-3808-775', 'Jl. Raya Puputan No.108, Sumerta Kelod, Kec. Denpasar'],
  ['Bali Direct Store', '62 857-1630-1476', 'Jl. Kubu Manyar 17R, Canggu, Kec. Kuta Utara, Kabupaten Badung'],
  ['Bali Natural Organic Pererenan', '62 857-3845-9572', 'Jl. Raya Canggu No.90C, Pererenan, Kec. Mengwi'],
  ['Bali Natural Organic Berawa', '62 857-3845-9572', 'Jl. Pantai Berawa No.28, Tibubeneng, Kec. Kuta Utara'],
  ['Blue Karma Umalas', '62 896-1746-6461', 'Jl. Umalas Klecung umalas No.200, Kerobokan Kelod'],
  ['Blue Karma Seminyak', '62 896-1746-6461', 'Gg. Bima No.2, Seminyak, Kec. Kuta, Kabupaten Badung'],
  ['Bodega Store & Restaurant', '62 818-0808-8850', 'Jl. Cempaka Putih No. 18, Sayan (near Penestanan Kaja), Ubud'],
  ['Bokashi Pererenan', '62 819-0966-5999', 'Jl. Pantai Pererenan No.159, Pererenan, Kec. Mengwi'],
  ['Bokashi Berawa', '62 819-0966-5999', 'Jl. Subak Sari No.2, Canggu, Kec. Kuta Utara, Kabupaten Badung'],
  ['Ceremony Ritual Shop', '0877-8568-5851', 'Jl. Kajeng No.1, Ubud, Kecamatan Ubud, Kabupaten Gianyar, Bali 80571'],
  ['Club Sehat Bali', '62899-9996-668', 'Pertokoan Taman Sari, Jl. Bypass Ngurah Rai No.234 Blok E, Sanur Kaja, Denpasar Selatan, Kota Denpasar'],
  ['Common Sense Community Market', '62 877-2345-2465', 'Jl. Sri Wedari No.57A, Ubud, Kecamatan Ubud, Kabupaten Gianyar, Bali 80571'],
  ['Given Health Food (Ubud)', '628821-4446-7283', 'Jl. Raya Singakerta, Singakerta, Kecamatan Ubud, Kabupaten Gianyar'],
  ['Grams Market', '62 813-4749-1652', 'Jl. Pantai Munggu, Munggu, Kec. Mengwi, Kabupaten Badung'],
  ['Green Habit', '877-5064-5400', 'Jl. Raya Semer No.100, Kerobokan, Kec. Kuta Utara, Kabupaten Badung, Bali'],
  ['Guardian Indonesia', '878-7888-7397', 'Jakarta'],
  ['Heenalu Groceries (Uluwatu)', '89529881815', 'Jl. Raya Uluwatu Pecatu No.70X, Pecatu, Kec. Kuta'],
  ['Island Foods (Pecatu)', '878-5454-5403', 'Jl. Labuansait No.54, Pecatu, Kec. Kuta Sel., Kabupaten Badung'],
  ['Kult Cafe & Shop (PT Unbranded Hospitality)', '2 472 26 51 86', 'Jl. Raya Kuta, Kuta, Kec. Pujut, Kabupaten Lombok'],
  ['Naturally Foods Store (Ubud)', '2 896-7321-2905', 'Nyuh Kuning Rd No.4, Mas, Ubud, Gianyar Regency, Bali'],
  ['Satvika Bhoga (Ubud)', '887-2110-888', 'Jl. Raya Sanggingan No.88x'],
  ['Seseh Market', '0821-4554-6581', 'Jl. Pantai Seseh No.02A, Cemagi'],
  ['The Mat Jakarta', '823-1283-9299', 'Graha Bintara, Jl. Wolter Monginsidi No. 43'],
  ['Common Sense Coffee Bar Travel Espresso', '877-2345-2465', 'Jl. Sri Wedari No.57A, Ubud, Kecamatan Ubud'],
];

export const STORE_LIMITS = { name: 120, address: 400, stores: 300 };
const MAX_MOVES = 5000;
const MAX_TOKENS = 500;
/** A slip is remembered this long; one older than this is never read against a shop again. */
export const SALE_DAYS = 400;

/** What each movement kind is called on the page. */
export const CONSIGN_KINDS = {
  send: 'Sent', sale: 'Sold', back: 'Pulled back to warehouse', count: 'Stock count', unsale: 'Sale undone',
};

export const slugOf = (name) => String(name ?? '').toLowerCase()
  .normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'toko';

/**
 * A shop's phone, in the one shape every phone is kept in (src/phone.js). A number that is
 * not one keeps what was typed, so somebody can see it and fix it, and gets no chat link.
 */
function phoneFields(raw) {
  const typed = String(raw ?? '').trim();
  const intl = phoneForWa(typed);
  if (intl === null) return { phone: '', phoneRaw: typed.slice(0, 40) };
  return { phone: intl };
}

export const emptyConsign = () => ({ stores: {}, stock: {}, moves: [], sales: {}, folded: {}, seeded: false });

/** The consignment half of the warehouse document, with the shops seeded on first open. */
export function openConsign(doc, { now = Date.now() } = {}) {
  const c = doc?.consign ?? {};
  const out = {
    ...emptyConsign(), ...c,
    stores: { ...(c.stores ?? {}) }, stock: { ...(c.stock ?? {}) }, moves: [...(c.moves ?? [])],
    sales: { ...(c.sales ?? {}) }, folded: { ...(c.folded ?? {}) },
  };
  if (!out.seeded) {
    const at = Math.floor(now / 1000);
    for (const [name, phone, address] of SEED_STORES) {
      let id = slugOf(name);
      while (out.stores[id] && out.stores[id].name !== name) id = `${id}-2`;
      if (!out.stores[id]) out.stores[id] = { id, name, ...phoneFields(phone), address, at };
    }
    out.seeded = true;
  }
  return out;
}

/** Shops by name, for every list and dropdown. */
export const storeList = (consign) => Object.values(consign?.stores ?? {})
  .sort((a, b) => a.name.localeCompare(b.name, 'id', { sensitivity: 'base' }));

/** A shop's units in total; what is short (below zero) counts as nothing. */
export const unitsAt = (consign, id) => Object.values(consign?.stock?.[id] ?? {}).reduce((n, q) => n + Math.max(0, q), 0);

/** Every shop's stock agrees with its movements. Empty when consistent. */
export function verifyConsign(consign) {
  const sums = { ...(consign?.folded ?? {}) };
  for (const m of consign?.moves ?? []) sums[`${m.store}|${m.code}`] = (sums[`${m.store}|${m.code}`] ?? 0) + m.delta;
  const bad = [];
  for (const [store, items] of Object.entries(consign?.stock ?? {})) {
    for (const [code, qty] of Object.entries(items)) {
      if ((sums[`${store}|${code}`] ?? 0) !== qty) bad.push({ store, code, qty, expected: sums[`${store}|${code}`] ?? 0 });
    }
  }
  return bad;
}

/** Whether an order is a consignment slip that names its shop. */
export const isConsignSale = (order) => order?.channel === 'manual'
  && String(order.source ?? String(order.id ?? '').split('-')[0]).toUpperCase() === CONSIGN_SOURCE
  && Boolean(order.consignee);

function post(consign, entry) {
  const now = consign.stock[entry.store]?.[entry.code] ?? 0;
  const after = now + entry.delta;
  consign.stock[entry.store] = { ...(consign.stock[entry.store] ?? {}), [entry.code]: after };
  const record = { ...entry, after };
  consign.moves.push(record);
  return record;
}

function trim(consign) {
  if (consign.moves.length <= MAX_MOVES) return;
  const cut = consign.moves.length - MAX_MOVES;
  for (const m of consign.moves.slice(0, cut)) consign.folded[`${m.store}|${m.code}`] = (consign.folded[`${m.store}|${m.code}`] ?? 0) + m.delta;
  consign.moves = consign.moves.slice(cut);
}

function useToken(doc, token, at) {
  const tokens = { ...(doc.tokens ?? {}) };
  if (!token) return tokens;
  tokens[token] = at;
  const keys = Object.keys(tokens);
  if (keys.length > MAX_TOKENS) for (const k of keys.sort((x, y) => tokens[x] - tokens[y]).slice(0, keys.length - MAX_TOKENS)) delete tokens[k];
  return tokens;
}

const shopOf = (consign, id) => {
  const store = consign.stores[String(id ?? '')];
  if (!store) throw new Error('select a consignment shop');
  return store;
};

const fresh = (doc) => ({ ...doc, items: { ...doc.items }, moves: [...doc.moves], folded: { ...(doc.folded ?? {}) } });

/**
 * Goods sent from the warehouse to a shop: the rack goes down, the shop goes up, every
 * line in one go. Pure. One token per form, so a double press records it once.
 *
 * @param {{store: string, lines: Array<{code, qty}>, note?: string, by: string, token?: string}} input
 * @returns {{doc, records: Array, duplicate?: boolean}}
 */
export function sendToStore(doc, { store: id, lines, note = '', by = '', token = '' }, { now = Date.now() } = {}) {
  if (token && doc.tokens?.[token]) return { doc, records: [], duplicate: true };
  const consign = openConsign(doc, { now });
  const store = shopOf(consign, id);
  if (!Array.isArray(lines) || !lines.length) throw new Error('select at least one item');
  if (lines.length > RECEIPT_LIMITS.lines) throw new Error(`at most ${RECEIPT_LIMITS.lines} items per shipment`);
  const total = {};
  for (const line of lines) {
    const code = String(line?.code ?? '').trim();
    const qty = Number(line?.qty);
    if (!doc.items?.[code]) throw new Error(`item ${code || '(blank)'} is not in the warehouse`);
    if (!Number.isInteger(qty) || qty < 1 || qty > RECEIPT_LIMITS.qty) throw new Error(`quantity of ${code} must be a whole number from 1 to ${RECEIPT_LIMITS.qty}`);
    total[code] = (total[code] ?? 0) + qty;
  }
  // Goods that are not on the rack cannot be put in a car. A shortfall is said, not recorded.
  for (const [code, qty] of Object.entries(total)) {
    const have = doc.items[code].qty;
    if (have < qty) throw new Error(`${doc.items[code].name}: only ${have} left on the shelf, not enough to send ${qty}`);
  }
  const at = Math.floor(now / 1000);
  const next = { ...fresh(doc), tokens: useToken(doc, token, at), consign };
  const suffix = token || Math.random().toString(36).slice(2, 9);
  const text = String(note).slice(0, 200);
  const records = [];
  for (const [code, qty] of Object.entries(total)) {
    shelfMove(next, { id: `cs-send-${id}-${code}-${at}-${suffix}`, at, code, kind: 'consign', delta: -qty, ref: `consign|${id}`, note: `Sent to consignment ${store.name}${text ? ` - ${text}` : ''}`, by });
    records.push(post(consign, { id: `send-${id}-${code}-${at}-${suffix}`, at, store: id, code, kind: 'send', delta: qty, note: text, by }));
  }
  trim(consign);
  trimWarehouse(next);
  return { doc: next, records };
}

/**
 * A person's movement at one shop: goods pulled back to the warehouse (`back`), or a
 * count of what the shop really holds (`count`, the figure outright). Pure.
 */
export function storeMove(doc, { store: id, code, kind, qty, note = '', by = '', token = '' }, { now = Date.now() } = {}) {
  if (token && doc.tokens?.[token]) return { doc, record: null, duplicate: true };
  const consign = openConsign(doc, { now });
  const store = shopOf(consign, id);
  if (!doc.items?.[code]) throw new Error(`item ${code || '(blank)'} is not in the warehouse`);
  if (!['back', 'count'].includes(kind)) throw new Error('unknown movement type');
  if (!Number.isInteger(qty) || qty < 0 || qty > RECEIPT_LIMITS.qty || (kind === 'back' && qty === 0)) throw new Error('quantity must be a positive whole number');
  const have = consign.stock[id]?.[code] ?? 0;
  if (kind === 'back' && qty > have) throw new Error(`${store.name} only holds ${Math.max(0, have)} ${doc.items[code].name}`);
  const at = Math.floor(now / 1000);
  const tokens = useToken(doc, token, at);
  const delta = kind === 'back' ? -qty : qty - have;
  if (!delta) return { doc: { ...doc, tokens }, record: null };
  const next = { ...fresh(doc), tokens, consign };
  const suffix = token || Math.random().toString(36).slice(2, 9);
  const text = String(note).slice(0, 200);
  if (kind === 'back') {
    shelfMove(next, { id: `cs-back-${id}-${code}-${at}-${suffix}`, at, code, kind: 'consign_back', delta: qty, ref: `consign|${id}`, note: `Pulled back from consignment ${store.name}${text ? ` - ${text}` : ''}`, by });
  }
  const record = post(consign, { id: `${kind}-${id}-${code}-${at}-${suffix}`, at, store: id, code, kind, delta, note: text, by });
  trim(consign);
  trimWarehouse(next);
  return { doc: next, record };
}

const sameItems = (a = {}, b = {}) => {
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if ((a[k] ?? 0) !== (b[k] ?? 0)) return false;
  return true;
};

/**
 * Consignment slips read against their shops. Pure and idempotent: a slip is taken off its
 * shop once; an edited slip moves only what changed (or moves whole, to the other shop,
 * when the shop on it was changed). The rack is never touched.
 *
 * @returns {{doc, moved: Array}}
 */
export function applyConsignSales(doc, orders, { now = Date.now(), by = '' } = {}) {
  const list = (orders ?? []).filter(isConsignSale);
  if (!list.length) return { doc, moved: [] };
  const consign = openConsign(doc, { now });
  const at = Math.floor(now / 1000);
  const moved = [];
  const oldest = at - SALE_DAYS * 86400;
  for (const order of list) {
    const key = `${order.channel}|${order.id}`;
    const store = String(order.consignee);
    if (Number(order.createdAt) < oldest || !consign.stores[store]) continue;
    const lines = linesOf(order);
    const { items } = itemsForOrder(order, doc.recipes ?? {});
    const seen = consign.sales[key];
    if (seen && seen.store === store && sameItems(seen.items, items)) {
      if (!sameItems(seen.lines, lines)) consign.sales[key] = { ...seen, lines };
      continue;
    }
    const rev = (seen?.rev ?? 0) + 1;
    const take = (shop, set, sign, kind, note) => {
      for (const [code, qty] of Object.entries(set)) {
        if (!qty || !doc.items?.[code]) continue;
        moved.push(post(consign, { id: `${key}|${rev}|${shop}|${code}|${kind}`, at, store: shop, code, kind, delta: sign * qty, ref: key, note, ...(by ? { by } : {}) }));
      }
    };
    if (seen) {
      // Whatever the slip said before goes back where it was taken from, and what it says
      // now is taken: the difference, item by item, at the shop the slip names today.
      if (seen.store === store) {
        const diff = {};
        for (const code of new Set([...Object.keys(seen.items ?? {}), ...Object.keys(items)])) {
          const d = (items[code] ?? 0) - (seen.items?.[code] ?? 0);
          if (d) diff[code] = d;
        }
        take(store, diff, -1, 'sale', `${order.id} changed`);
      } else {
        take(seen.store, seen.items ?? {}, 1, 'unsale', `${order.id} moved to ${consign.stores[store].name}`);
        take(store, items, -1, 'sale', order.id);
      }
    } else {
      take(store, items, -1, 'sale', order.id);
    }
    consign.sales[key] = { store, lines, items, at, rev, created: Number(order.createdAt) || at };
  }
  for (const [key, row] of Object.entries(consign.sales)) if ((row.created ?? row.at) < oldest) delete consign.sales[key];
  trim(consign);
  return { doc: { ...doc, consign }, moved };
}

/**
 * What a consignment slip asks of its shop that the shop does not hold: [{code, name, need,
 * have}], one per short item, empty when the slip can be filled. Read against the stock of
 * the shop the slip names and no other. A slip already counted against the same shop (an
 * edit) has its own goods added back first, so changing a 5 to a 6 asks for one more, not six.
 */
export function shortfalls(doc, order) {
  if (!isConsignSale(order)) return [];
  const consign = openConsign(doc);
  const store = String(order.consignee);
  const { items } = itemsForOrder(order, doc.recipes ?? {});
  const seen = consign.sales[`${order.channel}|${order.id}`];
  const back = seen && seen.store === store ? seen.items ?? {} : {};
  const out = [];
  for (const [code, need] of Object.entries(items)) {
    if (!need || !doc.items?.[code]) continue;
    const have = (consign.stock[store]?.[code] ?? 0) + (back[code] ?? 0);
    if (need > have) out.push({ code, name: doc.items[code].name ?? code, need, have: Math.max(0, have) });
  }
  return out;
}

/** The sentence an operator reads for one short item. */
export const shortageLine = (s) => `Stock ${s.name} tidak cukup, hanya tersisa ${s.have}`;

/**
 * A consignment slip deleted: it described nothing, so its goods were never sold and are
 * still at the shop. They go back on the shop's count at once - there is no parcel to wait
 * for, unlike a warehouse refund. Pure; a slip never counted moves nothing.
 */
export function unsell(doc, key, { now = Date.now(), by = '' } = {}) {
  const consign = openConsign(doc, { now });
  const seen = consign.sales[key];
  if (!seen) return { doc, moved: [] };
  const at = Math.floor(now / 1000);
  const moved = [];
  for (const [code, qty] of Object.entries(seen.items ?? {})) {
    if (!qty) continue;
    moved.push(post(consign, { id: `${key}|${(seen.rev ?? 1) + 1}|${seen.store}|${code}|unsale`, at, store: seen.store, code, kind: 'unsale', delta: qty, ref: key, note: `${key.split('|')[1]} deleted`, ...(by ? { by } : {}) }));
  }
  delete consign.sales[key];
  trim(consign);
  return { doc: { ...doc, consign }, moved };
}

/**
 * Add a shop, change one, or remove one that holds nothing. Pure.
 *
 * @param {{id?: string, name: string, phone?: string, address?: string, remove?: boolean}} input
 * @returns {{doc, store: object|null, created: boolean}}
 */
export function saveStore(doc, { id = '', name = '', phone = '', address = '', remove = false }, { now = Date.now() } = {}) {
  const consign = openConsign(doc, { now });
  const at = Math.floor(now / 1000);
  if (remove) {
    const store = shopOf(consign, id);
    const held = Object.values(consign.stock[id] ?? {}).some((q) => q !== 0);
    if (held) throw new Error(`${store.name} still holds goods - pull them back to the warehouse or count down to 0 first`);
    delete consign.stores[id];
    delete consign.stock[id];
    return { doc: { ...doc, consign }, store: null, created: false };
  }
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) throw new Error('shop name is required');
  if (clean.length > STORE_LIMITS.name) throw new Error('shop name is too long');
  const where = String(address ?? '').replace(/\s+/g, ' ').trim();
  if (where.length > STORE_LIMITS.address) throw new Error('address is too long');
  const typed = String(phone ?? '').trim();
  const intl = phoneForWa(typed);
  if (intl === null) throw new Error(`phone number "${typed}" is not valid - example: 0812-3456-7890`);
  const taken = Object.values(consign.stores).find((s) => s.id !== id && s.name.toLowerCase() === clean.toLowerCase());
  if (taken) throw new Error(`shop "${clean}" already exists`);
  let created = false;
  let storeId = id;
  if (storeId) {
    shopOf(consign, storeId);
  } else {
    if (Object.keys(consign.stores).length >= STORE_LIMITS.stores) throw new Error(`at most ${STORE_LIMITS.stores} shops`);
    storeId = slugOf(clean);
    while (consign.stores[storeId]) storeId = `${storeId}-2`;
    created = true;
  }
  const before = consign.stores[storeId] ?? {};
  const { phoneRaw: _drop, ...kept } = before;
  const store = { ...kept, id: storeId, name: clean, phone: intl, address: where, at: before.at ?? at, updated: at };
  consign.stores[storeId] = store;
  return { doc: { ...doc, consign }, store, created };
}
