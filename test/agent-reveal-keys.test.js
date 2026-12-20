import test from 'node:test';
import assert from 'node:assert/strict';
import { revealKeys, keyStatus, KEYS } from '../src/agent/reveal-keys.js';

/**
 * "Show key" on the AI Agent menu. The keys are the passwords of the money endpoints, so
 * the page never carries them: it shows only whether each is set, and a reveal costs the
 * signed-in person their own password again, from an admin, with the attempts counted and
 * the fact (never the value) written to the activity log.
 */

const ENV = { PAYMENT_API_KEY: 'pay-secret-0123456789abcdef', CATALOG_API_KEY: 'cat-secret-0123456789abcdef' };
const ADMIN = { id: 'u1', email: 'admin@treelogy.com', name: 'Ana', role: 'admin', status: 'active' };

/** Fakes at the boundaries only: password check, attempt counter, activity log. */
const world = ({ goodPassword = 'right-password', env = ENV } = {}) => {
  const log = [];
  let count = 0; let lockedUntil = 0;
  return {
    log,
    deps: {
      env,
      verify: async (email, password) => (password === goodPassword && email === ADMIN.email ? ADMIN : null),
      attempts: async () => ({ count, lockedUntil }),
      fail: async () => { count += 1; if (count >= 5) lockedUntil = Math.floor(Date.now() / 1000) + 900; return { count, lockedUntil }; },
      clear: async () => { count = 0; lockedUntil = 0; },
      record: async (entry) => { log.push(entry); },
    },
  };
};

test('the page-side status says which keys are set and never carries a value', () => {
  const status = keyStatus(ENV);
  assert.deepEqual(status.map((k) => [k.id, k.set]), [['payment', true], ['catalog', true]]);
  assert.ok(!JSON.stringify(status).includes('secret'));
  assert.deepEqual(keyStatus({}).map((k) => k.set), [false, false]);
});

test('the right password reveals the configured keys', async () => {
  const { deps } = world();
  const out = await revealKeys({ user: ADMIN, password: 'right-password', ip: '1.2.3.4' }, deps);
  assert.equal(out.ok, true);
  assert.deepEqual(out.keys.map((k) => [k.id, k.value]), [['payment', ENV.PAYMENT_API_KEY], ['catalog', ENV.CATALOG_API_KEY]]);
});

test('a key that is not configured is not invented', async () => {
  const { deps } = world({ env: { PAYMENT_API_KEY: ENV.PAYMENT_API_KEY } });
  const out = await revealKeys({ user: ADMIN, password: 'right-password', ip: 'x' }, deps);
  assert.deepEqual(out.keys.map((k) => k.id), ['payment']);
});

test('a wrong password reveals nothing and is counted', async () => {
  const { deps, log } = world();
  const out = await revealKeys({ user: ADMIN, password: 'nope', ip: 'x' }, deps);
  assert.equal(out.ok, false);
  assert.equal(out.status, 401);
  assert.equal(out.keys, undefined);
  assert.equal(log.at(-1).status, 'failed');
});

test('five wrong passwords lock it, and then even the right one is refused', async () => {
  const { deps } = world();
  for (let i = 0; i < 5; i += 1) await revealKeys({ user: ADMIN, password: 'nope', ip: 'x' }, deps);
  const out = await revealKeys({ user: ADMIN, password: 'right-password', ip: 'x' }, deps);
  assert.equal(out.ok, false);
  assert.equal(out.status, 429);
  assert.ok(out.retryIn > 0);
});

test('a success resets the count', async () => {
  const { deps } = world();
  for (let i = 0; i < 4; i += 1) await revealKeys({ user: ADMIN, password: 'nope', ip: 'x' }, deps);
  assert.equal((await revealKeys({ user: ADMIN, password: 'right-password', ip: 'x' }, deps)).ok, true);
  assert.equal((await revealKeys({ user: ADMIN, password: 'nope', ip: 'x' }, deps)).status, 401);
});

test('only people who manage users may ask, whatever password they type', async () => {
  for (const role of ['operator', 'viewer', 'factory', 'packer']) {
    const { deps } = world();
    const user = { ...ADMIN, role };
    const out = await revealKeys({ user, password: 'right-password', ip: 'x' }, deps);
    assert.equal(out.ok, false, role);
    assert.equal(out.status, 403, role);
  }
  const { deps } = world();
  assert.equal((await revealKeys({ user: { ...ADMIN, role: 'owner' }, password: 'right-password', ip: 'x' }, deps)).ok, true);
});

test('the password must be the asker\'s own, not another account\'s', async () => {
  const { deps } = world();
  deps.verify = async () => ({ ...ADMIN, id: 'someone-else' });
  const out = await revealKeys({ user: ADMIN, password: 'right-password', ip: 'x' }, deps);
  assert.equal(out.ok, false);
  assert.equal(out.status, 401);
});

test('the activity log records who looked, and never the key', async () => {
  const { deps, log } = world();
  await revealKeys({ user: ADMIN, password: 'right-password', ip: '9.9.9.9' }, deps);
  await revealKeys({ user: ADMIN, password: 'nope', ip: '9.9.9.9' }, deps);
  assert.equal(log.length, 2);
  assert.equal(log[0].menu, 'agent');
  assert.equal(log[0].actor.id, 'u1');
  assert.equal(log[0].ip, '9.9.9.9');
  assert.equal(log[0].status, 'ok');
  assert.ok(!JSON.stringify(log).includes('secret'));
});

test('an empty password is refused without touching the counter', async () => {
  const { deps } = world();
  const out = await revealKeys({ user: ADMIN, password: '', ip: 'x' }, deps);
  assert.equal(out.status, 400);
  assert.equal((await deps.attempts()).count, 0);
});

test('the catalogue of keys names where each one goes in Qontak', () => {
  assert.ok(KEYS.every((k) => k.env && k.label && k.header === 'x-api-key' && k.used));
});

// --- the page ---------------------------------------------------------------------------

import { renderAgent } from '../src/pages/agent.js';
import { loadAgentConfig } from '../src/agent/config-store.js';

const page = async (user, keys) => renderAgent({
  catalog: { status: 503, body: {}, warnings: [] }, meta: await loadAgentConfig(), endpoint: 'https://api.example/api/catalog', keyed: true,
  keys, today: '2026-12-20', user, csrf: 'csrf-1', flash: null,
  range: { preset: '7d', from: '2026-12-14', to: '2026-12-20', label: '7 hari', clamped: false }, errors: {}, shopeeShop: null, generatedAt: Date.now(),
});

test('the page shows the keys masked and carries no value, even with a key set', async () => {
  const html = await page(ADMIN, keyStatus(ENV));
  assert.ok(!html.includes('secret'), 'a key value is on the page');
  assert.match(html, /id="ag-key-open"/);
  assert.match(html, /data-key="payment"/);
  assert.match(html, /\/api\/checkout-quote/);
  for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(body);
});

test('a role that cannot show keys gets no button and no dialog, only the reason', async () => {
  const html = await page({ ...ADMIN, role: 'operator' }, keyStatus(ENV));
  assert.ok(!html.includes('id="ag-key-open"'));
  assert.ok(!html.includes('id="ag-pw"'));
  assert.match(html, /Only an admin can show keys/);
});

test('an unset key says so instead of offering to reveal nothing', async () => {
  const html = await page(ADMIN, keyStatus({}));
  assert.match(html, /PAYMENT_API_KEY<\/code> is empty on the server/);
  assert.ok(!html.includes('id="ag-key-open"'));
});
