import { buildManualOrder } from '../sales/manual.js';
import { VARIANT_MAP } from '../agent/catalog.js';
import { channelDate } from '../clock.js';
import { readDoc, updateDoc } from '../store/index.js';

/**
 * A paid WhatsApp link becomes an order on the dashboard.
 *
 * Until now a payment marked PAID only changed its own record, so somebody on the team had to be
 * told that goods were owed. Now the moment Xendit confirms the money, the same order a person
 * would have typed in (source DP, "WhatsApp / direct sales") is written: its goods, address,
 * shipping, the gifts the basket earned and the payment reference. It appears under "to ship", the
 * warehouse and the stock follower hear about it, and the buyer can ask for its status by the code.
 *
 * Idempotent: the code is made from the payment reference, so the webhook arriving twice, or a
 * status check retrying a creation that failed, can only ever write the one order.
 */

export const SOURCE = 'DP';
export const orderCodeFor = (ref) => `${SOURCE}-${String(ref).toUpperCase()}`;

const skuOf = (variantId) => VARIANT_MAP.find((row) => `gid://shopify/ProductVariant/${row.id}` === variantId)?.sku ?? null;

/** The discount spread over the lines in whole rupiah per unit; what does not divide evenly stays with the shop. */
function shareDiscount(items, discount) {
  const subtotal = items.reduce((n, i) => n + i.price * i.quantity, 0);
  let left = discount;
  return items.map((item, index) => {
    const lineTotal = item.price * item.quantity;
    const share = index === items.length - 1 ? left : Math.min(left, Math.round((discount * lineTotal) / (subtotal || 1)));
    left -= share;
    return Math.min(item.price, Math.floor(share / item.quantity));
  });
}

const addressText = (a) => [a.address1, a.address2, a.district, a.city, `${a.province} ${a.zip}`].filter(Boolean).join(', ');

/** The dashboard order for a paid payment record. Pure; throws a SaleError for goods we cannot place. */
export function orderFromPayment(record, { now = Date.now() } = {}) {
  const paidMs = Date.parse(record.paid_at ?? '') || now;
  const unmatched = record.items.filter((item) => !skuOf(item.variant_id));
  if (unmatched.length) throw new Error(`variant tanpa SKU di katalog: ${unmatched.map((i) => i.variant_id.split('/').pop()).join(', ')}`);
  const discounts = shareDiscount(record.items, Number(record.discount) || 0);
  const gifts = (record.gifts ?? []).map((g) => g.name);
  const note = [
    `Dibayar lewat link ${record.ref}`,
    record.voucher_code ? `voucher ${record.voucher_code}` : '',
    gifts.length ? `HADIAH: ${gifts.join(', ')}` : '',
    record.note || '',
  ].filter(Boolean).join(' · ');
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.customer?.email ?? '') ? record.customer.email : '';
  return buildManualOrder({
    source: SOURCE,
    code: orderCodeFor(record.ref),
    date: channelDate(Math.floor(paidMs / 1000), 'manual'),
    now: paidMs,
    note,
    addedBy: 'WhatsApp bot',
    shipping: record.shipping?.cost ?? 0,
    buyer: record.shipping_address?.name || record.customer?.name || '',
    buyerPhone: record.customer?.phone ?? '',
    buyerEmail: email,
    shipTo: addressText(record.shipping_address ?? {}),
    carrier: '',
    lines: record.items.map((item, i) => ({ sku: skuOf(item.variant_id), qty: item.quantity, unitPrice: item.price, unitDiscount: discounts[i] })),
  });
}

const defaultHooks = () => ({
  save: async (order) => (await import('../db/orders.js')).saveOrders([order], { source: 'whatsapp-payment' }),
  exists: async (order) => (await (await import('../db/orders.js')).ordersByIds([{ channel: order.channel, id: order.id }]).catch(() => [])).length > 0,
  after: async (order) => {
    (await import('../stock-watch.js')).followAfterOrder(order);
    (await import('../warehouse-run.js')).warehouseAfterOrder(order);
    const { invalidate } = await import('../cache.js');
    invalidate('orders:');
    invalidate('orders');
  },
  alert: async (text, key) => (await import('../notify/telegram.js')).sendTelegram(text, { key }),
});

/**
 * Make sure a paid payment has its order. Safe to call any number of times, from the webhook and
 * from a status check; a failure is recorded on the payment and told to the team, never thrown.
 *
 * @returns {Promise<{order_id: string|null, created: boolean, error?: string}>}
 */
export async function ensureOrder(ref, { read = readDoc, update = updateDoc, hooks = {}, now = Date.now() } = {}) {
  // A test that did not bring its own order list must never write to the real one (deploys run the suite with production settings).
  if (process.env.NODE_TEST_CONTEXT && !hooks.save) return { order_id: null, created: false, skipped: 'test' };
  const h = { ...defaultHooks(), ...hooks };
  const key = `payments/${ref}`;
  const record = await read(key);
  if (!record || record.status !== 'PAID') return { order_id: null, created: false };
  if (record.order_id) return { order_id: record.order_id, created: false };

  try {
    const order = orderFromPayment(record, { now });
    const present = await h.exists(order);
    if (!present) {
      const saved = await h.save(order);
      if (saved.rejected?.length) throw new Error(`daftar pesanan menolak: ${saved.rejected[0].error}`);
      void Promise.resolve(h.after(order)).catch((error) => console.warn(`payment-order: ${order.id} tersimpan, tapi gudang belum terbarui - ${error.message}`));
    }
    await update(key, (doc) => (doc && !doc.order_id ? { ...doc, order_id: order.id, order_created_at: new Date(now).toISOString(), order_error: null } : doc), null);
    console.log(`payment-order: ${ref} -> ${order.id}${present ? ' (sudah ada)' : ''}`);
    return { order_id: order.id, created: !present };
  } catch (error) {
    console.error(`payment-order: ${ref} - pesanan belum terbuat: ${error.message}`);
    await update(key, (doc) => (doc ? { ...doc, order_error: String(error.message).slice(0, 300) } : doc), null).catch(() => {});
    await Promise.resolve(h.alert(`🚨 Pembayaran ${ref} sudah LUNAS (Rp ${Math.round(record.total).toLocaleString('id-ID')}) tapi pesanan di dashboard belum terbuat: ${String(error.message).slice(0, 200).replace(/&/g, '&amp;').replace(/</g, '&lt;')}\nBuat manual dengan kode ${orderCodeFor(ref)}.`, `payment-order-${ref}`)).catch(() => {});
    return { order_id: null, created: false, error: error.message };
  }
}
