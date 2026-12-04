import { orderById, deleteOrder } from '../db/orders.js';
import { isManualSource } from './prefix.js';
import { invalidate } from '../cache.js';

/**
 * Throwing away a sale that was typed in by mistake.
 *
 * A typed-in transaction is the only kind of order that exists because somebody said so.
 * A marketplace order deleted here would simply come back on the next sweep, and should:
 * it describes something that happened whether or not we like it. A consignment slip
 * entered twice, or against the wrong shop, describes nothing at all, and the way to take
 * it back is to remove its row from the orders table.
 */

/**
 * @param {string} id  the transaction code, as it is shown - "CS-260929-00002GP"
 * @returns {Promise<{id: string, total: number, invoiceId: null, transactionNo: null,
 *   removedFromList: boolean, wasInvoiced: false, gone: false}>}
 */
export async function discardManual(id, { read = orderById, drop = deleteOrder } = {}) {
  const code = String(id ?? '').trim();
  if (!code) throw new Error('tidak ada transaksi yang disebut');

  const order = await read('manual', code);
  // The prefix is what makes a code a typed-in sale, and it is checked rather than
  // trusted: a form that said manual and named a marketplace order must not be able to
  // delete that order.
  if (!order) throw new Error(`transaksi ${code} tidak ada di daftar`);
  if (order.channel !== 'manual' || !isManualSource(String(order.source ?? '').toUpperCase())) {
    throw new Error(`${code} bukan transaksi yang diketik manual`);
  }

  const removed = await drop('manual', code);
  invalidate('orders');

  return {
    id: code,
    total: Number(order.total) || 0,
    invoiceId: null,
    transactionNo: null,
    wasInvoiced: false,
    gone: false,
    removedFromList: removed > 0,
  };
}
