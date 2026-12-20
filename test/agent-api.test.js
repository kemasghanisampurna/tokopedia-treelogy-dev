import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { serveAgent, AgentFailure, FAILURES, classify, resetOutcomes, outcomeStreak } from '../src/agent-api.js';
import { withDeadline, remaining } from '../src/deadline.js';
import { shopifyGraphql } from '../src/shopify/client.js';
import { BasketError } from '../src/payments/checkout.js';
import { LookupError } from '../src/order-status.js';
import { XenditError } from '../src/payments/xendit.js';
import { KlikResiError } from '../src/shipments/klikresi.js';

/**
 * The bot must never see a failure it could mistake for "something broke": whatever goes wrong,
 * the answer has the same shape, says whether to try again, what to do next and what is safe to
 * tell the buyer - and every call leaves one log line that ties a chat to a server event.
 */

const KEY = 'k'.repeat(24);
const fakeRes = () => ({ statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, end(t) { this.text = t; } });
const fakeReq = ({ method = 'POST', body, headers = { 'x-api-key': KEY } } = {}) =>
  Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, url: '/api/x', headers: { host: 'h', ...headers } });

const call = async (run, { budgetMs = 500, ...req } = {}, extra = {}) => {
  process.env.PAYMENT_API_KEY = KEY;
  const res = fakeRes();
  const logs = [];
  await serveAgent({ req: fakeReq(req), res, endpoint: 'test', methods: ['POST'], budgetMs, log: (l) => logs.push(l), run, ...extra });
  return { status: res.statusCode, body: JSON.parse(res.text), headers: res.headers, logs };
};

test.beforeEach(() => { resetOutcomes(); });

test('every answer carries a request id, in the body and in a header', async () => {
  const ok = await call(async () => ({ body: { ok: true, value: 1 } }));
  assert.match(ok.body.request_id, /^rq_[0-9a-f]{8}$/);
  assert.equal(ok.headers['x-request-id'], ok.body.request_id);
  const bad = await call(async () => { throw new AgentFailure('not_found', 'x'); });
  assert.equal(bad.headers['x-request-id'], bad.body.request_id);
});

test('a failure the bot can act on is a 200 with the same shape, whatever went wrong', async () => {
  const causes = [
    new BasketError('stok variant 1 (X) tinggal 0, diminta 2', 422),
    new BasketError('alamat tidak bisa dihitung ongkirnya: x', 422),
    new BasketError('body harus JSON yang valid'),
    new LookupError('kirim order_id'),
    new XenditError('timeout', { status: 0 }),
    new KlikResiError('HTTP 500', { status: 500 }),
    new Error('totally unexpected'),
    new AgentFailure('not_found', 'pembayaran tidak ditemukan'),
  ];
  for (const cause of causes) {
    const out = await call(async () => { throw cause; });
    assert.equal(out.status, 200, cause.message);
    assert.equal(out.body.ok, false);
    for (const field of ['request_id', 'error_code', 'retryable', 'next_step', 'customer_message', 'error']) assert.ok(field in out.body, `${field} missing for ${cause.message}`);
    assert.equal(typeof out.body.retryable, 'boolean');
    assert.ok(Object.hasOwn(FAILURES, out.body.error_code), out.body.error_code);
  }
});

test('failures are sorted into the codes the bot can reason about', () => {
  assert.equal(classify(new BasketError('stok variant 1 (X) tinggal 0', 422)).code, 'out_of_stock');
  assert.equal(classify(new BasketError('alamat tidak bisa dihitung ongkirnya: x', 422)).code, 'address_rejected');
  assert.equal(classify(new BasketError('tidak ada layanan pengiriman ke alamat ini', 422)).code, 'address_rejected');
  assert.equal(classify(new BasketError('variant 9 tidak ditemukan di Shopify', 422)).code, 'product_unavailable');
  assert.equal(classify(new BasketError('discount melebihi', 400)).code, 'bad_request');
  assert.equal(classify(new LookupError('x')).code, 'bad_request');
  assert.equal(classify(new XenditError('refused', { status: 400 })).code, 'payment_rejected');
  assert.equal(classify(new XenditError('down', { status: 503 })).code, 'upstream_unavailable');
  assert.equal(classify(new XenditError('rate', { status: 429 })).code, 'upstream_unavailable');
  assert.equal(classify(new KlikResiError('x', { status: 0 })).code, 'upstream_unavailable');
  assert.equal(classify(Object.assign(new Error('x'), { name: 'ShopifyError' })).code, 'upstream_unavailable');
  assert.equal(classify(Object.assign(new Error('x'), { timeout: true })).code, 'timeout');
  assert.equal(classify(new Error('boom')).code, 'internal_error');
});

test('only what can be retried says so, and every code has words that are safe to say to a buyer', () => {
  for (const code of ['upstream_unavailable', 'timeout', 'internal_error', 'in_progress']) assert.equal(FAILURES[code].retryable, true, code);
  for (const code of ['bad_request', 'address_rejected', 'out_of_stock', 'not_found', 'idempotency_conflict']) assert.equal(FAILURES[code].retryable, false, code);
  for (const [code, f] of Object.entries(FAILURES)) {
    assert.ok(f.customer_message.length > 10, code);
    assert.ok(!/error|kendala|gangguan|sistem|gagal|teknis/i.test(f.customer_message), `${code}: "${f.customer_message}" tells the buyer something broke`);
  }
});

test('the customer wording for an address problem asks for the province and postcode', () => {
  assert.match(FAILURES.address_rejected.customer_message, /provinsi dan kode pos/);
});

test('the answer never carries a stack, a vendor message or a secret', async () => {
  const out = await call(async () => { throw new Error('connect ECONNREFUSED 10.0.0.1 token=shpat_secret'); });
  const text = JSON.stringify(out.body);
  assert.ok(!text.includes('shpat_secret') && !text.includes('ECONNREFUSED') && !/at \w+ \(/.test(text));
});

test('auth and method keep their honest codes', async () => {
  assert.equal((await call(async () => ({ body: {} }), { headers: {} })).status, 401);
  assert.equal((await call(async () => ({ body: {} }), { headers: { 'x-api-key': 'wrong' } })).status, 401);
  assert.equal((await call(async () => ({ body: {} }), { method: 'GET' })).status, 405);
  const denied = await call(async () => ({ body: {} }), { headers: {} });
  assert.equal(denied.body.error_code, 'unauthorized');
  assert.ok(denied.body.request_id);
});

test('a call that outlasts its budget is answered, not left hanging until Qontak gives up', async () => {
  const started = Date.now();
  const out = await call(() => new Promise(() => {}), { budgetMs: 150 });
  assert.ok(Date.now() - started < 1_000);
  assert.equal(out.status, 200);
  assert.equal(out.body.error_code, 'timeout');
  assert.equal(out.body.retryable, true);
});

test('the work knows how much of the budget is left, so it stops retrying in time', async () => {
  let seen = null;
  await call(async () => { seen = remaining(); return { body: { ok: true } }; }, { budgetMs: 800 });
  assert.ok(seen > 0 && seen <= 800);
  assert.equal(remaining(), Infinity, 'outside a request there is no budget');
});

test('Shopify is not retried past the budget: a slow Shopify costs the budget, not minutes', async () => {
  const realFetch = globalThis.fetch;
  let tries = 0;
  globalThis.fetch = async () => { tries += 1; throw new Error('offline'); };
  const started = Date.now();
  try {
    await assert.rejects(withDeadline(300, () => shopifyGraphql('{ shop { name } }', {}, { domain: 'x.myshopify.com', token: 't', apiVersion: '2026-07' })), /batas waktu/i);
  } finally { globalThis.fetch = realFetch; }
  assert.ok(Date.now() - started < 1_500, `took ${Date.now() - started}ms`);
  assert.ok(tries >= 1 && tries <= 2, `tried ${tries} times`);
});

test('every call leaves one log line, without anything that identifies the buyer', async () => {
  const out = await call(async (ctx) => { ctx.note({ items: 2, city: 'Bandung' }); return { body: { ok: true } }; }, { body: { customer: { name: 'Dhini', phone: '0812' } } });
  assert.equal(out.logs.length, 1);
  const line = out.logs[0];
  assert.equal(line.request_id, out.body.request_id);
  assert.deepEqual([line.endpoint, line.method, line.http, line.ok], ['test', 'POST', 200, true]);
  assert.equal(typeof line.ms, 'number');
  assert.deepEqual(line.items, 2);
  assert.ok(!JSON.stringify(line).includes('Dhini') && !JSON.stringify(line).includes('0812'));
  const failed = await call(async () => { throw new BasketError('x', 422); });
  assert.equal(failed.logs[0].ok, false);
  assert.equal(failed.logs[0].error_code, 'order_rejected');
});

test('the failure test mode forces any failure, but only for a caller who has the key', async () => {
  const run = async () => ({ body: { ok: true } });
  for (const code of Object.keys(FAILURES)) {
    const out = await call(run, { headers: { 'x-api-key': KEY, 'x-agent-test-fail': code } });
    assert.equal(out.body.error_code, code, code);
    assert.equal(out.body.simulated, true);
  }
  const slow = await call(run, { headers: { 'x-api-key': KEY, 'x-agent-test-fail': 'slow' }, budgetMs: 100 });
  assert.equal(slow.body.error_code, 'timeout');
  const crash = await call(run, { headers: { 'x-api-key': KEY, 'x-agent-test-fail': 'crash' } });
  assert.equal(crash.body.error_code, 'internal_error');
  assert.equal((await call(run, { headers: { 'x-api-key': 'wrong', 'x-agent-test-fail': 'timeout' } })).status, 401);
  assert.equal((await call(run, { headers: { 'x-api-key': KEY, 'x-agent-test-fail': 'nonsense' } })).body.ok, true, 'an unknown value is ignored');
});

test('three upstream failures in a row raise one alert, and a success clears the streak', async () => {
  const alerts = [];
  const extra = { alert: (text) => alerts.push(text) };
  const fail = () => call(async () => { throw new XenditError('down', { status: 503 }); }, {}, extra);
  await fail(); await fail();
  assert.equal(alerts.length, 0);
  await fail();
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /test/);
  await fail(); await fail();
  assert.equal(alerts.length, 1, 'one alert per spell, not one per failure');
  await call(async () => ({ body: { ok: true } }), {}, extra);
  assert.equal(outcomeStreak(), 0);
});

test('a buyer\'s own mistakes and simulated failures never count towards an alert', async () => {
  const alerts = [];
  const extra = { alert: (t) => alerts.push(t) };
  for (let i = 0; i < 5; i += 1) await call(async () => { throw new BasketError('x', 400); }, {}, extra);
  for (let i = 0; i < 5; i += 1) await call(async () => ({ body: {} }), { headers: { 'x-api-key': KEY, 'x-agent-test-fail': 'timeout' } }, extra);
  assert.equal(alerts.length, 0);
});

test('the AI Agent menu carries the failure rules, the codes and the way to test one', async () => {
  const { renderAgent } = await import('../src/pages/agent.js');
  const { loadAgentConfig } = await import('../src/agent/config-store.js');
  const html = renderAgent({
    catalog: { status: 503, body: {}, warnings: [] }, meta: await loadAgentConfig(), endpoint: 'https://api.example/api/catalog', keyed: true, keys: [],
    today: '2026-12-20', user: { id: 'o', email: 'o@x.id', name: 'O', role: 'owner', status: 'active' }, csrf: 'c', flash: null,
    range: { preset: '7d', from: '2026-12-14', to: '2026-12-20', label: '7 hari', clamped: false }, errors: {}, shopeeShop: null, generatedAt: Date.now(),
  });
  assert.match(html, /id="ag-h-fail"/);
  assert.match(html, /human_handover/);
  assert.match(html, /idempotency_key/);
  assert.match(html, /x-agent-test-fail: upstream_unavailable/);
  for (const code of Object.keys(FAILURES)) assert.ok(html.includes(code.split('_')[0]), code);
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(body);
});
