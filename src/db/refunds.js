import { request, selectAll, isSupabaseConfigured } from './client.js';

/**
 * Refunds, as Finance reads them.
 *
 * A refund does not change the order: its stage stays what the platform says, and the
 * refund itself lives in REFUNDS_DOC on this server. Finance (same Supabase project) books
 * every row here as a sales return on the day of the refund, the moment it is written.
 * The table and what Finance does with it are Finance's migration 33
 * (fin_sales_return); db/schema.sql carries the table for reference.
 */
const TABLE = 'order_refunds';

/** The refunds as the dashboard overlays them: { 'channel:id': { at, by, total } }. */
export const refundsFromRows = (rows = []) => Object.fromEntries(rows.map((r) => [
  `${r.channel}:${r.order_id}`,
  { at: r.refunded_at, by: r.refunded_by ?? '', total: Number(r.amount) || 0 },
]));

/** Every refund on record, of any age. Empty when the database is not configured. */
export async function listRefunds({ config } = {}) {
  if (!isSupabaseConfigured(config)) return {};
  return refundsFromRows(await selectAll(TABLE, { select: 'channel,order_id,refunded_at,refunded_by,amount' }, config ? { config } : {}));
}

export async function recordRefund({ channel, id, at, by = '', total = 0 }, { config } = {}) {
  if (!isSupabaseConfigured(config)) return false;
  await request(TABLE, {
    method: 'POST',
    params: { on_conflict: 'channel,order_id' },
    body: [{ channel, order_id: id, refunded_at: at, refunded_by: by, amount: total, source: 'dashboard', updated_at: at }],
    prefer: 'resolution=merge-duplicates,return=minimal',
    ...(config ? { config } : {}),
  });
  return true;
}
