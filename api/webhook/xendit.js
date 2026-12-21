import { readRawBody, safeEqual } from '../../src/webhooks/verify.js';
import { settleFromXendit } from '../../src/payments/checkout.js';
import { xenditConfig } from '../../src/payments/xendit.js';

/**
 * Xendit's invoice callback: it says an invoice was paid or expired.
 *
 * Set this URL for the "invoice" callback type in the Xendit dashboard (Settings >
 * Webhooks); Xendit sends the account's verification token in `x-callback-token`.
 * The body is only used to find the payment: whether it was really paid is read back
 * from Xendit over our own authenticated call, the same way the Shopify webhook only
 * trusts an order id. A failed read answers 500 so Xendit retries. Once the money is confirmed the
 * the Shopify draft order made for the link is completed as paid (src/payments/shopify-order.js), and Shopify's own orders/paid push brings it to the dashboard; none of that fails the callback.
 */
export default async function handler(req, res, deps = {}) {
  const reply = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, { ok: false }); }

  const { callbackToken } = xenditConfig();
  if (!callbackToken) return reply(503, { ok: false, error: 'XENDIT_CALLBACK_TOKEN belum diisi di server' });
  if (!safeEqual(req.headers['x-callback-token'], callbackToken)) {
    console.warn('webhook/xendit: token ditolak');
    return reply(401, { ok: false, error: 'invalid token' });
  }

  let payload;
  try { payload = JSON.parse(await readRawBody(req, 256 * 1024)); } catch { return reply(400, { ok: false, error: 'bad json' }); }
  const ref = String(payload?.external_id ?? '').trim();
  if (!ref) return reply(200, { ok: true, ignored: true });

  try {
    const out = await settleFromXendit(ref, { fetchImpl: deps.fetchImpl, hintPaidAt: payload?.paid_at ?? null, ensure: deps.ensure ?? null, notify: deps.notify ?? null });
    return reply(200, { ok: true, ignored: !out.found, status: out.status ?? null });
  } catch (error) {
    console.error(`webhook/xendit: ${ref} - ${error.message}`);
    return reply(500, { ok: false });
  }
}
