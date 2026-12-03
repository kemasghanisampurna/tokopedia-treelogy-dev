import { timingSafeEqual } from 'node:crypto';
import { selectAll, isSupabaseConfigured } from '../src/db/client.js';
import { saveOrders, ordersByIds } from '../src/db/orders.js';
import { invalidate } from '../src/cache.js';
import { recordActivity } from '../src/audit.js';
import { attachManualTracking, MAX_ITEMS } from '../src/shipments/manual.js';

/**
 * POST /api/manual-tracking - waybills for typed-in parcels, from Receipt Sales (HR app).
 *
 *   { items: [{ ref, awb, courier: 'lion'|'jnt'|'jne', phone, name }], by?: string, dryRun?: boolean }
 *   -> { results: [{ ref, awb, outcome: 'attached'|'already'|'not_found'|'invalid'|'failed'|'unconfirmed', orderId?, note? }], attached }
 *
 * Machine-to-machine: the HR app runs on Vercel, so this cannot be loopback-only like
 * /api/internal/order-edit. It carries MANUAL_TRACKING_SECRET as a bearer token, compared in
 * constant time; a server without the secret answers 503 rather than letting anyone in.
 * It only ever writes a waybill onto a typed-in order that has none (src/shipments/manual.js).
 */

export function trackingAuthorized(header, secret = process.env.MANUAL_TRACKING_SECRET) {
  if (!secret || secret.length < 24) return null;
  const given = Buffer.from(String(header ?? '').replace(/^Bearer\s+/i, '').trim());
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const readBody = (req, limit = 256 * 1024) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body terlalu besar')); req.destroy(); } else chunks.push(c); });
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

/** Typed-in orders created on or after `sinceIso`. */
export async function readManualOrders(sinceIso) {
  const rows = await selectAll('orders', {
    select: 'payload',
    channel: 'eq.manual',
    created_at: `gte.${sinceIso}`,
    order: 'created_at.asc,id.asc',
  }, { timeout: 10_000, retries: 1 });
  return rows.map((r) => r.payload).filter(Boolean);
}

/** Waybills already on an order of another channel, as awb -> "shopify #14950". */
export async function readTakenAwbs(awbs) {
  const out = new Map();
  for (let i = 0; i < awbs.length; i += 100) {
    const rows = await selectAll('orders', {
      select: 'channel,id,tracking',
      channel: 'neq.manual',
      tracking: `in.(${awbs.slice(i, i + 100).map((a) => `"${a.replace(/"/g, '')}"`).join(',')})`,
    }, { timeout: 10_000, retries: 1 });
    for (const r of rows) out.set(String(r.tracking).trim().toUpperCase(), `${r.channel} ${r.id}`);
  }
  return out;
}

export default async function handler(req, res) {
  const json = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  const auth = trackingAuthorized(req.headers.authorization);
  if (auth === null) { json(503, { error: 'MANUAL_TRACKING_SECRET belum disetel di server' }); return; }
  if (!auth) { json(401, { error: 'token tidak cocok' }); return; }
  if (req.method !== 'POST') { json(405, { error: 'hanya POST' }); return; }
  if (!isSupabaseConfigured()) { json(503, { error: 'database pesanan belum dikonfigurasi' }); return; }

  let body;
  try { body = JSON.parse(await readBody(req)); } catch { json(400, { error: 'body bukan JSON' }); return; }
  const items = Array.isArray(body?.items) ? body.items : null;
  if (!items || items.length === 0) { json(400, { error: 'items kosong' }); return; }
  if (items.length > MAX_ITEMS) { json(400, { error: `maksimal ${MAX_ITEMS} resi sekali kirim` }); return; }
  const by = String(body?.by ?? '').trim().slice(0, 80) || 'Receipt Sales';
  const dryRun = body?.dryRun === true;

  try {
    const out = await attachManualTracking(items, {
      by,
      dryRun,
      readOrders: readManualOrders,
      readTaken: readTakenAwbs,
      save: (orders) => saveOrders(orders, { source: 'receipt-sales' }),
      readBack: ordersByIds,
    });
    if (!dryRun) {
      const touched = out.results.filter((r) => ['attached', 'unconfirmed', 'failed'].includes(r.outcome));
      if (touched.length > 0) {
        invalidate('orders');
        await recordActivity({
          actor: { id: 'receipt-sales', email: '', name: `${by} (Receipt Sales)` },
          menu: 'orders', action: 'manual_tracking', verb: 'edit',
          target: `${touched.length} pesanan manual`,
          summary: `Resi dari blast WhatsApp Receipt Sales: ${out.attached} terpasang, status jadi Dikirim`,
          status: touched.every((r) => r.outcome === 'attached') ? 'ok' : 'failed',
          changes: touched.map((r) => ({ field: `manual ${r.orderId}`, to: r.awb, note: r.outcome === 'attached' ? (r.note ?? '') : `${r.outcome}: ${r.note ?? ''}` })),
        });
      }
      console.log(`manual-tracking: ${items.length} resi dari ${by} - ${out.attached} terpasang, ${out.results.filter((r) => r.outcome === 'already').length} sudah ada, ${out.results.filter((r) => r.outcome === 'not_found').length} tanpa order`);
    }
    json(200, out);
  } catch (error) {
    console.error(`manual-tracking: ${error.message}`);
    json(502, { error: error.message });
  }
}
