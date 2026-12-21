import crypto from 'node:crypto';
import { createInvoice, getInvoice, xenditConfig } from './xendit.js';
import { fetchVariants } from './variants.js';
import { displayName } from '../agent/product-names.js';
import { fetchShippingRates, ShippingError } from './shipping.js';
import { readDoc, writeDoc, updateDoc, deleteDoc } from '../store/index.js';
import { AgentFailure } from '../agent-api.js';
import { publicBaseUrl } from '../config.js';
import { VARIANT_MAP, basketGifts, normalizeTitle, witaToday } from '../agent/catalog.js';
import { loadAgentConfig } from '../agent/config-store.js';
import { ensureShopifyOrder, ensureDraft, dropDraft } from './shopify-order.js';
import { notifyPaid } from './paid-notify.js';
import { pickTemplate } from './paid-notify-core.js';

/**
 * Turning a basket of variants into a Xendit payment link, and remembering it.
 *
 * Each payment is one small document, keyed by its reference (also Xendit's external_id).
 * The document is what the status endpoint reads and what the webhook updates.
 */

export const INVOICE_SECONDS = 24 * 3600;
export const docKey = (ref) => `payments/${ref}`;

export const MAX_LINES = 50;
export const MAX_QUANTITY = 9999;

/** A problem with what the caller sent: it carries the HTTP status it deserves. */
export class BasketError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'BasketError';
    this.status = status;
  }
}

/**
 * A product named in the buyer's own words ("kapsul 90", "moringa oil 30 ml") as a catalog row.
 * One clear match or nothing: two products that both fit is a question for the buyer, not a guess.
 */
export function findByName(text) {
  const wanted = normalizeTitle(text).replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!wanted) return { row: null, near: [] };
  const hay = (row) => normalizeTitle(`${row.key} ${row.name}`).replace(/[^a-z0-9 ]+/g, ' ').replace(/_/g, ' ');
  const exact = VARIANT_MAP.filter((row) => normalizeTitle(row.name) === wanted || row.key === wanted.replace(/ /g, '_'));
  if (exact.length === 1) return { row: exact[0], near: [] };
  const words = wanted.split(' ');
  const near = VARIANT_MAP.filter((row) => words.every((w) => hay(row).includes(w)));
  return { row: near.length === 1 ? near[0] : null, near };
}

/**
 * The caller's `items` as clean lines: a Shopify gid (a bare number is accepted), a whole
 * quantity between 1 and MAX_QUANTITY, and the same variant listed twice added up.
 */
export function cleanBasket(items) {
  if (!Array.isArray(items) || items.length === 0) throw new BasketError('items wajib berisi minimal 1 variant');
  if (items.length > MAX_LINES) throw new BasketError(`maksimal ${MAX_LINES} baris per pembayaran`);
  const merged = new Map();
  for (const [i, item] of items.entries()) {
    // A product can be named by its catalog key (what the AI agent reads from /api/catalog), or in plain words.
    let named = item?.key == null ? null : VARIANT_MAP.find((row) => row.key === String(item.key).trim());
    if (item?.key != null && !named) throw new BasketError(`items[${i}].key "${String(item.key).slice(0, 40)}" bukan produk di katalog`);
    if (!named && item?.name != null && String(item.name).trim() && item?.variant_id == null) {
      const { row, near } = findByName(item.name);
      if (!row) throw new BasketError(near.length > 1
        ? `items[${i}].name "${String(item.name).slice(0, 40)}" cocok dengan beberapa produk: ${near.slice(0, 5).map((r) => r.key).join(', ')}; pakai key salah satunya`
        : `items[${i}].name "${String(item.name).slice(0, 40)}" tidak cocok dengan produk di katalog`);
      named = row;
    }
    const raw = named ? String(named.id) : String(item?.variant_id ?? '').trim();
    const match = /^(?:gid:\/\/shopify\/ProductVariant\/)?(\d{1,20})$/.exec(raw);
    if (!match) throw new BasketError(`items[${i}] butuh key produk katalog (mis. kapsul_90), nama produk, atau variant_id Shopify`);
    const quantity = item.quantity;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) {
      throw new BasketError(`items[${i}].quantity harus bilangan bulat 1-${MAX_QUANTITY}`);
    }
    const variantId = `gid://shopify/ProductVariant/${match[1]}`;
    merged.set(variantId, (merged.get(variantId) ?? 0) + quantity);
  }
  return [...merged].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export const SHIPPING_METHODS = ['regular', 'instant', 'same_day'];
const MAX_AMOUNT = 100_000_000;

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const need = (obj, field, max, label = field) => {
  const v = clean(obj?.[field], max);
  if (!v) throw new BasketError(`${label} wajib diisi`);
  return v;
};
const rupiah = (v, label, { required = false } = {}) => {
  if (v === undefined || v === null || v === '') {
    if (required) throw new BasketError(`${label} wajib diisi (rupiah, bilangan bulat)`);
    return 0;
  }
  if (!Number.isInteger(v) || v < 0 || v > MAX_AMOUNT) throw new BasketError(`${label} harus bilangan bulat rupiah 0-${MAX_AMOUNT}`);
  return v;
};

/** 0812-345..., +62 812..., 62812... all become 62812...; anything that is not a phone number is refused. */
export function cleanPhone(raw) {
  const digits = String(raw ?? '').replace(/[^\d+]/g, '').replace(/^\+/, '');
  const intl = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  if (!/^\d{9,15}$/.test(intl)) throw new BasketError('phone wajib diisi dengan nomor HP yang valid (mis. 08123456789)');
  return intl;
}

/**
 * A shipping address. For a quote only where it goes matters (city, province, zip); an order
 * also needs the street.
 */
export function cleanAddress(a, fallback = {}, { street = true } = {}) {
  if (!a || typeof a !== 'object') throw new BasketError('shipping_address wajib diisi (address1, city, province, zip)');
  const zip = clean(a.zip, 10);
  const city = need(a, 'city', 100);
  const province = need(a, 'province', 100);
  if (!/^\d{5}$/.test(zip)) throw new BasketError('zip wajib 5 digit kode pos');
  return {
    name: clean(a.name, 120) || fallback.name || '',
    phone: a.phone ? cleanPhone(a.phone) : fallback.phone || '',
    address1: street ? need(a, 'address1', 200) : clean(a.address1, 200),
    address2: clean(a.address2, 200),
    district: clean(a.district, 100),
    city,
    province,
    zip,
    country: clean(a.country, 2).toUpperCase() || 'ID',
  };
}

/** What the caller may say about shipping: how the buyer wants it, and which Shopify rate. The price is never theirs. */
function cleanShippingChoice(s) {
  const method = clean(s?.method, 20) || 'regular';
  if (!SHIPPING_METHODS.includes(method)) throw new BasketError(`shipping.method harus salah satu: ${SHIPPING_METHODS.join(', ')}`);
  return { method, rate_handle: clean(s?.rate_handle, 200) };
}

/**
 * What a checkout needs besides the basket to become an order: who, where to, how it should
 * travel, and the voucher/discount the buyer was promised. The shipping cost is not in here:
 * Shopify quotes it from the address. The discount is the agent's, in whole rupiah, and can
 * never exceed the goods.
 */
export function cleanCheckout(body) {
  const customer = {
    name: need(body?.customer, 'name', 120),
    phone: cleanPhone(body?.customer?.phone),
    email: clean(body?.customer?.email, 200),
  };
  return {
    customer,
    shipping_address: cleanAddress(body?.shipping_address, customer),
    shipping: cleanShippingChoice(body?.shipping),
    voucher_code: clean(body?.voucher_code, 40).toUpperCase(),
    discount: rupiah(body?.discount, 'discount'),
    note: clean(body?.note, 300),
  };
}

/** What a quote needs: the destination (street optional), a rate if the buyer picked one, a discount if promised. */
export function cleanQuoteRequest(body) {
  return {
    shipping_address: cleanAddress(body?.shipping_address, {}, { street: false }),
    shipping: cleanShippingChoice(body?.shipping),
    discount: rupiah(body?.discount, 'discount'),
  };
}

const newRef = () => `TLG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

/** The basket's lines priced from Shopify, with the stock rule applied. */
export async function priceBasket(lines, { variants = fetchVariants } = {}) {
  const found = await variants(lines.map((l) => l.variantId));
  const items = lines.map((line, i) => {
    const v = found[i];
    const number = line.variantId.split('/').pop();
    if (!v) throw new BasketError(`variant ${number} tidak ditemukan di Shopify`, 422);
    if (v.product?.status !== 'ACTIVE') throw new BasketError(`variant ${number} (${v.product?.title ?? '?'}) tidak dijual`, 422);
    if (v.inventoryPolicy === 'DENY' && Number.isFinite(v.inventoryQuantity) && v.inventoryQuantity < line.quantity) {
      throw new BasketError(`stok variant ${number} (${v.product.title}) tinggal ${Math.max(0, v.inventoryQuantity)}, diminta ${line.quantity}`, 422);
    }
    if (!(Number(v.price) > 0)) throw new BasketError(`variant ${number} tidak punya harga`, 422);
    // The catalog's name for it (src/agent/product-names.js), so a quote, a payment link, the
    // catalog and an order's status all say the same thing.
    const { name: title } = displayName({ variantId: line.variantId, name: v.product.title, variant: v.title });
    return { name: title, quantity: line.quantity, price: Math.round(Number(v.price)), variant_id: line.variantId };
  });
  return { items, subtotal: items.reduce((sum, i) => sum + i.price * i.quantity, 0) };
}

/**
 * Everything the customer has to pay for a basket sent to an address: goods from Shopify,
 * shipping as Shopify quotes it for that address (the cheapest rate unless one is named),
 * less the discount. Nothing here is created anywhere.
 */
export async function quoteBasket({ lines, address, choice = {}, discount = 0 }, { variants = fetchVariants, shipping = fetchShippingRates } = {}) {
  const { items, subtotal } = await priceBasket(lines, { variants });
  if (discount > subtotal) throw new BasketError(`discount (${discount}) melebihi total barang (${subtotal})`);
  let rates;
  try {
    rates = await shipping({ lines, address });
  } catch (error) {
    if (error instanceof ShippingError) throw new BasketError(`alamat tidak bisa dihitung ongkirnya: ${error.message}`, 422);
    throw error;
  }
  if (!rates.length) throw new BasketError('tidak ada layanan pengiriman ke alamat ini; cek provinsi dan kode pos', 422);
  const options = [...rates].sort((x, y) => x.amount - y.amount);
  const picked = choice.rate_handle ? options.find((r) => r.handle === choice.rate_handle) : options[0];
  if (!picked) throw new BasketError(`shipping.rate_handle tidak ada untuk alamat ini; pilihan: ${options.map((r) => r.handle).join(', ')}`, 422);
  return {
    items,
    subtotal,
    rates: options,
    shipping: { method: choice.method || 'regular', rate_handle: picked.handle, title: picked.title, cost: picked.amount },
    discount,
    total: subtotal + picked.amount - discount,
  };
}

/** The gifts a basket earns today under the dashboard's current offers; never throws, because a gift is not worth failing an order for. */
export async function giftsOf(items, { config = loadAgentConfig, today = witaToday() } = {}) {
  try {
    const { config: cfg } = await config();
    return basketGifts(items, cfg.gifts, today);
  } catch (error) {
    console.warn(`checkout: hadiah tidak terbaca - ${error.message}`);
    return [];
  }
}

const IDEM_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;
const CLAIM_STALE_MS = 90_000;
const idemDoc = (key) => `payments-idem/${crypto.createHash('sha256').update(key).digest('hex').slice(0, 40)}`;

/** The caller's `idempotency_key`, or '' - refused when it is not a sensible key. */
export function cleanIdempotencyKey(value) {
  const key = String(value ?? '').trim();
  if (!key) return '';
  if (!IDEM_PATTERN.test(key)) throw new BasketError('idempotency_key harus 8-128 karakter huruf, angka, atau _ . : -');
  return key;
}

/** What makes two requests "the same order": the basket, where it goes, who it is for, what is applied. */
const fingerprint = ({ lines, checkout }) => crypto.createHash('sha256').update(JSON.stringify([
  lines.map((l) => [l.variantId, l.quantity]), checkout.shipping_address, checkout.customer?.phone, checkout.shipping, checkout.discount, checkout.voucher_code,
])).digest('hex');

/**
 * Create a payment link, once per `idempotency_key`.
 *
 * The bot retries when an action seems to fail, and a timeout does not tell it whether the first
 * attempt got through - so a retry could mint a second invoice for the same chat. With a key, the
 * first call claims it, and any later call with the same key and the same order gets that same
 * link back (`replayed: true`) instead of a new one; the same key for a different order is refused,
 * and a call that arrives while the first is still working is told to wait. A claim whose creator
 * died is released after a minute and a half.
 */
export async function createPaymentLink({ lines, checkout, idempotencyKey = '' }, options = {}) {
  if (!idempotencyKey) return createLink({ lines, checkout }, options);
  const doc = idemDoc(idempotencyKey);
  const fp = fingerprint({ lines, checkout });
  let claimed = false;
  let seen = null;
  await updateDoc(doc, (current) => {
    if (current && !(current.state === 'creating' && Date.now() - current.at > CLAIM_STALE_MS)) { seen = current; claimed = false; return current; }
    claimed = true;
    return { state: 'creating', fp, at: Date.now() };
  }, null);
  if (!claimed) {
    if (seen.fp !== fp) throw new AgentFailure('idempotency_conflict', 'idempotency_key itu sudah dipakai untuk pesanan yang berbeda');
    const done = seen.state === 'done' ? await getPayment(seen.ref) : null;
    if (done) return { ...done, replayed: true };
    throw new AgentFailure('in_progress', 'permintaan yang sama masih diproses');
  }
  try {
    const record = await createLink({ lines, checkout }, options);
    await updateDoc(doc, () => ({ state: 'done', fp, ref: record.ref, at: Date.now() }), null);
    return record;
  } catch (error) {
    // Nothing was created, so the key is free for the retry.
    await deleteDoc(doc).catch(() => {});
    throw error;
  }
}

async function createLink({ lines, checkout }, { variants = fetchVariants, shipping, fetchImpl, now = () => new Date(), config, draft } = {}) {
  const { customer, shipping_address, voucher_code, discount, note } = checkout;
  const quote = await quoteBasket({ lines, address: shipping_address, choice: checkout.shipping, discount }, { variants, ...(shipping ? { shipping } : {}) });
  const { items, subtotal, total } = quote;
  const shippingLine = quote.shipping;
  const gifts = await giftsOf(items, config ? { config } : {});
  const ref = newRef();

  const invoice = await createInvoice({
    external_id: ref,
    amount: total,
    currency: 'IDR',
    description: `Pesanan Treelogy ${ref}`,
    invoice_duration: INVOICE_SECONDS,
    ...(customer.email ? { payer_email: customer.email } : {}),
    // Xendit lists lines for the buyer; with a discount the lines would not add up to the amount, so omit them then.
    ...(discount ? {} : { items: [...items.map(({ name, quantity, price }) => ({ name, quantity, price })), ...(shippingLine.cost ? [{ name: shippingLine.title, quantity: 1, price: shippingLine.cost }] : [])] }),
    success_redirect_url: 'https://treelogy.com',
  }, { secretKey: xenditConfig().secretKey, fetchImpl });

  const record = {
    ref,
    status: invoice.status,
    total,
    subtotal,
    items,
    customer,
    shipping_address,
    shipping: shippingLine,
    voucher_code,
    discount,
    gifts,
    note,
    xendit_id: invoice.id,
    payment_url: invoice.invoice_url,
    expires_at: invoice.expiry_date ?? null,
    created_at: now().toISOString(),
    paid_at: null,
  };
  await writeDoc(docKey(ref), record);
  // The same basket as a Shopify draft order, tagged "AI agent", in the background: the buyer does not wait for it, and if it cannot be made now it is made when the money lands.
  void Promise.resolve((draft ?? ensureDraft)(ref)).catch(() => {});
  await indexByPhone(customer.phone, ref).catch((error) => console.warn(`checkout: indeks nomor HP gagal - ${error.message}`));
  return record;
}

// --- finding a payment from a phone number ------------------------------------------------------

const phoneDoc = (phone) => `payments-phone/${phone}`;
const PHONE_KEEP = 10;

/** The refs a number has made, newest first, so "saya sudah transfer" in a new chat can be answered without a code. */
async function indexByPhone(phone, ref) {
  if (!phone) return;
  await updateDoc(phoneDoc(phone), (doc) => ({ refs: [ref, ...(doc?.refs ?? []).filter((r) => r !== ref)].slice(0, PHONE_KEEP) }), { refs: [] });
}

/** The newest payment made with this phone number (any spelling of it), or null. */
export async function findPaymentByPhone(raw) {
  let phone;
  try { phone = cleanPhone(raw); } catch { return null; }
  const doc = await readDoc(phoneDoc(phone));
  for (const ref of doc?.refs ?? []) {
    const record = await getPayment(ref);
    if (record) return record;
  }
  return null;
}

export async function getPayment(ref) {
  return readDoc(docKey(ref));
}

const PAID = new Set(['PAID', 'SETTLED']);

/**
 * Bring a payment in line with what Xendit says about its invoice, asking Xendit rather
 * than believing the callback body. Paid is final: a late EXPIRED never undoes it, and a
 * second PAID changes nothing. An amount that is not the one we asked for is not booked.
 *
 * @returns {Promise<{found: boolean, status?: string, changed?: boolean}>}
 */
export async function settleFromXendit(ref, { fetchImpl, hintPaidAt = null, ensure = null, orderHooks = {}, notify = null } = {}) {
  const record = await getPayment(ref);
  if (!record) return { found: false };
  const invoice = await getInvoice(record.xendit_id, { secretKey: xenditConfig().secretKey, fetchImpl });
  if (invoice.external_id && invoice.external_id !== ref) return { found: true, status: record.status, changed: false, order_id: record.order_id ?? null };
  const paid = PAID.has(invoice.status) && (invoice.amount == null || Number(invoice.amount) === record.total);
  const next = paid ? 'PAID' : invoice.status === 'EXPIRED' ? 'EXPIRED' : null;
  if (!next) return { found: true, status: record.status, changed: false, order_id: record.order_id ?? null };
  let changed = false;
  const updated = await updateDoc(docKey(ref), (doc) => {
    changed = false; // fn can run again after a lost race: last run wins
    if (!doc || doc.status === 'PAID' || doc.status === next) return doc;
    changed = true;
    const paidAt = next === 'PAID' ? (invoice.paid_at ?? hintPaidAt ?? new Date().toISOString()) : doc.paid_at;
    // The promise made to the buyer (shipped today or the next business day) is fixed the moment the money lands, and not worked out again later.
    let shipPromise = doc.ship_promise;
    if (next === 'PAID' && !shipPromise) { try { shipPromise = pickTemplate(paidAt).ship_promise; } catch { /* unreadable time: left for the notifier */ } }
    return { ...doc, status: next, paid_at: paidAt, ...(shipPromise ? { ship_promise: shipPromise } : {}) };
  });
  if (changed && next === 'EXPIRED') void dropDraft(ref, orderHooks).catch(() => {}); // nobody will pay: the draft is cleared away
  // The money is in: the goods are owed, so the order is written now (and again on a later check if it could not be).
  const orderId = (updated ?? record).status === 'PAID' ? (await (ensure ?? ((r) => ensureShopifyOrder(r, orderHooks)))(ref)).order_id : null;
  // Then the WhatsApp "payment received" template, in the background: the callback is answered without waiting for it,
  // and it can never undo the order. It sends at most once per payment however often this runs (src/payments/paid-notify.js).
  if ((updated ?? record).status === 'PAID' && (notify || !process.env.NODE_TEST_CONTEXT)) {
    void Promise.resolve((notify ?? notifyPaid)(ref)).catch((error) => console.warn(`paid-notify: ${ref} - ${error.message}`));
  }
  return { found: true, status: (updated ?? record).status, changed, order_id: orderId };
}
