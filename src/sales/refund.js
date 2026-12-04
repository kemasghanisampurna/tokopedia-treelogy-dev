import { orderById } from '../db/orders.js';
import { readDoc, updateDoc } from '../store/index.js';
import { isReadOnly, ReadOnlyError } from '../stock-sync.js';
import { invalidate } from '../cache.js';

/**
 * An order the team refunded: its row leaves the dashboard. The money itself is finance's
 * job, done by hand - nothing here touches a platform or a payment.
 *
 * The row cannot simply be deleted: the next sweep would bring it back from the platform.
 * So the order is remembered in REFUNDS_DOC and every list leaves it out.
 */

export const REFUNDS_DOC = 'orders/refunded.json';

export const refundKey = (order) => `${order.channel}:${order.id}`;

export async function loadRefunds() {
  return (await readDoc(REFUNDS_DOC).catch(() => null))?.orders ?? {};
}

/** The orders a page shows, without the refunded ones. */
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
