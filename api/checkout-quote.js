import { readRawBody } from '../src/webhooks/verify.js';
import { checkApiKey } from '../src/payments/api-key.js';
import { cleanBasket, cleanQuoteRequest, quoteBasket, BasketError } from '../src/payments/checkout.js';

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
    try { body = JSON.parse(await readRawBody(req, 64 * 1024)); } catch { throw new BasketError('body harus JSON yang valid'); }
    const lines = cleanBasket(body?.items);
    const request = cleanQuoteRequest(body);
    const q = await quoteBasket({ lines, address: request.shipping_address, choice: request.shipping, discount: request.discount }, deps);
    const items = q.items.map(({ name, quantity, price }) => ({ name, quantity, price, line_total: price * quantity }));
    const free = q.shipping.cost === 0;
    const summary = [
      ...items.map((i) => `${i.quantity}x ${i.name} = ${rp(i.line_total)}`),
      `Subtotal ${rp(q.subtotal)}`,
      `Ongkir ${q.shipping.title}: ${free ? 'GRATIS' : rp(q.shipping.cost)}`,
      ...(q.discount ? [`Diskon -${rp(q.discount)}`] : []),
      `Total yang dibayar ${rp(q.total)}`,
    ].join('\n');
    return json(200, {
      ok: true,
      items,
      subtotal: q.subtotal,
      shipping: { title: q.shipping.title, cost: q.shipping.cost, free, rate_handle: q.shipping.rate_handle, method: q.shipping.method },
      shipping_options: q.rates.map((r) => ({ rate_handle: r.handle, title: r.title, cost: r.amount })),
      discount: q.discount,
      total_payable: q.total,
      summary,
    });
  } catch (error) {
    if (error instanceof BasketError) return fail(error.status, error.message);
    console.error(`checkout-quote: gagal - ${error.message}`);
    return fail(502, 'gagal menghitung ongkir');
  }
}
