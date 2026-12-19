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

const newRef = () => `TLG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

export async function createPaymentLink({ lines, customer = {}, note = '' }, { variants = fetchVariants, fetchImpl, now = () => new Date() } = {}) {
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
  const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const ref = newRef();

  const invoice = await createInvoice({
    external_id: ref,
    amount: total,
    currency: 'IDR',
    description: `Pesanan Treelogy ${ref}`,
    invoice_duration: INVOICE_SECONDS,
    ...(customer.email ? { payer_email: customer.email } : {}),
    items: items.map(({ name, quantity, price }) => ({ name, quantity, price })),
    success_redirect_url: 'https://treelogy.com',
  }, { secretKey: xenditConfig().secretKey, fetchImpl });

  const record = {
    ref,
    status: invoice.status,
    total,
    items,
    customer: { name: customer.name ?? '', email: customer.email ?? '', phone: customer.phone ?? '' },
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
