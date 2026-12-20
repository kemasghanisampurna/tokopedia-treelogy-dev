import { request, selectAll } from '../db/client.js';

/**
 * Parcel journeys in Postgres (table public.shipment_tracking, see db/schema.sql).
 *
 * Kept beside `orders`, not inside its payload: ingest_orders replaces a row's payload with
 * every webhook and sweep, so anything written there would be erased by the next read of the
 * order. One row per (channel, order, waybill).
 */

const TABLE = 'shipment_tracking';

/** Shopify orders with a waybill, placed on or after `sinceIso`, oldest first. */
export async function readShopifyShipments(sinceIso) {
  const rows = await selectAll('orders', {
    select: 'id,created_at,tracking,carrier,stage,gid:payload->>gid',
    channel: 'eq.shopify',
    tracking: 'neq.',
    created_at: `gte.${sinceIso}`,
    order: 'created_at.asc,id.asc',
  });
  return rows
    .filter((r) => r.stage !== 'cancelled' && r.stage !== 'returned')
    .map((r) => ({ channel: 'shopify', orderId: r.id, gid: r.gid, awb: String(r.tracking).trim(), carrier: r.carrier ?? '', createdAt: r.created_at }));
}

/**
 * Typed-in parcels (WhatsApp / resend) that carry a waybill - attached from Receipt Sales
 * (src/shipments/manual.js). `shippedAt` (epoch seconds) is when the waybill was attached,
 * which plays the part a Shopify fulfillment's createdAt plays for the age rule.
 */
export async function readManualShipments(sinceIso) {
  const rows = await selectAll('orders', {
    select: 'id,created_at,tracking,carrier,stage,shipped_at:payload->>shippedAt',
    channel: 'eq.manual',
    tracking: 'neq.',
    created_at: `gte.${sinceIso}`,
    order: 'created_at.asc,id.asc',
  });
  return rows
    .filter((r) => r.stage !== 'cancelled' && r.stage !== 'returned')
    .map((r) => ({
      channel: 'manual', orderId: r.id, gid: null, awb: String(r.tracking).trim(), carrier: r.carrier ?? '',
      createdAt: r.created_at, stage: r.stage,
      shippedAt: Number(r.shipped_at) > 0 ? new Date(Number(r.shipped_at) * 1000).toISOString() : r.created_at,
    }));
}

/**
 * Every stored journey first seen on or after `sinceIso`, keyed `${orderId}|${awb}`.
 * Shopify ids (#14950) and typed-in codes (DP-...) never collide, so one key space serves both.
 */
export async function readTrackingRows(sinceIso) {
  const rows = await selectAll(TABLE, {
    select: '*',
    channel: 'in.(shopify,manual)',
    first_seen_at: `gte.${sinceIso}`,
  });
  return new Map(rows.map((r) => [`${r.order_id}|${r.awb}`, r]));
}

/**
 * Upsert rows.
 *
 * PostgREST refuses a bulk upsert whose objects do not all carry the same keys (PGRST102),
 * so callers send complete rows (see rowFor in sync.js), never patches.
 */
export async function saveTrackingRows(rows) {
  if (!rows.length) return 0;
  await request(TABLE, {
    method: 'POST',
    params: { on_conflict: 'channel,order_id,awb' },
    body: rows.map((r) => ({ ...r, updated_at: new Date().toISOString() })),
    prefer: 'resolution=merge-duplicates,return=minimal',
  });
  return rows.length;
}

/**
 * One parcel's stored journey, or null. The daily sync keeps these for Shopify and typed-in
 * orders; the WhatsApp bot reads it first so a parcel checked this morning is not paid for
 * again this afternoon.
 */
export async function readTrackingFor(channel, orderId, awb) {
  const rows = await selectAll(TABLE, {
    select: '*',
    channel: `eq.${channel}`,
    order_id: `eq.${orderId}`,
    awb: `eq.${awb}`,
    limit: 1,
  }, { timeout: 5_000, retries: 1 });
  return rows[0] ?? null;
}
