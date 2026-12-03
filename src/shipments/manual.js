import { phoneForCourier } from '../phone.js';
import { sourceShips } from '../mekari/prefix.js';
import { courierFor } from './couriers.js';

/**
 * Waybills for typed-in parcels (WhatsApp / direct sales, resends), handed over by Receipt
 * Sales in the HR app at the moment it blasts the waybill to the buyer on WhatsApp.
 *
 * A typed-in order has no platform behind it, so nothing else will ever tell this system
 * which waybill its parcel went out under: the courier label is the only record, and Receipt
 * Sales is where that label is read. Until now the order sat at "Siap kirim / resi menunggu"
 * forever and the daily Klik Resi pull never saw it.
 *
 * The label carries no order id, so the waybill is attached by the buyer's phone number:
 * that is the number the parcel was sent to on WhatsApp, typed into both systems. Owner's
 * decision (3 Dec 2026): a waybill attached here moves the order to "Dikirim" (shipping),
 * and the Klik Resi pull moves it to "Terkirim" (delivered) when the courier says so.
 *
 * Everything that decides is pure (planManualTracking); the store is injected.
 */

/** How far back an open typed-in order is looked for. A label is printed within days. */
export const MANUAL_WINDOW_DAYS = 30;
export const MAX_ITEMS = 500;

/** Klik Resi courier code -> the carrier name the typed-in order form uses (MANUAL_CARRIERS). */
export const CARRIER_FOR_CODE = { lion: 'Lion Parcel', jnt: 'J&T', jne: 'JNE' };

const AWB = /^[A-Z0-9]{8,30}$/;
const OPEN_STAGES = new Set(['to_ship']);
const DEAD_STAGES = new Set(['cancelled', 'returned']);
const TITLES = new Set(['ibu', 'bu', 'bpk', 'bapak', 'pak', 'kak', 'ka', 'mba', 'mbak', 'mas', 'sdr', 'sdri', 'dr', 'hj', 'h']);

const tokens = (name) => String(name ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z\s]/g, ' ')
  .split(/\s+/).filter((t) => t.length >= 2 && !TITLES.has(t));

/** Do two names plausibly belong to the same person? Loose on purpose: the phone is the key. */
export function namesAgree(a, b) {
  const x = tokens(a);
  const y = new Set(tokens(b));
  if (x.length === 0 || y.size === 0) return false;
  return x.some((t) => y.has(t) || [...y].some((u) => (t.length >= 3 && u.startsWith(t)) || (u.length >= 3 && t.startsWith(u))));
}

/** One request item, cleaned, or a reason it cannot be used. */
export function cleanItem(raw) {
  const ref = String(raw?.ref ?? '').slice(0, 40);
  const awb = String(raw?.awb ?? '').trim().toUpperCase().replace(/\s+/g, '');
  const courier = String(raw?.courier ?? '').trim().toLowerCase();
  const phone = phoneForCourier(raw?.phone);
  const name = String(raw?.name ?? '').trim().slice(0, 120);
  if (!AWB.test(awb)) return { ref, error: 'nomor resi tidak valid' };
  if (!CARRIER_FOR_CODE[courier]) return { ref, awb, error: 'kurir tidak dikenali (hanya lion, jnt, jne)' };
  if (!phone) return { ref, awb, error: 'nomor HP tidak valid' };
  return { ref, awb, courier, phone, name };
}

/**
 * Which order each waybill belongs to. Pure.
 *
 * - A waybill already on an order is `already` - asking twice (a resend, a second blast)
 *   changes nothing and says so.
 * - Otherwise the open orders (to_ship, no waybill) of that phone number, inside the window.
 *   Several open orders for one number are narrowed by name, then the NEWEST takes the
 *   waybill - a label is printed for this week's order, and an open one from a month ago
 *   is far likelier forgotten than still waiting (DP-261105 vs DP-261202, 3 Dec 2026).
 *   Each order takes at most one waybill per request, so a buyer with two parcels gets one each.
 * - A waybill already on an order of another channel (a Shopify parcel) is never attached
 *   to a WhatsApp order: `taken` lists those.
 * - A number with no open order is `not_found`, with what was seen instead.
 *
 * @param {object[]} items  cleaned items (cleanItem)
 * @param {object[]} orders stored typed-in orders (payloads)
 * @returns {object[]} one verdict per item, in order
 */
export function planManualTracking(items, orders, { now = Date.now(), taken = new Map() } = {}) {
  const since = Math.floor(now / 1000) - MANUAL_WINDOW_DAYS * 86400;
  const ships = (orders ?? []).filter((o) => o?.channel === 'manual'
    && sourceShips(String(o.source ?? '').toUpperCase())
    && !DEAD_STAGES.has(o.stage));
  const byAwb = new Map();
  for (const o of ships) if (o.tracking) byAwb.set(String(o.tracking).trim().toUpperCase(), o);
  const claimed = new Set();

  return items.map((item) => {
    if (item.error) return { ref: item.ref, awb: item.awb ?? '', outcome: 'invalid', note: item.error };
    const base = { ref: item.ref, awb: item.awb, courier: item.courier };

    const holder = byAwb.get(item.awb);
    if (holder) return { ...base, outcome: 'already', orderId: holder.id, stage: holder.stage };
    const elsewhere = taken.get(item.awb);
    if (elsewhere) return { ...base, outcome: 'not_found', note: `resi ini milik pesanan ${elsewhere}` };

    const samePhone = ships.filter((o) => phoneForCourier(o.buyerPhone) === item.phone && Number(o.createdAt) >= since);
    let open = samePhone.filter((o) => OPEN_STAGES.has(o.stage) && !String(o.tracking ?? '').trim() && !claimed.has(o.id));
    if (open.length === 0) {
      const other = samePhone.find((o) => String(o.tracking ?? '').trim());
      return {
        ...base,
        outcome: 'not_found',
        note: other
          ? `order WA nomor ini (${other.id}) sudah punya resi lain ${other.tracking}`
          : `tidak ada order WA terbuka untuk ${item.phone} dalam ${MANUAL_WINDOW_DAYS} hari`,
      };
    }
    let note = '';
    if (open.length > 1) {
      const named = open.filter((o) => namesAgree(item.name, o.customer || o.buyer));
      if (named.length > 0) open = named;
      if (open.length > 1) note = `${open.length} order terbuka untuk nomor ini, dipasang ke yang terbaru`;
    }
    const order = [...open].sort((a, b) => Number(b.createdAt) - Number(a.createdAt) || String(b.id).localeCompare(String(a.id)))[0];
    claimed.add(order.id);
    // The label is the parcel: its courier wins. A carrier name of the same courier is kept
    // as typed ("JNE" stays "JNE"); a different or empty one is replaced.
    const carrier = courierFor(order.carrier, item.awb) === item.courier && order.carrier ? order.carrier : CARRIER_FOR_CODE[item.courier];
    return { ...base, outcome: 'attach', orderId: order.id, order, carrier, ...(note ? { note } : {}) };
  });
}

/** The order as stored once its waybill is on it. */
export function withWaybill(order, { awb, carrier, nowSec, by }) {
  return {
    ...order,
    tracking: awb,
    carrier,
    stage: 'shipping',
    shippedAt: nowSec,
    trackingBy: by,
  };
}

/**
 * Attach, write, and believe only the read-back.
 *
 * @returns {Promise<{results: object[], attached: number}>}
 */
export async function attachManualTracking(rawItems, {
  now = Date.now(),
  by = 'receipt-sales',
  dryRun = false,
  readOrders,
  readTaken = async () => new Map(),
  save,
  readBack,
}) {
  const items = (rawItems ?? []).slice(0, MAX_ITEMS).map(cleanItem);
  const sinceIso = new Date(now - (MANUAL_WINDOW_DAYS + 7) * 86400_000).toISOString();
  const awbs = [...new Set(items.filter((i) => !i.error).map((i) => i.awb))];
  const [orders, taken] = await Promise.all([readOrders(sinceIso), awbs.length ? readTaken(awbs) : new Map()]);
  const plan = planManualTracking(items, orders, { now, taken });

  if (dryRun) {
    const results = plan.map(({ order, ...rest }) => rest);
    return { results, attached: 0, dryRun: true };
  }

  const nowSec = Math.floor(now / 1000);
  const writes = plan.filter((p) => p.outcome === 'attach').map((p) => withWaybill(p.order, { awb: p.awb, carrier: p.carrier, nowSec, by }));
  let rejected = new Map();
  if (writes.length > 0) {
    const saved = await save(writes);
    rejected = new Map((saved?.rejected ?? []).map((r) => [r.id, r.error]));
  }
  const back = writes.length > 0 ? new Map((await readBack(writes.map((o) => ({ channel: 'manual', id: o.id })))).map((o) => [o.id, o])) : new Map();

  const results = plan.map((p) => {
    const { order, ...rest } = p;
    if (p.outcome !== 'attach') return rest;
    if (rejected.has(p.orderId)) return { ...rest, outcome: 'failed', note: rejected.get(p.orderId) };
    const stored = back.get(p.orderId);
    const ok = stored && String(stored.tracking).toUpperCase() === p.awb && stored.stage === 'shipping';
    return ok
      ? { ...rest, outcome: 'attached', stage: 'shipping' }
      : { ...rest, outcome: 'unconfirmed', note: stored ? `tersimpan tapi terbaca resi "${stored.tracking}" tahap ${stored.stage}` : 'tidak terbaca balik dari database' };
  });
  return { results, attached: results.filter((r) => r.outcome === 'attached').length };
}

/**
 * "Terkirim" for a typed-in parcel the courier reports delivered - the counterpart of the
 * Shopify DELIVERED mark. Written onto our own order only while it still carries the same
 * waybill, and believed only when the read-back shows it.
 *
 * @returns {Promise<{outcome: 'confirmed'|'unconfirmed'|'failed', message?: string}>}
 */
export async function markManualDelivered(orderId, { awb, happenedAt }, deps = {}) {
  const { read = defaultRead, save = defaultSave } = deps;
  try {
    const order = await read(orderId);
    if (!order) return { outcome: 'failed', message: 'pesanan tidak ada di database' };
    if (String(order.tracking ?? '').trim().toUpperCase() !== String(awb).toUpperCase()) {
      return { outcome: 'failed', message: `resi pesanan sekarang "${order.tracking}", bukan ${awb}` };
    }
    if (DEAD_STAGES.has(order.stage)) return { outcome: 'failed', message: `pesanan berstatus ${order.stage}` };
    if (order.stage !== 'delivered') {
      const at = Date.parse(happenedAt ?? '');
      const saved = await save([{ ...order, stage: 'delivered', deliveredAt: Number.isFinite(at) ? Math.floor(at / 1000) : Math.floor(Date.now() / 1000) }]);
      if (saved?.rejected?.length) return { outcome: 'failed', message: saved.rejected[0].error };
    }
    const back = await read(orderId);
    return back?.stage === 'delivered' ? { outcome: 'confirmed' } : { outcome: 'unconfirmed', message: `terbaca tahap ${back?.stage ?? '?'}` };
  } catch (error) {
    return { outcome: 'failed', message: error.message };
  }
}

async function defaultRead(orderId) {
  const { orderById } = await import('../db/orders.js');
  return orderById('manual', orderId);
}

async function defaultSave(orders) {
  const { saveOrders } = await import('../db/orders.js');
  return saveOrders(orders, { source: 'klikresi' });
}
