import { readRawBody } from '../src/webhooks/verify.js';
import { checkApiKey } from '../src/payments/api-key.js';
import { cleanLookup, lookupOrders, LookupError } from '../src/order-status.js';

/**
 * Where a buyer's order and parcel are, for the Qontak WhatsApp bot (action `get_order_status`).
 *
 *   POST /api/order-status   { order_id }  or  { resi }  or  { name, phone?, date?, channel? }
 *   -> 200 { ok, summary, next_step, found, count, is_ambiguous, needs_confirmation, confidence, orders[] }
 *
 * `summary` is what is true and `next_step` is what to do about it, first on purpose: the model
 * reading it starts at the top.
 *
 * Reads our own orders; the live parcel position comes from Klik Resi (see src/order-status.js
 * for what is paid for and what is not). Same `x-api-key` as the payment endpoints. Buyer phone,
 * email and address are never in the answer.
 */
export default async function handler(req, res, deps = {}) {
  const json = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  const fail = (status, error) => json(status, { ok: false, error });

  const denied = checkApiKey(req);
  if (denied) return fail(denied.status, denied.error);
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(405, 'method_not_allowed'); }

  try {
    let body;
    try { body = JSON.parse(await readRawBody(req, 16 * 1024)); } catch { throw new LookupError('body harus JSON yang valid'); }
    const question = cleanLookup(body, { now: deps.now?.() });
    return json(200, await lookupOrders(question, deps));
  } catch (error) {
    if (error instanceof LookupError) return fail(400, error.message);
    console.error(`order-status: ${error.message}`);
    return fail(502, 'pesanan belum bisa dibaca saat ini, coba lagi sebentar');
  }
}
