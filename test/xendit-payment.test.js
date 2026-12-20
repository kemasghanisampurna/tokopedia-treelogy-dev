import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

/**
 * Payment links by Xendit, through the two doors a caller sees:
 *   POST /api/payment-link   variants + quantities in, a Xendit payment link out
 *   POST /api/webhook/xendit Xendit saying whether it was paid (GET /api/payment-link?ref= reads it back)
 *
 * Shopify (variant prices) and Xendit (the invoice) are faked at their boundary only.
 * The shapes the Xendit fake speaks are Xendit's own: POST /v2/invoices answers
 * { id, external_id, invoice_url, status, expiry_date }, and the callback carries
 * { id, external_id, status, paid_at } with the account's token in x-callback-token.
 */

process.env.PAYMENT_API_KEY = 'kunci-pembayaran-uji-yang-cukup-panjang';
process.env.XENDIT_SECRET_KEY = 'xnd_development_rahasia_uji';
process.env.XENDIT_CALLBACK_TOKEN = 'token-callback-uji';
process.env.PUBLIC_BASE_URL = 'https://api.example.test';

const { default: paymentLink } = await import('../api/payment-link.js');
const { default: xenditWebhook } = await import('../api/webhook/xendit.js');
const { closeStore, resetStore } = await import('../src/store/index.js');

test.after(async () => { await closeStore(); });

const V1 = 'gid://shopify/ProductVariant/111';
const V2 = 'gid://shopify/ProductVariant/222';
const CATALOG = {
  [V1]: { id: V1, title: '100 gr', price: '95000.00', product: { title: 'Capsules Moringa', status: 'ACTIVE' } },
  [V2]: { id: V2, title: 'Default Title', price: '45000.00', product: { title: 'Teh Moringa', status: 'ACTIVE' } },
};

/** Shopify, as far as this feature can see it: ids in, variant nodes (or null) out. */
const variants = async (ids) => ids.map((id) => CATALOG[id] ?? null);

/** Shopify's shipping rates for a basket + address: what draftOrderCalculate would answer, already flattened. */
let SHIPPING = [{ handle: 'shopify-Domestic-Shipping-12000.00', title: 'Domestic Shipping', amount: 12000 }];
const shipping = async () => SHIPPING;

/** Xendit, as far as this feature can see it. Remembers what it was asked. */
function fakeXendit({ status = 'PENDING' } = {}) {
  const calls = [];
  const invoices = new Map();
  const fetchImpl = async (url, init = {}) => {
    const call = { url: String(url), method: init.method ?? 'GET', headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null };
    calls.push(call);
    const json = (code, body) => ({ ok: code < 300, status: code, json: async () => body, text: async () => JSON.stringify(body) });
    if (call.method === 'POST' && call.url.endsWith('/v2/invoices')) {
      const invoice = { id: `inv-${invoices.size + 1}`, external_id: call.body.external_id, amount: call.body.amount, status, invoice_url: `https://checkout.xendit.co/web/inv-${invoices.size + 1}`, expiry_date: '2026-12-20T10:00:00.000Z' };
      invoices.set(invoice.id, invoice);
      return json(200, invoice);
    }
    const id = call.url.split('/v2/invoices/')[1];
    return invoices.has(id) ? json(200, invoices.get(id)) : json(404, { error_code: 'INVOICE_NOT_FOUND' });
  };
  return { fetchImpl, calls, invoices };
}

/** A request the way node hands it over, and a response that remembers what it was told. */
async function call(handler, { method = 'POST', url = '/api/payment-link', headers = {}, body } = {}, deps = {}) {
  const raw = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  const req = Object.assign(Readable.from(raw ? [Buffer.from(raw)] : []), { method, url, headers: { host: 'api.example.test', ...headers } });
  const out = { status: 0, headers: {}, body: '' };
  const res = {
    statusCode: 200,
    setHeader(k, v) { out.headers[k.toLowerCase()] = v; },
    writeHead(code, h = {}) { out.status = code; for (const [k, v] of Object.entries(h)) out.headers[k.toLowerCase()] = v; },
    end(chunk) { if (!out.status) out.status = res.statusCode; out.body += chunk ?? ''; },
  };
  await handler(req, res, deps);
  let json = null;
  try { json = JSON.parse(out.body); } catch { /* not json */ }
  return { ...out, json };
}

const KEY = { 'x-api-key': process.env.PAYMENT_API_KEY, 'content-type': 'application/json' };
/** What a checkout needs to become an order: who, where to, how it travels. */
const CHECKOUT = {
  customer: { name: 'Budi Santoso', phone: '0812-3456-7890', email: 'budi@example.test' },
  shipping_address: { address1: 'Jl. Melati No. 5', address2: 'RT 02/RW 03', district: 'Coblong', city: 'Bandung', province: 'Jawa Barat', zip: '40132' },
};
const order = (extra = {}) => ({ items: [{ variant_id: V1, quantity: 2 }, { variant_id: V2, quantity: 1 }], ...CHECKOUT, ...extra });

test('variants and quantities in, a Xendit payment link out - priced from Shopify, never from the caller', async () => {
  const xendit = fakeXendit();
  const r = await call(paymentLink, { headers: KEY, body: order({ items: [{ variant_id: V1, quantity: 2, price: 1 }, { variant_id: V2, quantity: 1 }] }) }, { variants, shipping, fetchImpl: xendit.fetchImpl });

  assert.equal(r.status, 201);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.status, 'PENDING');
  assert.equal(r.json.payment_url, 'https://checkout.xendit.co/web/inv-1');
  assert.equal(r.json.total, 2 * 95000 + 45000 + 12000); // goods + shipping
  assert.match(r.json.ref, /^TLG-/);

  const sent = xendit.calls[0];
  assert.equal(sent.url, 'https://api.xendit.co/v2/invoices');
  assert.equal(sent.headers.Authorization, `Basic ${Buffer.from('xnd_development_rahasia_uji:').toString('base64')}`);
  assert.equal(sent.body.amount, 247000);
  assert.equal(sent.body.currency, 'IDR');
  assert.equal(sent.body.external_id, r.json.ref);
  assert.deepEqual(sent.body.items.map((i) => [i.name, i.quantity, i.price]), [['Capsules Moringa - 100 gr', 2, 95000], ['Teh Moringa', 1, 45000], ['Domestic Shipping', 1, 12000]]);
  assert.equal(sent.body.payer_email, 'budi@example.test');
});

test('no key, a wrong key, or a server with no key set: nobody gets a link', async () => {
  const xendit = fakeXendit();
  const deps = { variants, shipping, fetchImpl: xendit.fetchImpl };
  assert.equal((await call(paymentLink, { body: order() }, deps)).status, 401);
  assert.equal((await call(paymentLink, { headers: { 'x-api-key': 'salah' }, body: order() }, deps)).status, 401);
  assert.equal((await call(paymentLink, { method: 'GET', headers: KEY, url: '/api/payment-link?ref=x' }, deps)).status !== 401, true);
  const saved = process.env.PAYMENT_API_KEY;
  delete process.env.PAYMENT_API_KEY;
  try { assert.equal((await call(paymentLink, { headers: { 'x-api-key': '' }, body: order() }, deps)).status, 503); }
  finally { process.env.PAYMENT_API_KEY = saved; }
  assert.equal(xendit.calls.length, 0, 'Xendit was never asked');
});

test('a bad basket is refused by name before Xendit is bothered', async () => {
  const xendit = fakeXendit();
  const deps = { variants, shipping, fetchImpl: xendit.fetchImpl };
  const bad = async (body) => call(paymentLink, { headers: KEY, body: { ...CHECKOUT, ...body } }, deps);

  assert.equal((await bad('{nope')).status, 400);
  assert.equal((await bad({ items: [] })).status, 400);
  assert.equal((await bad({ items: [{ variant_id: V1, quantity: 0 }] })).status, 400);
  assert.equal((await bad({ items: [{ variant_id: V1, quantity: 1.5 }] })).status, 400);
  assert.equal((await bad({ items: [{ variant_id: V1, quantity: 100000 }] })).status, 400);
  assert.equal((await bad({ items: [{ variant_id: 'bukan-id', quantity: 1 }] })).status, 400);
  const unknown = await bad({ items: [{ variant_id: 'gid://shopify/ProductVariant/999', quantity: 1 }] });
  assert.equal(unknown.status, 422);
  assert.match(unknown.json.error, /999/);
  assert.equal(xendit.calls.length, 0);
});

test('a bare numeric variant id and a repeated variant both work; repeats are added up', async () => {
  const xendit = fakeXendit();
  const r = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: 111, quantity: 1 }, { variant_id: V1, quantity: 2 }], ...CHECKOUT } }, { variants, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(r.status, 201);
  assert.equal(r.json.total, 3 * 95000 + 12000);
  assert.deepEqual(xendit.calls[0].body.items.map((i) => i.quantity), [3, 1]); // 3 of the variant, then the shipping line
});

test('a variant that cannot be oversold is refused when the stock is short; one that can, is not', async () => {
  const xendit = fakeXendit();
  const stocked = async (ids) => ids.map((id) => ({ ...CATALOG[id], inventoryPolicy: id === V1 ? 'DENY' : 'CONTINUE', inventoryQuantity: 1 }));
  const short = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: V1, quantity: 2 }], ...CHECKOUT } }, { variants: stocked, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(short.status, 422);
  assert.match(short.json.error, /stok.*tinggal 1/);
  const open = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: V2, quantity: 5 }], ...CHECKOUT } }, { variants: stocked, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(open.status, 201);
});

test('Xendit down or refusing: a clear 502, no half-made payment, and the key never leaks', async () => {
  const refusing = async () => ({ ok: false, status: 401, json: async () => ({ error_code: 'INVALID_API_KEY', message: 'Invalid API key' }) });
  const r = await call(paymentLink, { headers: KEY, body: order() }, { variants, shipping, fetchImpl: refusing });
  assert.equal(r.status, 502);
  assert.equal(r.json.ok, false);
  assert.ok(!r.body.includes('xnd_development'));
});

test('an unconfigured server says so instead of pretending', async () => {
  const saved = process.env.XENDIT_SECRET_KEY;
  delete process.env.XENDIT_SECRET_KEY;
  try {
    const r = await call(paymentLink, { headers: KEY, body: order() }, { variants, shipping, fetchImpl: fakeXendit().fetchImpl });
    assert.equal(r.status, 503);
    assert.match(r.json.error, /XENDIT_SECRET_KEY/);
  } finally { process.env.XENDIT_SECRET_KEY = saved; }
});

/** A payment made and ready to be paid, plus the callback Xendit would send for it. */
async function pending() {
  const xendit = fakeXendit();
  const made = (await call(paymentLink, { headers: KEY, body: order() }, { variants, shipping, fetchImpl: xendit.fetchImpl })).json;
  const invoice = [...xendit.invoices.values()].at(-1);
  const callback = (extra = {}) => ({ id: invoice.id, external_id: made.ref, status: 'PAID', paid_at: '2026-12-19T10:00:00.000Z', amount: made.total, ...extra });
  const hook = (payload, token = 'token-callback-uji') => call(xenditWebhook, { url: '/api/webhook/xendit', headers: { 'x-callback-token': token, 'content-type': 'application/json' }, body: payload }, { fetchImpl: xendit.fetchImpl });
  const status = async () => (await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${made.ref}`, headers: KEY }, {})).json;
  return { xendit, made, invoice, callback, hook, status };
}

test('webhook: a callback with the wrong token is refused and changes nothing', async () => {
  const p = await pending();
  p.invoice.status = 'PAID';
  assert.equal((await p.hook(p.callback(), 'bukan-token')).status, 401);
  assert.equal((await p.hook(p.callback(), '')).status, 401);
  assert.equal((await p.status()).status, 'PENDING');
});

test('webhook: PAID flips the payment to paid, and the status endpoint says so', async () => {
  const p = await pending();
  assert.equal((await p.status()).paid, false);
  p.invoice.status = 'PAID';
  const r = await p.hook(p.callback());
  assert.equal(r.status, 200);
  const s = await p.status();
  assert.equal(s.status, 'PAID');
  assert.equal(s.paid, true);
  assert.equal(s.paid_at, '2026-12-19T10:00:00.000Z');
  assert.equal(s.total, 247000);
});

test('webhook: a forged "PAID" is not believed - Xendit is asked, and still says pending', async () => {
  const p = await pending();
  // The token is right but Xendit's own record says unpaid (a replayed or hand-made body).
  const r = await p.hook(p.callback({ status: 'PAID' }));
  assert.equal(r.status, 200);
  assert.equal((await p.status()).paid, false);
});

test('webhook: the same callback twice is harmless, and a late EXPIRED never undoes a payment', async () => {
  const p = await pending();
  p.invoice.status = 'PAID';
  assert.equal((await p.hook(p.callback())).status, 200);
  assert.equal((await p.hook(p.callback())).status, 200);
  p.invoice.status = 'EXPIRED';
  assert.equal((await p.hook(p.callback({ status: 'EXPIRED' }))).status, 200);
  assert.equal((await p.status()).status, 'PAID');
});

test('webhook: EXPIRED marks an unpaid payment expired; a callback for a payment we never made is acknowledged but ignored', async () => {
  const p = await pending();
  p.invoice.status = 'EXPIRED';
  await p.hook(p.callback({ status: 'EXPIRED' }));
  const s = await p.status();
  assert.equal(s.status, 'EXPIRED');
  assert.equal(s.paid, false);

  const stranger = await p.hook({ id: 'inv-zzz', external_id: 'TLG-TIDAK-ADA', status: 'PAID' });
  assert.equal(stranger.status, 200);
});

test('status: needs the key, and an unknown reference is a 404', async () => {
  assert.equal((await call(paymentLink, { method: 'GET', url: '/api/payment-link?ref=TLG-TIDAK-ADA', headers: {} }, {})).status, 401);
  assert.equal((await call(paymentLink, { method: 'GET', url: '/api/payment-link?ref=TLG-TIDAK-ADA', headers: KEY }, {})).status, 404);
  assert.equal((await call(paymentLink, { method: 'GET', url: '/api/payment-link', headers: KEY }, {})).status, 400);
  assert.equal((await call(paymentLink, { method: 'PUT', headers: KEY }, {})).status, 405);
});

test('the AI agent can name a product by its catalog key instead of a Shopify id; an unknown key is refused by name', async () => {
  const xendit = fakeXendit();
  const oil30 = 'gid://shopify/ProductVariant/44527091318972';
  const seen = [];
  const lookup = async (ids) => { seen.push(...ids); return ids.map(() => ({ id: oil30, title: '30 ml', price: '189000.00', product: { title: 'Moringa Oil', status: 'ACTIVE' } })); };
  const ok = await call(paymentLink, { headers: KEY, body: { items: [{ key: 'oil_30', quantity: 2 }], ...CHECKOUT } }, { variants: lookup, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(ok.status, 201);
  assert.deepEqual(seen, [oil30]);
  assert.equal(ok.json.total, 390000);

  const bad = await call(paymentLink, { headers: KEY, body: { items: [{ key: 'tidak_ada', quantity: 1 }], ...CHECKOUT } }, { variants: lookup, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /tidak_ada/);
  assert.equal(xendit.calls.length, 1, 'only the good basket reached Xendit');
});


test('the order data a checkout needs is required, cleaned, and kept with the payment', async () => {
  const xendit = fakeXendit();
  const deps = { variants, shipping, fetchImpl: xendit.fetchImpl };
  const ok = await call(paymentLink, { headers: KEY, body: order({ voucher_code: 'hemat10', discount: 5000, note: 'kirim pagi' }) }, deps);
  assert.equal(ok.status, 201);
  // 2 x 95000 + 45000 + shipping 12000 (Shopify's) - discount 5000
  assert.equal(ok.json.total, 242000);
  assert.equal(xendit.calls[0].body.amount, 242000);
  const stored = (await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${ok.json.ref}`, headers: KEY })).json;
  assert.equal(stored.customer.phone, '6281234567890'); // 08.. and punctuation become 62...
  assert.equal(stored.shipping_address.city, 'Bandung');
  assert.equal(stored.shipping_address.country, 'ID');
  assert.deepEqual(stored.shipping, { method: 'regular', rate_handle: 'shopify-Domestic-Shipping-12000.00', title: 'Domestic Shipping', cost: 12000 });
  assert.equal(stored.voucher_code, 'HEMAT10');
  assert.equal(stored.discount, 5000);
  assert.equal(stored.note, 'kirim pagi');
});

test('a checkout missing what an order needs is refused with the field named', async () => {
  const xendit = fakeXendit();
  const deps = { variants, shipping, fetchImpl: xendit.fetchImpl };
  const without = (path, value) => {
    const body = structuredClone(order());
    const [a, b] = path.split('.');
    if (b) { if (value === undefined) delete body[a][b]; else body[a][b] = value; } else if (value === undefined) delete body[a]; else body[a] = value;
    return body;
  };
  for (const [path, value] of [
    ['customer.name'], ['customer.phone'], ['customer.phone', '123'], ['shipping_address'], ['shipping_address.address1'],
    ['shipping_address.city'], ['shipping_address.province'], ['shipping_address.zip'], ['shipping_address.zip', '12'],
    ['shipping', { method: 'teleport' }], ['discount', 99999999], ['discount', -5],
  ]) {
    const r = await call(paymentLink, { headers: KEY, body: without(path, value) }, deps);
    assert.equal(r.status, 400, `${path}=${value} should be 400, got ${r.status}`);
    assert.match(r.json.error, new RegExp(path.split('.').pop()), path);
  }
  assert.equal(xendit.calls.length, 0, 'nothing reaches Xendit when the checkout is incomplete');
});

test('shipping is what Shopify quotes for the address, never what the caller says', async () => {
  const xendit = fakeXendit();
  const seen = [];
  const quoting = async (input) => { seen.push(input); return SHIPPING; };
  const r = await call(paymentLink, { headers: KEY, body: order({ shipping: { cost: 1 } }) }, { variants, shipping: quoting, fetchImpl: xendit.fetchImpl });
  assert.equal(r.status, 201);
  assert.equal(r.json.total, 2 * 95000 + 45000 + 12000, 'a caller-sent cost is ignored');
  assert.equal(seen[0].address.city, 'Bandung');
  assert.equal(seen[0].address.zip, '40132');
  assert.deepEqual(seen[0].lines.map((l) => [l.variantId, l.quantity]), [[V1, 2], [V2, 1]]);
});

test('the cheapest rate wins unless a rate is named; free shipping is a rate of 0; no rate means no link', async () => {
  const xendit = fakeXendit();
  const rates = [
    { handle: 'berbayar', title: 'Domestic Shipping', amount: 25000 },
    { handle: 'gratis', title: 'Domestic Shipping (gratis)', amount: 0 },
  ];
  const deps = (list) => ({ variants, shipping: async () => list, fetchImpl: xendit.fetchImpl });
  const cheapest = await call(paymentLink, { headers: KEY, body: order() }, deps(rates));
  assert.equal(cheapest.json.total, 235000);
  const named = await call(paymentLink, { headers: KEY, body: order({ shipping: { rate_handle: 'berbayar' } }) }, deps(rates));
  assert.equal(named.json.total, 260000);
  const unknown = await call(paymentLink, { headers: KEY, body: order({ shipping: { rate_handle: 'tidak-ada' } }) }, deps(rates));
  assert.equal(unknown.status, 422);
  assert.match(unknown.json.error, /berbayar/, 'the refusal lists the rates that do exist');
  const none = await call(paymentLink, { headers: KEY, body: order() }, deps([]));
  assert.equal(none.status, 422);
  assert.match(none.json.error, /pengiriman/);
});

test('instant and same_day are kept as the buyer\'s delivery preference', async () => {
  const xendit = fakeXendit();
  const r = await call(paymentLink, { headers: KEY, body: order({ shipping: { method: 'same_day' } }) }, { variants, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(r.status, 201);
  const stored = (await call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${r.json.ref}`, headers: KEY })).json;
  assert.equal(stored.shipping.method, 'same_day');
});

const { default: checkoutQuote } = await import('../api/checkout-quote.js');
const { fetchShippingRates } = await import('../src/payments/shipping.js');

test('checkout-quote: the address in, everything the customer has to pay out - no Xendit involved', async () => {
  const xendit = fakeXendit();
  const body = { items: [{ variant_id: V1, quantity: 2 }, { variant_id: V2, quantity: 1 }], shipping_address: { city: 'Bandung', province: 'Jawa Barat', zip: '40132' }, discount: 5000 };
  const r = await call(checkoutQuote, { headers: KEY, body }, { variants, shipping, fetchImpl: xendit.fetchImpl });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.items, [
    { name: 'Capsules Moringa - 100 gr', quantity: 2, price: 95000, line_total: 190000 },
    { name: 'Teh Moringa', quantity: 1, price: 45000, line_total: 45000 },
  ]);
  assert.equal(r.json.subtotal, 235000);
  assert.equal(r.json.shipping.cost, 12000);
  assert.equal(r.json.shipping.title, 'Domestic Shipping');
  assert.equal(r.json.discount, 5000);
  assert.equal(r.json.total_payable, 242000);
  assert.equal(r.json.shipping_options.length, 1);
  assert.match(r.json.summary, /Rp ?242\.000/);
  assert.equal(xendit.calls.length, 0, 'a quote never creates an invoice');
});

test('checkout-quote: needs the key, a basket and enough of an address to price shipping', async () => {
  const deps = { variants, shipping };
  const items = [{ variant_id: V1, quantity: 1 }];
  const address = { city: 'Bandung', province: 'Jawa Barat', zip: '40132' };
  assert.equal((await call(checkoutQuote, { headers: {}, body: { items, shipping_address: address } }, deps)).status, 401);
  assert.equal((await call(checkoutQuote, { headers: KEY, method: 'GET' }, deps)).status, 405);
  assert.equal((await call(checkoutQuote, { headers: KEY, body: { items: [], shipping_address: address } }, deps)).status, 400);
  assert.equal((await call(checkoutQuote, { headers: KEY, body: { items } }, deps)).status, 400);
  for (const missing of ['city', 'province', 'zip']) {
    const r = await call(checkoutQuote, { headers: KEY, body: { items, shipping_address: { ...address, [missing]: '' } } }, deps);
    assert.equal(r.status, 400, missing);
    assert.match(r.json.error, new RegExp(missing));
  }
  const none = await call(checkoutQuote, { headers: KEY, body: { items, shipping_address: address } }, { variants, shipping: async () => [] });
  assert.equal(none.status, 422);
});

test('Shopify shipping: asks draftOrderCalculate with the variants and the address, reads the rates back', async () => {
  const calls = [];
  const graphql = async (query, variables) => {
    calls.push({ query, variables });
    return { draftOrderCalculate: { calculatedDraftOrder: { availableShippingRates: [
      { handle: 'a', title: 'Domestic Shipping', price: { amount: '25000.0', currencyCode: 'IDR' } },
      { handle: 'b', title: 'Domestic Shipping (gratis)', price: { amount: '0.0', currencyCode: 'IDR' } },
    ] }, userErrors: [] } };
  };
  const rates = await fetchShippingRates({
    lines: [{ variantId: V1, quantity: 2 }],
    address: { name: 'Budi Santoso', phone: '6281234567890', address1: 'Jl. Melati 5', address2: '', city: 'Bandung', province: 'Jawa Barat', zip: '40132', country: 'ID' },
  }, { graphql });
  assert.deepEqual(rates, [{ handle: 'a', title: 'Domestic Shipping', amount: 25000 }, { handle: 'b', title: 'Domestic Shipping (gratis)', amount: 0 }]);
  assert.match(calls[0].query, /draftOrderCalculate/);
  assert.deepEqual(calls[0].variables.input.lineItems, [{ variantId: V1, quantity: 2 }]);
  assert.equal(calls[0].variables.input.shippingAddress.countryCode, 'ID');
  assert.equal(calls[0].variables.input.shippingAddress.zip, '40132');
  assert.equal(calls[0].variables.input.shippingAddress.province, 'Jawa Barat');

  const refused = async () => ({ draftOrderCalculate: { calculatedDraftOrder: null, userErrors: [{ field: ['shippingAddress'], message: 'Province is invalid' }] } });
  await assert.rejects(() => fetchShippingRates({ lines: [{ variantId: V1, quantity: 1 }], address: { city: 'X', province: 'Y', zip: '12345', country: 'ID' } }, { graphql: refused }), /Province is invalid/);
});
