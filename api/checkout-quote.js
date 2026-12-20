import { serveAgent } from '../src/agent-api.js';
import { cleanBasket, cleanQuoteRequest, quoteBasket } from '../src/payments/checkout.js';

/**
 * What the customer has to pay, before any payment link exists.
 *
 *   POST /api/checkout-quote   { items: [{ key|variant_id, quantity }],
 *                                shipping_address: { city, province, zip, address1? },
 *                                shipping?: { method?, rate_handle? }, discount? }
 *   -> 200 { ok, items, subtotal, shipping, shipping_options, discount, total_payable, summary }
 *
 * Goods are priced from Shopify and shipping is what Shopify quotes for the address, so the
 * AI agent can tell the buyer the real total and confirm it, then create the payment link
 * with the same basket and address. Same `x-api-key` as the payment link. Nothing is created.
 */

const rp = (n) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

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
      const summary = [
        ...items.map((i) => `${i.quantity}x ${i.name} = ${rp(i.line_total)}`),
        `Subtotal ${rp(q.subtotal)}`,
        `Ongkir ${q.shipping.title}: ${free ? 'GRATIS' : rp(q.shipping.cost)}`,
        ...(q.discount ? [`Diskon -${rp(q.discount)}`] : []),
        `Total yang dibayar ${rp(q.total)}`,
      ].join('\n');
      return { body: {
        ok: true,
        items,
        subtotal: q.subtotal,
        shipping: { title: q.shipping.title, cost: q.shipping.cost, free, rate_handle: q.shipping.rate_handle, method: q.shipping.method },
        shipping_options: q.rates.map((r) => ({ rate_handle: r.handle, title: r.title, cost: r.amount })),
        discount: q.discount,
        total_payable: q.total,
        summary,
      } };
    },
  });
}
