import { serveAgent } from '../src/agent-api.js';
import { cleanBasket, cleanQuoteRequest, quoteBasket, giftsOf } from '../src/payments/checkout.js';
import { rp, shippingLabel } from '../src/agent-text.js';

/**
 * What the customer has to pay, before any payment link exists.
 *
 *   POST /api/checkout-quote   { items: [{ key|variant_id, quantity }],
 *                                shipping_address: { city, province, zip, address1? },
 *                                shipping?: { method?, rate_handle? }, discount? }
 *   -> 200 { ok, items, subtotal, shipping, shipping_options, discount, gifts, total_payable, summary, customer_message, next_step }
 *   (`items[]` may name a product by catalog key, by plain words such as "kapsul 90", or by Shopify variant id)
 *
 * Goods are priced from Shopify and shipping is what Shopify quotes for the address, so the
 * AI agent can tell the buyer the real total and confirm it, then create the payment link
 * with the same basket and address. Same `x-api-key` as the payment link. Nothing is created.
 */

export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'checkout-quote', methods: ['POST'],
    run: async (ctx) => {
      const body = await ctx.json();
      const lines = cleanBasket(body?.items);
      const request = cleanQuoteRequest(body);
      const where = request.shipping_address;
      ctx.note({ items: lines.length, qty: lines.reduce((n, l) => n + l.quantity, 0), city: where.city, province: where.province, zip: where.zip });
      const q = await quoteBasket({ lines, address: where, choice: request.shipping, discount: request.discount }, deps);
      const items = q.items.map(({ name, quantity, price }) => ({ name, quantity, price, line_total: price * quantity }));
      const free = q.shipping.cost === 0;
      const gifts = await giftsOf(q.items, deps.config ? { config: deps.config } : {});
      const label = shippingLabel(q.shipping.title, q.shipping.method);
      const detail = [
        ...items.map((i) => `${i.quantity}x ${i.name} = ${rp(i.line_total)}`),
        `Subtotal ${rp(q.subtotal)}`,
        `${label}: ${free ? 'GRATIS' : rp(q.shipping.cost)}`,
        ...(q.discount ? [`Diskon -${rp(q.discount)}`] : []),
        ...(gifts.length ? [`Bonus: ${gifts.map((g) => g.name).join(', ')}`] : []),
      ];
      const summary = [...detail, `Total yang dibayar ${rp(q.total)}`].join('\n');
      return { body: {
        ok: true,
        items,
        subtotal: q.subtotal,
        shipping: { title: q.shipping.title, label, cost: q.shipping.cost, free, rate_handle: q.shipping.rate_handle, method: q.shipping.method },
        shipping_options: q.rates.map((r) => ({ rate_handle: r.handle, title: r.title, cost: r.amount })),
        discount: q.discount,
        gifts,
        total_payable: q.total,
        summary,
        customer_message: `Rincian pesanan Kakak:\n${[...detail, `Total ${rp(q.total)}`].join('\n')}\n\nApakah sudah sesuai, Kak?`,
        next_step: 'Kirim customer_message apa adanya, lalu tunggu persetujuan pembeli. Kalau pembeli mengubah keranjang atau alamat, panggil lagi endpoint ini. Setelah pembeli setuju, buat link pembayaran dengan keranjang dan alamat yang sama.',
      } };
    },
  });
}
