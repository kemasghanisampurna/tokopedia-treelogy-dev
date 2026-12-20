import { serveAgent, AgentFailure } from '../src/agent-api.js';
import { createPaymentLink, getPayment, cleanBasket, cleanCheckout, cleanIdempotencyKey } from '../src/payments/checkout.js';
import { xenditConfig } from '../src/payments/xendit.js';

/**
 * Payment links by Xendit.
 *
 *   POST /api/payment-link         { idempotency_key?, items: [{ key|variant_id, quantity }], customer: { name, phone, email? },
 *                                    shipping_address: { address1, city, province, zip, ... }, shipping: { method?, rate_handle? },
 *                                    (the shipping cost is Shopify's quote for the address, never the caller's)
 *                                    voucher_code?, discount?, note? }
 *                                  -> 201 { ok, ref, status, total, payment_url, expires_at }
 *                                     (200 with `replayed: true` when the same idempotency_key is sent again: the same link, never a second invoice)
 *   GET  /api/payment-link?ref=X   (`ref` is also read from a JSON body, or `payment_ref`/`reference`, for callers whose query field does not arrive)
 *                                  -> { ok, ref, status: PENDING|PAID|EXPIRED, paid, paid_at, total, payment_url }
 *
 * The caller says what and how many; prices come from Shopify, so a total cannot be
 * edited by whoever holds the key. Both verbs need PAYMENT_API_KEY in `x-api-key`, and a
 * server without it answers 503 rather than letting anyone in. The Xendit secret key is
 * read from the server environment only; nothing from Xendit or Shopify (no error text
 * beyond Xendit's own message, no key, no stack) reaches the response unprompted.
 * Xendit tells us a payment was made at /api/webhook/xendit.
 */

export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'payment-link', methods: ['GET', 'POST'],
    run: async (ctx) => {
      if (req.method === 'GET') {
        // Qontak does not always deliver a query field, so the ref is also taken from a body.
        let ref = (ctx.url.searchParams.get('ref') ?? '').trim();
        if (!ref) {
          const body = await ctx.json().catch(() => ({}));
          ref = String(body?.ref ?? body?.payment_ref ?? body?.reference ?? '').trim();
        }
        if (!ref) throw new AgentFailure('bad_request', 'ref wajib diisi');
        ctx.note({ ref });
        const p = await getPayment(ref);
        if (!p) throw new AgentFailure('not_found', 'pembayaran tidak ditemukan');
        return { body: { ok: true, ref: p.ref, status: p.status, paid: p.status === 'PAID', paid_at: p.paid_at, total: p.total, payment_url: p.payment_url, expires_at: p.expires_at, subtotal: p.subtotal, items: p.items, customer: p.customer, shipping_address: p.shipping_address, shipping: p.shipping, voucher_code: p.voucher_code, discount: p.discount, note: p.note } };
      }

      if (!xenditConfig().secretKey) return { status: 503, body: { ok: false, error_code: 'not_configured', error: 'XENDIT_SECRET_KEY belum diisi di server' } };

      const body = await ctx.json();
      const lines = cleanBasket(body?.items);
      const checkout = cleanCheckout(body);
      const idempotencyKey = cleanIdempotencyKey(body?.idempotency_key ?? req.headers['idempotency-key']);
      ctx.note({ items: lines.length, qty: lines.reduce((n, l) => n + l.quantity, 0), city: checkout.shipping_address.city, idempotent: Boolean(idempotencyKey) });
      const p = await createPaymentLink({ lines, checkout, idempotencyKey }, deps);
      ctx.note({ ref: p.ref, replayed: p.replayed || undefined });
      return { status: p.replayed ? 200 : 201, body: { ok: true, ref: p.ref, status: p.status, total: p.total, payment_url: p.payment_url, expires_at: p.expires_at, ...(p.replayed ? { replayed: true } : {}) } };
    },
  });
}
