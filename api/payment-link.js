import { readRawBody } from '../src/webhooks/verify.js';
import { createPaymentLink, getPayment, cleanBasket, cleanCheckout, BasketError } from '../src/payments/checkout.js';
import { checkApiKey } from '../src/payments/api-key.js';
import { xenditConfig, XenditError } from '../src/payments/xendit.js';

/**
 * Payment links by Xendit.
 *
 *   POST /api/payment-link         { items: [{ key|variant_id, quantity }], customer: { name, phone, email? },
 *                                    shipping_address: { address1, city, province, zip, ... }, shipping: { method?, rate_handle? },
 *                                    (the shipping cost is Shopify's quote for the address, never the caller's)
 *                                    voucher_code?, discount?, note? }
 *                                  -> 201 { ok, ref, status, total, payment_url, expires_at }
 *   GET  /api/payment-link?ref=X   -> { ok, ref, status: PENDING|PAID|EXPIRED, paid, paid_at, total, payment_url }
 *
 * The caller says what and how many; prices come from Shopify, so a total cannot be
 * edited by whoever holds the key. Both verbs need PAYMENT_API_KEY in `x-api-key`, and a
 * server without it answers 503 rather than letting anyone in. The Xendit secret key is
 * read from the server environment only; nothing from Xendit or Shopify (no error text
 * beyond Xendit's own message, no key, no stack) reaches the response unprompted.
 * Xendit tells us a payment was made at /api/webhook/xendit.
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

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'GET') {
    const ref = (url.searchParams.get('ref') ?? '').trim();
    if (!ref) return fail(400, 'ref wajib diisi');
    const p = await getPayment(ref);
    if (!p) return fail(404, 'pembayaran tidak ditemukan');
    return json(200, { ok: true, ref: p.ref, status: p.status, paid: p.status === 'PAID', paid_at: p.paid_at, total: p.total, payment_url: p.payment_url, expires_at: p.expires_at, subtotal: p.subtotal, items: p.items, customer: p.customer, shipping_address: p.shipping_address, shipping: p.shipping, voucher_code: p.voucher_code, discount: p.discount, note: p.note });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return fail(405, 'method_not_allowed'); }

  if (!xenditConfig().secretKey) return fail(503, 'XENDIT_SECRET_KEY belum diisi di server');

  try {
    let body;
    try { body = JSON.parse(await readRawBody(req, 64 * 1024)); } catch { throw new BasketError('body harus JSON yang valid'); }
    const lines = cleanBasket(body?.items);
    const checkout = cleanCheckout(body);
    const p = await createPaymentLink({ lines, checkout }, deps);
    return json(201, { ok: true, ref: p.ref, status: p.status, total: p.total, payment_url: p.payment_url, expires_at: p.expires_at });
  } catch (error) {
    if (error instanceof BasketError) return fail(error.status, error.message);
    console.error(`payment-link: gagal - ${error.message}`);
    return fail(502, error instanceof XenditError ? `Xendit: ${error.message}` : 'gagal membuat link pembayaran');
  }
}
