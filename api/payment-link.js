import crypto from 'node:crypto';
import { readRawBody } from '../src/webhooks/verify.js';
import { createPaymentLink, getPayment, cleanBasket, cleanCheckout, BasketError } from '../src/payments/checkout.js';
import { xenditConfig, XenditError } from '../src/payments/xendit.js';

/**
 * Payment links by Xendit.
 *
 *   POST /api/payment-link         { items: [{ key|variant_id, quantity }], customer: { name, phone, email? },
 *                                    shipping_address: { address1, city, province, zip, ... }, shipping: { method, courier?, cost },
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

const keyAccepted = (given, expected) => {
  const digest = (v) => crypto.createHash('sha256').update(String(v ?? '')).digest();
  return crypto.timingSafeEqual(digest(given), digest(expected));
};

export default async function handler(req, res, deps = {}) {
  const json = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  };
  const fail = (status, error) => json(status, { ok: false, error });

  const expected = process.env.PAYMENT_API_KEY ?? '';
  if (expected.length < 16) return fail(503, 'PAYMENT_API_KEY belum diisi di server');
  if (!keyAccepted(req.headers['x-api-key'], expected)) return fail(401, 'unauthorized');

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
