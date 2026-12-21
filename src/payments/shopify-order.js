import { shopifyGraphql } from '../shopify/client.js';
import { readDoc, updateDoc } from '../store/index.js';

/**
 * A WhatsApp payment link is a Shopify draft order; a paid link is a Shopify order.
 *
 *   link made   -> draftOrderCreate   a draft (#D9) with the goods, address, shipping and discount that were quoted
 *   Xendit PAID -> draftOrderComplete the draft becomes an order marked as paid (the argument-less default)
 *   link EXPIRED-> draftOrderDelete   the unpaid draft is cleared away
 *
 * Shopify then does what it always does with an order: it posts orders/paid, the existing webhook
 * (api/webhook/shopify.js) reads it back and it appears on the dashboard like any other Shopify order, with
 * its Shopify number (#17271). Nothing is written to the dashboard's own order list from here.
 *
 * The draft is made after the link, in the background, and is never what the buyer waits for. Whatever happens
 * to it, the payment path makes sure there is one: `ensureShopifyOrder` creates the draft if the earlier attempt
 * did not (or it was deleted), then completes it, and is safe to call any number of times.
 *
 * Validated against the Admin GraphQL schema (2026-07); needs write_draft_orders (already held for the shipping quote).
 */

export const DRAFT_CREATE = `
mutation TreelogyDraftCreate($input: DraftOrderInput!) {
  draftOrderCreate(input: $input) {
    draftOrder { id name totalPriceSet { shopMoney { amount currencyCode } } }
    userErrors { field message }
  }
}`;

export const DRAFT_COMPLETE = `
mutation TreelogyDraftComplete($id: ID!) {
  draftOrderComplete(id: $id) {
    draftOrder { id name status order { id name } }
    userErrors { field message }
  }
}`;

export const DRAFT_DELETE = `
mutation TreelogyDraftDelete($input: DraftOrderDeleteInput!) {
  draftOrderDelete(input: $input) {
    deletedId
    userErrors { field message }
  }
}`;

export const DRAFT_READ = `
query TreelogyDraft($id: ID!) {
  draftOrder(id: $id) {
    id name status
    totalPriceSet { shopMoney { amount currencyCode } }
    order { id name }
  }
}`;

export const DRAFT_FIND = `
query TreelogyDraftByRef($query: String!) {
  draftOrders(first: 1, query: $query) {
    nodes { id name status order { id name } }
  }
}`;

export const AI_AGENT_TAG = 'AI agent';
const key = (ref) => `payments/${ref}`;
/** order name ("#17271") -> payment ref, so a later change request can find the address and shipping the order was paid with. */
const orderIndex = (name) => `payments-order/${String(name).replace(/[^A-Za-z0-9_-]/g, '_')}`;
export async function paymentRefForOrder(name, read = readDoc) {
  return (await read(orderIndex(name)).catch(() => null))?.ref ?? null;
}

const testing = () => Boolean(process.env.NODE_TEST_CONTEXT);

/** Money as Shopify wants it: a decimal string. */
const money = (rupiah) => `${Math.round(Number(rupiah) || 0)}.00`;

export class DraftError extends Error {
  constructor(message) {
    super(message);
    this.name = 'DraftError';
  }
}

function check(payload, what) {
  const errors = payload?.userErrors ?? [];
  if (errors.length) throw new DraftError(`${what}: ${errors.map((e) => e.message).join('; ')}`);
}

/** The DraftOrderInput for a payment record: what was quoted and paid for, as Shopify would have it typed in. */
export function draftInput(record) {
  const a = record.shipping_address ?? {};
  const [firstName, ...rest] = String(a.name || record.customer?.name || '').split(' ').filter(Boolean);
  const phone = a.phone || record.customer?.phone;
  const address = {
    address1: a.address1 || undefined,
    address2: [a.address2, a.district].filter(Boolean).join(', ') || undefined,
    city: a.city,
    province: a.province,
    zip: a.zip,
    countryCode: a.country || 'ID',
    firstName: firstName || undefined,
    lastName: rest.join(' ') || undefined,
    phone: phone ? `+${phone}` : undefined,
  };
  const gifts = (record.gifts ?? []).map((g) => g.name).filter(Boolean);
  const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.customer?.email ?? '') ? record.customer.email : undefined;
  const discount = Math.round(Number(record.discount) || 0);
  const note = [
    `Dibayar lewat link ${record.ref}`,
    record.voucher_code ? `voucher ${record.voucher_code}` : '',
    gifts.length ? `HADIAH: ${gifts.join(', ')}` : '',
    record.note || '',
  ].filter(Boolean).join(' · ');
  return {
    lineItems: record.items.map((item) => ({ variantId: item.variant_id, quantity: item.quantity })),
    shippingAddress: address,
    billingAddress: address,
    ...(record.shipping?.cost != null ? { shippingLine: { title: record.shipping.title || 'Pengiriman', price: money(record.shipping.cost) } } : {}),
    ...(discount > 0 ? { appliedDiscount: { title: record.voucher_code || 'Diskon', description: record.voucher_code ? `Voucher ${record.voucher_code}` : 'Diskon dari chat', value: discount, valueType: 'FIXED_AMOUNT' } } : {}),
    ...(email ? { email } : {}),
    ...(phone ? { phone: `+${phone}` } : {}),
    note,
    // "AI agent" marks every order the bot made; the payment reference lets the draft be found again. Tags carry over to the order.
    tags: [AI_AGENT_TAG, 'xendit', record.ref],
    customAttributes: [{ key: 'Xendit ref', value: record.ref }, ...(gifts.length ? [{ key: 'Hadiah', value: gifts.join(', ') }] : [])],
  };
}

// One thing at a time per payment: the link-time draft and the paid-time completion must not both make a draft.
const tails = new Map();
function exclusive(ref, fn) {
  const run = (tails.get(ref) ?? Promise.resolve()).catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  tails.set(ref, tail);
  tail.then(() => { if (tails.get(ref) === tail) tails.delete(ref); });
  return run;
}

const defaults = () => ({
  graphql: shopifyGraphql,
  read: readDoc,
  update: updateDoc,
  alert: async (text, alertKey) => (await import('../notify/telegram.js')).sendTelegram(text, { key: alertKey }),
});

const escapeHtml = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Make (or find) the draft for a payment and remember its id. Always under the payment's lock. */
async function draftFor(record, d) {
  if (record.shopify_draft_id) {
    const seen = (await d.graphql(DRAFT_READ, { id: record.shopify_draft_id }))?.draftOrder;
    if (seen) return { id: seen.id, name: seen.name, status: seen.status, order: seen.order, created: false };
    // The draft was deleted in the admin: a new one is made below.
  }
  // A draft that was made but whose id never reached the record (a restart in between) is found by its tag, not made twice.
  const found = (await d.graphql(DRAFT_FIND, { query: `tag:${record.ref}` }))?.draftOrders?.nodes?.[0];
  if (found) {
    await d.update(key(record.ref), (doc) => (doc ? { ...doc, shopify_draft_id: found.id, shopify_draft_name: found.name } : doc), null);
    return { id: found.id, name: found.name, status: found.status, order: found.order, created: false };
  }
  const result = (await d.graphql(DRAFT_CREATE, { input: draftInput(record) }))?.draftOrderCreate;
  check(result, 'draft order ditolak Shopify');
  const draft = result.draftOrder;
  await d.update(key(record.ref), (doc) => (doc ? { ...doc, shopify_draft_id: draft.id, shopify_draft_name: draft.name } : doc), null);
  console.log(`shopify-order: ${record.ref} -> draft ${draft.name}`);
  return { id: draft.id, name: draft.name, status: 'OPEN', order: null, created: true, total: Number(draft.totalPriceSet?.shopMoney?.amount) };
}

/**
 * A draft for a payment link, made in the background right after the link. Never throws: a draft that could
 * not be made now is made when the payment is confirmed.
 */
export async function ensureDraft(ref, deps = {}) {
  if (testing() && !deps.graphql) return { skipped: 'test' };
  const d = { ...defaults(), ...deps };
  return exclusive(ref, async () => {
    try {
      const record = await d.read(key(ref));
      if (!record || record.status !== 'PENDING' || record.order_id) return { skipped: 'not_pending' };
      const draft = await draftFor(record, d);
      return { draft_id: draft.id, draft_name: draft.name, created: draft.created };
    } catch (error) {
      console.warn(`shopify-order: ${ref} - draft belum terbuat (${error.message}); dibuat saat pembayaran dikonfirmasi`);
      return { error: error.message };
    }
  });
}

/**
 * Make sure a paid payment is a paid Shopify order. Safe to call any number of times, from the webhook and from
 * a status check; a failure is recorded on the payment and told to the team, never thrown.
 * `order_id` on the payment becomes the Shopify order name ("#17271"), which is what the buyer is told and what
 * get_order_status takes.
 *
 * @returns {Promise<{order_id: string|null, created: boolean, error?: string}>}
 */
export async function ensureShopifyOrder(ref, deps = {}) {
  // A test that did not bring its own Shopify must never reach the real one.
  if (testing() && !deps.graphql) return { order_id: null, created: false, skipped: 'test' };
  const d = { ...defaults(), ...deps };
  return exclusive(ref, async () => {
    const record = await d.read(key(ref));
    if (!record || record.status !== 'PAID') return { order_id: null, created: false };
    if (record.order_id) return { order_id: record.order_id, created: false };
    try {
      const draft = await draftFor(record, d);
      let order = draft.order;
      let created = false;
      if (!order) {
        const done = (await d.graphql(DRAFT_COMPLETE, { id: draft.id }))?.draftOrderComplete;
        check(done, 'draft order tidak bisa diselesaikan');
        order = done.draftOrder?.order;
        if (!order) throw new DraftError('Shopify tidak mengembalikan pesanan setelah draft diselesaikan');
        created = true;
      }
      await d.update(key(ref), (doc) => (doc && !doc.order_id ? {
        ...doc, order_id: order.name, shopify_order_id: order.id, order_created_at: new Date().toISOString(), order_error: null,
      } : doc), null);
      await d.update(orderIndex(order.name), () => ({ ref }), null).catch(() => {});
      console.log(`shopify-order: ${ref} -> ${order.name}${created ? '' : ' (sudah ada)'}`);
      // The draft was priced by Shopify from today's prices; the buyer paid what was quoted. A difference is for a person to look at.
      if (created && Number.isFinite(draft.total) && Math.abs(draft.total - Number(record.total)) >= 1) {
        await Promise.resolve(d.alert(`⚠️ Pesanan ${order.name} (${ref}): total di Shopify Rp ${Math.round(draft.total).toLocaleString('id-ID')} berbeda dari yang dibayar Rp ${Math.round(record.total).toLocaleString('id-ID')}. Cek harga atau diskonnya.`, `shopify-order-total-${ref}`)).catch(() => {});
      }
      return { order_id: order.name, created };
    } catch (error) {
      console.error(`shopify-order: ${ref} - pesanan belum terbuat: ${error.message}`);
      await d.update(key(ref), (doc) => (doc ? { ...doc, order_error: String(error.message).slice(0, 300) } : doc), null).catch(() => {});
      const latest = (await d.read(key(ref)).catch(() => null)) ?? record; // the draft may have been made during this very attempt
      await Promise.resolve(d.alert(`🚨 Pembayaran ${ref} sudah LUNAS (Rp ${Math.round(record.total).toLocaleString('id-ID')}) tapi pesanan di Shopify belum terbuat: ${escapeHtml(String(error.message).slice(0, 200))}\nSelesaikan manual dari draft order ${escapeHtml(latest.shopify_draft_name || `(cari tag ${ref})`)}.`, `payment-order-${ref}`)).catch(() => {});
      return { order_id: null, created: false, error: error.message };
    }
  });
}

/** The link expired unpaid: the draft is not needed. Best effort, never throws; a paid payment's draft is never touched. */
export async function dropDraft(ref, deps = {}) {
  if (testing() && !deps.graphql) return { skipped: 'test' };
  const d = { ...defaults(), ...deps };
  return exclusive(ref, async () => {
    try {
      const record = await d.read(key(ref));
      if (!record || record.status !== 'EXPIRED' || !record.shopify_draft_id) return { skipped: 'nothing_to_drop' };
      const seen = (await d.graphql(DRAFT_READ, { id: record.shopify_draft_id }))?.draftOrder;
      if (seen && seen.status !== 'COMPLETED') check((await d.graphql(DRAFT_DELETE, { input: { id: record.shopify_draft_id } }))?.draftOrderDelete, 'draft order tidak bisa dihapus');
      await d.update(key(ref), (doc) => (doc ? { ...doc, shopify_draft_id: null, shopify_draft_name: null } : doc), null);
      return { dropped: true };
    } catch (error) {
      console.warn(`shopify-order: ${ref} - draft kedaluwarsa belum terhapus: ${error.message}`);
      return { error: error.message };
    }
  });
}
