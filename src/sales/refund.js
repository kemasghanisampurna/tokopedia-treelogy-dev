import { orderById } from '../db/orders.js';
import { recordRefund, listRefunds } from '../db/refunds.js';
import { readDoc, updateDoc } from '../store/index.js';
import { isReadOnly, ReadOnlyError } from '../stock-sync.js';
import { invalidate } from '../cache.js';

/**
 * An order the team refunded: it stays in the orders list with the status Refunded, and
 * Finance books its sales return (order_refunds, see src/db/refunds.js). Paying the buyer
 * back is done by hand - nothing here touches a platform or a payment.
 *
 * The platform still reports the order as it was (Completed, Shipping...), and the next
 * read would bring that back. So the stored order is left as it is - Finance's posting reads
 * its stage - and the refund, kept in order_refunds, is laid over the order wherever the
 * orders are listed; the worklists (process, labels) leave it out. REFUNDS_DOC is the copy
 * kept on this server, read as a fallback when the database does not answer.
 */

export const REFUNDS_DOC = 'orders/refunded.json';

export const refundKey = (order) => `${order.channel}:${order.id}`;

export async function loadRefunds({ fromDb = listRefunds } = {}) {
  const local = (await readDoc(REFUNDS_DOC).catch(() => null))?.orders ?? {};
  // The database wins: it is what Finance booked from.
  return { ...local, ...(await fromDb().catch(() => ({}))) };
}

/** The orders with the refunded ones showing their status: Refunded, whatever the platform says. */
export function markRefunded(data, refunds) {
  if (!data?.orders) return data;
  let changed = false;
  const orders = data.orders.map((o) => {
    const r = refunds?.[refundKey(o)];
    if (r) { changed = true; return { ...o, stage: 'refunded', refundedAt: r.at, refundedBy: r.by }; }
    // Refunded on the platform itself (Shopify says REFUNDED once the money is all back):
    // read before this status existed, such an order is stored as Returned.
    if (isPlatformRefunded(o) && o.stage !== 'refunded') { changed = true; return { ...o, stage: 'refunded' }; }
    return o;
  });
  return changed ? { ...data, orders } : data;
}

/** An order the platform itself reports as refunded in full. */
export const isPlatformRefunded = (order) => /^REFUNDED\b/i.test(String(order?.status ?? ''));

/** The orders a worklist shows, without the refunded ones: nothing is left to do for them. */
export function withoutRefunds(data, refunds) {
  if (!data?.orders || !Object.keys(refunds ?? {}).length) return data;
  return { ...data, orders: data.orders.filter((o) => !refunds[refundKey(o)]) };
}

export async function refundOrder({ channel, id, by = '' }, { read = orderById, update = updateDoc, record = recordRefund } = {}) {
  if (!channel || !id) throw new Error('tidak ada pesanan yang disebut');
  if (channel === 'manual') throw new Error('transaksi manual dihapus lewat "Hapus transaksi", bukan refund');
  const order = await read(channel, id);
  if (!order) throw new Error(`pesanan ${id} tidak ada di daftar`);
  if (isReadOnly()) throw new ReadOnlyError(`refund ${id}`);

  const at = new Date().toISOString();
  // Finance books the sales return. It comes first: should it fail, the order is not
  // marked Refunded, and pressing Refund again does it all.
  await record({ channel, id: order.id, at, by, total: Number(order.total) || 0 });
  await update(REFUNDS_DOC, (doc) => ({
    orders: { ...(doc?.orders ?? {}), [refundKey(order)]: { at, by, total: Number(order.total) || 0 } },
  }), { orders: {} });

  invalidate('orders');
  return { id: order.id, channel, total: Number(order.total) || 0 };
}
