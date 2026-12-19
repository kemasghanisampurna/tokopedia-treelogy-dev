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
const order = (extra = {}) => ({ items: [{ variant_id: V1, quantity: 2 }, { variant_id: V2, quantity: 1 }], customer: { name: 'Budi', email: 'budi@example.test' }, ...extra });

test('variants and quantities in, a Xendit payment link out - priced from Shopify, never from the caller', async () => {
  const xendit = fakeXendit();
  const r = await call(paymentLink, { headers: KEY, body: order({ items: [{ variant_id: V1, quantity: 2, price: 1 }, { variant_id: V2, quantity: 1 }] }) }, { variants, fetchImpl: xendit.fetchImpl });

  assert.equal(r.status, 201);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.status, 'PENDING');
  assert.equal(r.json.payment_url, 'https://checkout.xendit.co/web/inv-1');
  assert.equal(r.json.total, 2 * 95000 + 45000);
  assert.match(r.json.ref, /^TLG-/);

  const sent = xendit.calls[0];
  assert.equal(sent.url, 'https://api.xendit.co/v2/invoices');
  assert.equal(sent.headers.Authorization, `Basic ${Buffer.from('xnd_development_rahasia_uji:').toString('base64')}`);
  assert.equal(sent.body.amount, 235000);
  assert.equal(sent.body.currency, 'IDR');
  assert.equal(sent.body.external_id, r.json.ref);
  assert.deepEqual(sent.body.items.map((i) => [i.name, i.quantity, i.price]), [['Capsules Moringa - 100 gr', 2, 95000], ['Teh Moringa', 1, 45000]]);
  assert.equal(sent.body.payer_email, 'budi@example.test');
});

test('no key, a wrong key, or a server with no key set: nobody gets a link', async () => {
  const xendit = fakeXendit();
  const deps = { variants, fetchImpl: xendit.fetchImpl };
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
  const deps = { variants, fetchImpl: xendit.fetchImpl };
  const bad = async (body) => call(paymentLink, { headers: KEY, body }, deps);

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
  const r = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: 111, quantity: 1 }, { variant_id: V1, quantity: 2 }] } }, { variants, fetchImpl: xendit.fetchImpl });
  assert.equal(r.status, 201);
  assert.equal(r.json.total, 3 * 95000);
  assert.deepEqual(xendit.calls[0].body.items.map((i) => i.quantity), [3]);
});

test('a variant that cannot be oversold is refused when the stock is short; one that can, is not', async () => {
  const xendit = fakeXendit();
  const stocked = async (ids) => ids.map((id) => ({ ...CATALOG[id], inventoryPolicy: id === V1 ? 'DENY' : 'CONTINUE', inventoryQuantity: 1 }));
  const short = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: V1, quantity: 2 }] } }, { variants: stocked, fetchImpl: xendit.fetchImpl });
  assert.equal(short.status, 422);
  assert.match(short.json.error, /stok.*tinggal 1/);
  const open = await call(paymentLink, { headers: KEY, body: { items: [{ variant_id: V2, quantity: 5 }] } }, { variants: stocked, fetchImpl: xendit.fetchImpl });
  assert.equal(open.status, 201);
});

test('Xendit down or refusing: a clear 502, no half-made payment, and the key never leaks', async () => {
  const refusing = async () => ({ ok: false, status: 401, json: async () => ({ error_code: 'INVALID_API_KEY', message: 'Invalid API key' }) });
  const r = await call(paymentLink, { headers: KEY, body: order() }, { variants, fetchImpl: refusing });
  assert.equal(r.status, 502);
  assert.equal(r.json.ok, false);
  assert.ok(!r.body.includes('xnd_development'));
});

test('an unconfigured server says so instead of pretending', async () => {
  const saved = process.env.XENDIT_SECRET_KEY;
  delete process.env.XENDIT_SECRET_KEY;
  try {
    const r = await call(paymentLink, { headers: KEY, body: order() }, { variants, fetchImpl: fakeXendit().fetchImpl });
    assert.equal(r.status, 503);
    assert.match(r.json.error, /XENDIT_SECRET_KEY/);
  } finally { process.env.XENDIT_SECRET_KEY = saved; }
});

/** A payment made and ready to be paid, plus the callback Xendit would send for it. */
async function pending() {
  const xendit = fakeXendit();
  const made = (await call(paymentLink, { headers: KEY, body: order() }, { variants, fetchImpl: xendit.fetchImpl })).json;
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
  assert.equal(s.total, 235000);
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
  const ok = await call(paymentLink, { headers: KEY, body: { items: [{ key: 'oil_30', quantity: 2 }] } }, { variants: lookup, fetchImpl: xendit.fetchImpl });
  assert.equal(ok.status, 201);
  assert.deepEqual(seen, [oil30]);
  assert.equal(ok.json.total, 378000);

  const bad = await call(paymentLink, { headers: KEY, body: { items: [{ key: 'tidak_ada', quantity: 1 }] } }, { variants: lookup, fetchImpl: xendit.fetchImpl });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /tidak_ada/);
  assert.equal(xendit.calls.length, 1, 'only the good basket reached Xendit');
});
