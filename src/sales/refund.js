import { orderById } from '../db/orders.js';
import { readDoc, updateDoc } from '../store/index.js';
import { isReadOnly, ReadOnlyError } from '../stock-sync.js';
import { invalidate } from '../cache.js';

/**
 * An order the team refunded: it stays in the orders list with the status Refunded. The
 * money itself is finance's job, done by hand - nothing here touches a platform or a
 * payment.
 *
 * The platform still reports the order as it was (Completed, Shipping...), and the next
 * read would bring that back. So the refund is remembered in REFUNDS_DOC and laid over the
 * order wherever the orders are listed; the worklists (process, labels) leave it out.
 */

export const REFUNDS_DOC = 'orders/refunded.json';

export const refundKey = (order) => `${order.channel}:${order.id}`;

export async function loadRefunds() {
  return (await readDoc(REFUNDS_DOC).catch(() => null))?.orders ?? {};
}

/** The orders with the refunded ones showing their status: Refunded, whatever the platform says. */
export function markRefunded(data, refunds) {
  if (!data?.orders || !Object.keys(refunds ?? {}).length) return data;
  return { ...data, orders: data.orders.map((o) => {
    const r = refunds[refundKey(o)];
    return r ? { ...o, stage: 'refunded', refundedAt: r.at, refundedBy: r.by } : o;
  }) };
}

/** The orders a worklist shows, without the refunded ones: nothing is left to do for them. */
export function withoutRefunds(data, refunds) {
  if (!data?.orders || !Object.keys(refunds ?? {}).length) return data;
  return { ...data, orders: data.orders.filter((o) => !refunds[refundKey(o)]) };
}

export async function refundOrder({ channel, id, by = '' }, { read = orderById, update = updateDoc } = {}) {
  if (!channel || !id) throw new Error('tidak ada pesanan yang disebut');
  if (channel === 'manual') throw new Error('transaksi manual dihapus lewat "Hapus transaksi", bukan refund');
  const order = await read(channel, id);
  if (!order) throw new Error(`pesanan ${id} tidak ada di daftar`);
  if (isReadOnly()) throw new ReadOnlyError(`refund ${id}`);

  const at = new Date().toISOString();
  await update(REFUNDS_DOC, (doc) => ({
    orders: { ...(doc?.orders ?? {}), [refundKey(order)]: { at, by, total: Number(order.total) || 0 } },
  }), { orders: {} });

  invalidate('orders');
  return { id: order.id, channel, total: Number(order.total) || 0 };
}
