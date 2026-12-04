import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sendTelegram, notifyCrash, escapeHtml, isTelegramConfigured, resetDedupe,
} from '../src/notify/telegram.js';

const config = { token: 'tok', chatId: '42' };
const capture = () => {
  const calls = [];
  const fetchImpl = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ ok: true }) }; };
  return { calls, fetchImpl };
};

test('an unconfigured bot is silence, never an error', async () => {
  assert.equal(isTelegramConfigured({ token: '', chatId: '' }), false);
  const result = await sendTelegram('x', { config: { token: 'tok', chatId: '' }, fetchImpl: async () => { throw new Error('tidak boleh dipanggil'); } });
  assert.equal(result.sent, false);
});

test('the message goes to the configured chat as HTML', async () => {
  resetDedupe();
  const { calls, fetchImpl } = capture();
  const result = await sendTelegram('<b>hai</b>', { config, fetchImpl, key: 'k1' });
  assert.equal(result.sent, true);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /bottok\/sendMessage$/);
  assert.equal(calls[0].body.chat_id, '42');
  assert.equal(calls[0].body.parse_mode, 'HTML');
});

test('the same failure is reported once an hour, not once a sweep', async () => {
  resetDedupe();
  const { calls, fetchImpl } = capture();
  await sendTelegram('a', { config, fetchImpl, key: 'sama' });
  const again = await sendTelegram('a', { config, fetchImpl, key: 'sama' });
  await sendTelegram('b', { config, fetchImpl, key: 'beda' });
  assert.equal(again.sent, false);
  assert.equal(calls.length, 2, 'dua kunci berbeda, dua pesan');
});

test('a Telegram error or outage is swallowed and reported back, never thrown', async () => {
  resetDedupe();
  const bad = await sendTelegram('x', { config, key: 'e1', fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ ok: false, description: 'chat not found' }) }) });
  assert.deepEqual(bad, { sent: false, reason: 'chat not found' });
  const down = await sendTelegram('x', { config, key: 'e2', fetchImpl: async () => { throw new Error('ECONNRESET'); } });
  assert.equal(down.sent, false);
});

test('user data is escaped so a product name cannot break the message', () => {
  assert.equal(escapeHtml('<b>&'), '&lt;b&gt;&amp;');
});

test('a crash is reported with its message', async () => {
  resetDedupe();
  const { calls, fetchImpl } = capture();
  await notifyCrash({ source: 's', error: new Error('kredensial belum diisi') }, { config, fetchImpl });
  assert.equal(calls.length, 1);
  assert.match(calls[0].body.text, /berhenti/);
  assert.match(calls[0].body.text, /kredensial belum diisi/);
});

test('the stock alert names only what will run out before a reorder can land', async () => {
  resetDedupe();
  const { notifyStockRisk } = await import('../src/notify/telegram.js');
  const { calls, fetchImpl } = capture();
  const forecast = {
    policy: { leadTimeDays: 21 },
    rows: [
      { sku: 'OMC-90-001', name: 'Moringa Capsules - 90 caps', urgency: 'critical',
        stock: { onHand: 3, daysOfCover: 0, stockoutDate: '2026-09-14', reorderQty: 325, horizonUsed: 30 },
        accuracy: { 30: { beatsNaive: false } }, onHand: 3 },
      { sku: 'OMP-45-001', name: 'Moringa Powder - 45 gram', urgency: 'ok', stock: {}, accuracy: {}, onHand: 95 },
    ],
  };
  const result = await notifyStockRisk(forecast, { config, fetchImpl });
  assert.equal(result.sent, true);
  const text = calls[0].body.text;
  assert.match(text, /OMC-90-001/);
  assert.match(text, /pesan <b>325<\/b>/);
  assert.match(text, /habis 2026-09-14/);
  // A model that never beat the naive still gets listed - it is still running out - but
  // ordering 325 on it deserves a second look.
  assert.match(text, /model tak lebih baik/);
  assert.ok(!text.includes('OMP-45-001'), 'yang aman tidak ikut diributkan');
});

test('nothing critical means no message at all', async () => {
  const { notifyStockRisk } = await import('../src/notify/telegram.js');
  const { calls, fetchImpl } = capture();
  const r = await notifyStockRisk({ policy: { leadTimeDays: 21 }, rows: [{ sku: 'A', urgency: 'ok' }] }, { config, fetchImpl });
  assert.equal(r.sent, false);
  assert.equal(calls.length, 0);
});

test('an alert that was not delivered is not treated as said', async () => {
  resetDedupe();
  const config = { token: 't', chatId: 'c' };
  const down = async () => ({ ok: false, status: 400, json: async () => ({ ok: false, description: 'chat not found' }) });
  const up = async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) });
  assert.deepEqual(await sendTelegram('x', { key: 'k', fetchImpl: down, config }), { sent: false, reason: 'chat not found' });
  assert.deepEqual(await sendTelegram('x', { key: 'k', fetchImpl: up, config }), { sent: true });
  assert.equal((await sendTelegram('x', { key: 'k', fetchImpl: up, config })).sent, false, 'delivered once, the hour is quiet');
});
