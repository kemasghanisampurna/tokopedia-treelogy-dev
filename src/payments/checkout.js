import crypto from 'node:crypto';
import { createInvoice, getInvoice, xenditConfig } from './xendit.js';
import { fetchVariants } from './variants.js';
import { readDoc, writeDoc, updateDoc } from '../store/index.js';
import { publicBaseUrl } from '../config.js';
import { VARIANT_MAP } from '../agent/catalog.js';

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
 * The caller's `items` as clean lines: a Shopify gid (a bare number is accepted), a whole
 * quantity between 1 and MAX_QUANTITY, and the same variant listed twice added up.
 */
export function cleanBasket(items) {
  if (!Array.isArray(items) || items.length === 0) throw new BasketError('items wajib berisi minimal 1 variant');
  if (items.length > MAX_LINES) throw new BasketError(`maksimal ${MAX_LINES} baris per pembayaran`);
  const merged = new Map();
  for (const [i, item] of items.entries()) {
    // A product can be named by its catalog key (what the AI agent reads from /api/catalog).
    const named = item?.key == null ? null : VARIANT_MAP.find((row) => row.key === String(item.key).trim());
    if (item?.key != null && !named) throw new BasketError(`items[${i}].key "${String(item.key).slice(0, 40)}" bukan produk di katalog`);
    const raw = named ? String(named.id) : String(item?.variant_id ?? '').trim();
    const match = /^(?:gid:\/\/shopify\/ProductVariant\/)?(\d{1,20})$/.exec(raw);
    if (!match) throw new BasketError(`items[${i}] butuh key produk katalog (mis. kapsul_90) atau variant_id Shopify`);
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
 * What a checkout needs besides the basket to become an order: who, where to, how it travels,
 * and the voucher/discount the buyer was promised. The shipping cost and discount come from the
 * caller (the agent has quoted them to the buyer); they are whole rupiah and the discount can
 * never exceed the goods.
 */
export function cleanCheckout(body) {
  const customer = {
    name: need(body?.customer, 'name', 120),
    phone: cleanPhone(body?.customer?.phone),
    email: clean(body?.customer?.email, 200),
  };
  const a = body?.shipping_address;
  if (!a || typeof a !== 'object') throw new BasketError('shipping_address wajib diisi (address1, city, province, zip)');
  const zip = clean(a.zip, 10);
  if (!/^\d{5}$/.test(zip)) throw new BasketError('zip wajib 5 digit kode pos');
  const shipping_address = {
    name: clean(a.name, 120) || customer.name,
    phone: a.phone ? cleanPhone(a.phone) : customer.phone,
    address1: need(a, 'address1', 200),
    address2: clean(a.address2, 200),
    district: clean(a.district, 100),
    city: need(a, 'city', 100),
    province: need(a, 'province', 100),
    zip,
    country: clean(a.country, 2).toUpperCase() || 'ID',
  };
  const s = body?.shipping;
  if (!s || typeof s !== 'object') throw new BasketError('shipping wajib diisi (method, cost)');
  const method = clean(s.method, 20);
  if (!SHIPPING_METHODS.includes(method)) throw new BasketError(`shipping.method harus salah satu: ${SHIPPING_METHODS.join(', ')}`);
  const shipping = { method, courier: clean(s.courier, 60), cost: rupiah(s.cost, 'shipping.cost', { required: true }) };
  return {
    customer,
    shipping_address,
    shipping,
    voucher_code: clean(body?.voucher_code, 40).toUpperCase(),
    discount: rupiah(body?.discount, 'discount'),
    note: clean(body?.note, 300),
  };
}

const newRef = () => `TLG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

export async function createPaymentLink({ lines, checkout }, { variants = fetchVariants, fetchImpl, now = () => new Date() } = {}) {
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
    const title = v.title && v.title !== 'Default Title' ? `${v.product.title} - ${v.title}` : v.product.title;
    return { name: title, quantity: line.quantity, price: Math.round(Number(v.price)), variant_id: line.variantId };
  });
  const { customer, shipping_address, shipping, voucher_code, discount, note } = checkout;
  const subtotal = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  if (discount > subtotal) throw new BasketError(`discount (${discount}) melebihi total barang (${subtotal})`);
  const total = subtotal + shipping.cost - discount;
  const ref = newRef();

  const invoice = await createInvoice({
    external_id: ref,
    amount: total,
    currency: 'IDR',
    description: `Pesanan Treelogy ${ref}`,
    invoice_duration: INVOICE_SECONDS,
    ...(customer.email ? { payer_email: customer.email } : {}),
    // Xendit lists lines for the buyer; with a discount the lines would not add up to the amount, so omit them then.
    ...(discount ? {} : { items: [...items.map(({ name, quantity, price }) => ({ name, quantity, price })), ...(shipping.cost ? [{ name: `Ongkir ${shipping.courier || shipping.method}`.trim(), quantity: 1, price: shipping.cost }] : [])] }),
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
    shipping,
    voucher_code,
    discount,
    note,
    xendit_id: invoice.id,
    payment_url: invoice.invoice_url,
    expires_at: invoice.expiry_date ?? null,
    created_at: now().toISOString(),
    paid_at: null,
  };
  await writeDoc(docKey(ref), record);
  return record;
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
export async function settleFromXendit(ref, { fetchImpl, hintPaidAt = null } = {}) {
  const record = await getPayment(ref);
  if (!record) return { found: false };
  const invoice = await getInvoice(record.xendit_id, { secretKey: xenditConfig().secretKey, fetchImpl });
  if (invoice.external_id && invoice.external_id !== ref) return { found: true, status: record.status, changed: false };
  const paid = PAID.has(invoice.status) && (invoice.amount == null || Number(invoice.amount) === record.total);
  const next = paid ? 'PAID' : invoice.status === 'EXPIRED' ? 'EXPIRED' : null;
  if (!next) return { found: true, status: record.status, changed: false };
  let changed = false;
  const updated = await updateDoc(docKey(ref), (doc) => {
    changed = false; // fn can run again after a lost race: last run wins
    if (!doc || doc.status === 'PAID' || doc.status === next) return doc;
    changed = true;
    return { ...doc, status: next, paid_at: next === 'PAID' ? (invoice.paid_at ?? hintPaidAt ?? new Date().toISOString()) : doc.paid_at };
  });
  return { found: true, status: (updated ?? record).status, changed };
}
