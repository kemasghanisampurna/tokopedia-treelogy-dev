import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * Typing in a sale saves it to the orders table and nothing else: no bookkeeping
 * service is asked, there is no ledger and no queue. Finance reads the table itself.
 *
 * The orders table is reached through a stubbed fetch, so the only network a save may
 * make is to the (fake) database host - which is asserted.
 */

process.env.SUPABASE_TEST_LIVE = '1';
process.env.SUPABASE_URL = 'https://db.test';
process.env.SUPABASE_SECRET_KEY = 'k';

const { handleWrite, afterWrite } = await import('../api/dashboard.js');

const owner = { id: 'owner', role: 'owner', status: 'active', name: 'Kemas', email: 'k@treelogy.com' };

const sale = (over = {}) => new URLSearchParams({
  csrf: 'x', action: 'manual_invoice', view: 'manual', source: 'DP', code: 'DP-261002-00001AB',
  date: '2026-10-02', buyer: 'Rahtika', buyerPhone: '081234567890', shipTo: 'Jl. Mawar 1',
  carrier: '', note: 'titip', shipping: '25000', total: '1170000',
  sku: 'OMC-270-001', qty: '1', unitPrice: '1145000', unitDiscount: '0', discountMode: 'rp',
  ...over,
});

/** A database that answers every read with no rows and every write with success. */
const withDatabase = async (existing, run) => {
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method ?? 'GET', body: init.body });
    const rows = u.includes('/rest/v1/orders') && (init.method ?? 'GET') === 'GET' ? existing : [];
    const body = u.includes('/rpc/ingest_orders') ? '1' : JSON.stringify(rows);
    return new Response(body, { status: 200, headers: { 'content-type': 'application/json', 'content-range': `0-0/${rows.length}` } });
  };
  try { return await run(calls); } finally { globalThis.fetch = realFetch; }
};

test('a manual sale is saved to the orders table, and nothing else is asked', async () => {
  await withDatabase([], async (calls) => {
    const outcome = await handleWrite(sale(), '127.0.0.1', owner, 'tok');

    assert.equal(outcome.view, 'orders');
    assert.notEqual(outcome.kind, 'error');
    assert.match(outcome.message, /DP-261002-00001AB saved for Rp1\.170\.000/);
    assert.equal(outcome.audit.menu, 'manual');
    assert.equal(outcome.audit.verb, 'add');

    const writes = calls.filter((c) => c.url.includes('/rpc/ingest_orders'));
    assert.equal(writes.length, 1, 'exactly one write to the orders table');
    const saved = JSON.parse(writes[0].body).p_orders[0];
    assert.equal(saved.id, 'DP-261002-00001AB');
    assert.equal(saved.channel, 'manual');
    assert.equal(saved.total, 1170000);

    for (const call of calls) {
      assert.ok(!/mekari|jurnal/i.test(call.url), `a call went to ${call.url}`);
    }
  });
});

test('a total that disagrees with the lines is refused before anything is written', async () => {
  await withDatabase([], async (calls) => {
    await assert.rejects(
      () => handleWrite(sale({ total: '1000' }), '127.0.0.1', owner, 'tok'),
      /total on screen \(1000\) does not match the recalculated total \(1170000\)/,
    );
    assert.equal(calls.filter((c) => c.url.includes('/rpc/ingest_orders')).length, 0);
  });
});

test('a code already in the orders table is refused', async () => {
  const taken = [{ payload: { channel: 'manual', id: 'DP-261002-00001AB' } }];
  await withDatabase(taken, async (calls) => {
    await assert.rejects(
      () => handleWrite(sale(), '127.0.0.1', owner, 'tok'),
      /already used by another transaction/,
    );
    assert.equal(calls.filter((c) => c.url.includes('/rpc/ingest_orders')).length, 0);
  });
});

test('after saving, the operator lands on the orders list with a celebration', async () => {
  await withDatabase([], async () => {
    const outcome = await handleWrite(sale(), '127.0.0.1', owner, 'tok');
    const location = afterWrite(outcome, sale({ back: '?view=manual' }));
    assert.match(location, /view=orders/);
    assert.match(location, /done=DP-261002-00001AB\+saved/);
    assert.match(location, /yay=Saved/);
  });
});

test('the old ledger address sends bookmarks to the manual form', async () => {
  const { default: handler } = await import('../api/dashboard.js');
  const { issueSession, sessionCookie } = await import('../src/dashboard-auth.js');
  process.env.DASHBOARD_EMAIL ??= 'owner@treelogy.com';
  process.env.DASHBOARD_PASSWORD ??= 'a-long-test-password';
  process.env.DASHBOARD_TOKEN ??= 'test-token-0123456789abcdef';
  const token = issueSession({ id: 'owner', role: 'owner', status: 'active', name: 'Kemas', email: 'k@treelogy.com' });
  const cookie = sessionCookie(token).split(';')[0];

  const visit = async (query) => {
    const res = { headers: {}, statusCode: 0, setHeader(k, v) { this.headers[k.toLowerCase()] = v; }, getHeader(k) { return this.headers[k.toLowerCase()]; }, end() {}, write() {} };
    await handler({ method: 'GET', url: `/api/dashboard?${query}`, headers: { cookie, host: 'x.test' }, socket: {} }, res);
    return res;
  };

  for (const [old, wanted] of [
    ['view=jurnal&add=1&source=CS', 'view=manual&source=CS'],
    ['view=jurnal', 'view=manual'],
  ]) {
    const res = await visit(old);
    assert.equal(res.statusCode, 303, old);
    assert.equal(res.headers.location, `?${wanted}`);
  }
});
