import { serveAgent, AgentFailure } from '../src/agent-api.js';
import { createPaymentLink, getPayment, findPaymentByPhone, settleFromXendit, cleanBasket, cleanCheckout, cleanIdempotencyKey } from '../src/payments/checkout.js';
import { linkMessage, statusMessage, customerNotified, shipPromiseOf } from '../src/payments/messages.js';
import { witaText } from '../src/agent-text.js';
import { xenditConfig } from '../src/payments/xendit.js';

/**
 * Payment links by Xendit.
 *
 *   POST /api/payment-link         { idempotency_key?, items: [{ key|variant_id, quantity }], customer: { name, phone, email? },
 *                                    shipping_address: { address1, city, province, zip, ... }, shipping: { method?, rate_handle? },
 *                                    (the shipping cost is Shopify's quote for the address, never the caller's)
 *                                    voucher_code?, discount?, note? }
 *                                  -> 201 { ok, ref, status, total, payment_url, expires_at, expires_at_text, gifts, customer_message, next_step }
 *                                     (200 with `replayed: true` when the same idempotency_key is sent again: the same link, never a second invoice)
 *   GET  /api/payment-link?ref=X   (`ref` is also read from a JSON body, or `payment_ref`/`reference`, for callers whose query field does not arrive)
 *   GET  /api/payment-link?phone=0812...   (a new chat where the buyer says "I already paid" and has no code: the newest link made with that number)
 *                                  -> { ok, ref, status: PENDING|PAID|EXPIRED, paid, paid_at, total, payment_url, order_id, customer_message, next_step }
 *                                     (a PENDING payment is asked of Xendit again first, so a missed callback never tells a buyer who has paid that it has not arrived;
 *                                      once PAID it carries the dashboard `order_id`)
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
        const phone = (ctx.url.searchParams.get('phone') ?? '').trim();
        let body = null;
        if (!ref && !phone) {
          body = await ctx.json().catch(() => ({}));
          ref = String(body?.ref ?? body?.payment_ref ?? body?.reference ?? '').trim();
        }
        const byPhone = !ref && Boolean(phone || body?.phone);
        if (!ref && !byPhone) throw new AgentFailure('bad_request', 'ref atau phone wajib diisi');
        ctx.note(byPhone ? { by: 'phone' } : { ref });
        let p = byPhone ? await findPaymentByPhone(phone || body.phone) : await getPayment(ref);
        if (!p) {
          throw new AgentFailure('not_found', byPhone ? 'tidak ada pembayaran dengan nomor itu' : 'pembayaran tidak ditemukan', byPhone ? {
            customer_message: 'Pembayaran dengan nomor itu belum kami temukan, Kak. Boleh dikirim kode pembayarannya (TLG-...), atau nomor HP yang dipakai saat memesan?',
            next_step: 'Jangan menyimpulkan sudah atau belum bayar. Minta kode TLG-... dari pesan link pembayaran, atau nomor HP yang dipakai memesan, lalu cek lagi.',
          } : {});
        }
        // Still PENDING: ask Xendit, so a callback that never came does not make a paying buyer wait.
        // A paid payment whose order is not yet written is the same case: the check writes it.
        const needsLook = (p.status === 'PENDING' && xenditConfig().secretKey) || (p.status === 'PAID' && !p.order_id);
        if (needsLook) {
          try {
            await settleFromXendit(p.ref, { fetchImpl: deps.fetchImpl, ensure: deps.ensure ?? null, notify: deps.notify ?? null });
            p = (await getPayment(p.ref)) ?? p;
          } catch (error) {
            console.warn(`payment-link: ${p.ref} belum bisa dicek ulang ke Xendit - ${error.message}`);
          }
        }
        const said = statusMessage(p);
        return { body: {
          ok: true, ref: p.ref, status: p.status, paid: p.status === 'PAID', paid_at: p.paid_at, total: p.total, payment_url: p.payment_url,
          expires_at: p.expires_at, expires_at_text: witaText(p.expires_at), order_id: p.order_id ?? null,
          ...(p.status === 'PAID' ? { customer_notified: customerNotified(p), ship_promise: shipPromiseOf(p) } : {}),
          ...said, matched_by: byPhone ? 'phone' : 'ref',
          subtotal: p.subtotal, items: p.items, gifts: p.gifts ?? [], shipping: p.shipping, voucher_code: p.voucher_code, discount: p.discount,
          // Whose address and number are on it goes only to a caller who named the payment itself.
          ...(byPhone ? {} : { customer: p.customer, shipping_address: p.shipping_address, note: p.note }),
        } };
      }

      if (!xenditConfig().secretKey) return { status: 503, body: { ok: false, error_code: 'not_configured', error: 'XENDIT_SECRET_KEY belum diisi di server' } };

      const body = await ctx.json();
      const lines = cleanBasket(body?.items);
      const checkout = cleanCheckout(body);
      const idempotencyKey = cleanIdempotencyKey(body?.idempotency_key ?? req.headers['idempotency-key']);
      ctx.note({ items: lines.length, qty: lines.reduce((n, l) => n + l.quantity, 0), city: checkout.shipping_address.city, idempotent: Boolean(idempotencyKey) });
      const p = await createPaymentLink({ lines, checkout, idempotencyKey }, deps);
      ctx.note({ ref: p.ref, replayed: p.replayed || undefined });
      return { status: p.replayed ? 200 : 201, body: {
        ok: true, ref: p.ref, status: p.status, total: p.total, payment_url: p.payment_url, expires_at: p.expires_at, expires_at_text: witaText(p.expires_at),
        gifts: p.gifts ?? [], ...linkMessage(p), ...(p.replayed ? { replayed: true } : {}),
      } };
    },
  });
}
