import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';

/**
 * The WhatsApp "payment received" template (docs/paid-notify.md), cases 1-26 of the guide.
 * Qontak, Xendit and Telegram are faked at their boundary; the store is the in-memory one the suite runs on.
 */

process.env.PAYMENT_API_KEY = 'kunci-pembayaran-uji-yang-cukup-panjang';
process.env.XENDIT_SECRET_KEY = 'xnd_development_rahasia_uji';
process.env.XENDIT_CALLBACK_TOKEN = 'token-callback-uji';
process.env.INTERNAL_API_KEY = 'kunci-internal-uji-yang-cukup-panjang';

const core = await import('../src/payments/paid-notify-core.js');
const { notifyPaid, resumeNotifications, dailySummary, previewNotify } = await import('../src/payments/paid-notify.js');
const { sendTemplate } = await import('../src/qontak.js');
const { default: xenditWebhook } = await import('../api/webhook/xendit.js');
const { default: paymentLink } = await import('../api/payment-link.js');
const { default: preview } = await import('../api/internal/paid-notify-preview.js');
const { readDoc, writeDoc, resetStore, closeStore } = await import('../src/store/index.js');

test.after(async () => { await closeStore(); });
test.beforeEach(async () => { await resetStore(); });

// --------------------------------------------------------------------------------------------- pickTemplate (1-10)

const wita = (text) => Date.parse(`${text}+08:00`); // a WITA wall-clock time
const pick = (text, env = {}) => core.pickTemplate(wita(text), env).template;
const TODAY = core.TEMPLATE_TODAY;
const NEXT = core.TEMPLATE_NEXT;

test('1-5: before the cutoff on a shipping day is "today"; the cutoff itself, evenings and Friday afternoon are "next"', () => {
  assert.equal(pick('2026-12-21T09:00:00'), TODAY);          // Monday
  assert.equal(pick('2026-12-21T14:59:59'), TODAY);
  assert.equal(pick('2026-12-21T15:00:00'), NEXT);           // exactly 15:00 is already late
  assert.equal(pick('2026-12-21T23:30:00'), NEXT);
  assert.equal(pick('2026-12-25T16:00:00'), NEXT);           // Friday
});

test('6-8: Saturday follows SHIP_DAYS (not a shipping day by default), Sunday is never one unless listed', () => {
  assert.equal(pick('2026-12-26T10:00:00'), NEXT);
  assert.equal(pick('2026-12-26T10:00:00', { SHIP_DAYS: '1,2,3,4,5,6' }), TODAY);
  assert.equal(pick('2026-12-27T08:00:00'), NEXT);
  assert.equal(pick('2026-12-27T08:00:00', { SHIP_DAYS: '0,1,2,3,4,5,6' }), TODAY, '0 is Sunday');
  assert.equal(pick('2026-12-27T08:00:00', { SHIP_DAYS: '7' }), TODAY, '7 is Sunday too');
});

test('9: a holiday on a working weekday is "next"; unreadable settings fall back to the defaults', () => {
  assert.equal(pick('2026-12-22T10:00:00', { SHIP_HOLIDAYS: '2026-12-22' }), NEXT);
  assert.equal(pick('2026-12-23T10:00:00', { SHIP_HOLIDAYS: '2026-12-22, bukan-tanggal' }), TODAY);
  assert.equal(pick('2026-12-21T14:00:00', { SHIP_CUTOFF_WITA: 'jam tiga', SHIP_DAYS: 'a,b' }), TODAY);
  assert.equal(pick('2026-12-21T16:30:00', { SHIP_CUTOFF_WITA: '17:00' }), TODAY, 'the cutoff is configurable');
});

test('10: the conversion from UTC is right - 06:59 UTC is 14:59 WITA, 07:00 UTC is 15:00 WITA', () => {
  assert.equal(core.pickTemplate('2026-12-21T06:59:00.000Z', {}).template, TODAY);
  assert.equal(core.pickTemplate('2026-12-21T07:00:00.000Z', {}).template, NEXT);
  assert.equal(core.pickTemplate('2026-12-21T07:00:00.000Z', {}).ship_promise, 'next_business_day');
  assert.throws(() => core.pickTemplate('bukan waktu', {}), /tidak terbaca/);
});

// --------------------------------------------------------------------------------------------- the send (11-23)

const ENV = {
  QONTAK_CLIENT_ID: 'id', QONTAK_CLIENT_SECRET: 'secret', QONTAK_CHANNEL_INTEGRATION_ID: 'chan',
  QONTAK_TPL_PAID_TODAY_ID: 'tpl-today', QONTAK_TPL_PAID_NEXT_ID: 'tpl-next', PAID_NOTIFY_ENABLED: 'true',
};

const record = (over = {}) => ({
  ref: 'TLG-AAA1', status: 'PAID', total: 385000, order_id: 'DP-TLG-AAA1', paid_at: '2026-12-21T02:00:00.000Z', // Monday 10:00 WITA
  items: [{ name: 'Moringa Powder 45 gr', quantity: 1, price: 370000, variant_id: 'gid://x/1' }], gifts: [],
  customer: { name: 'dewi lestari', phone: '081298765432' }, ...over,
});
const seed = (over) => writeDoc('payments/TLG-AAA1', record(over));
const stored = () => readDoc('payments/TLG-AAA1');

/** Qontak that answers from a script, one answer per call (the last one repeats), and remembers the calls. */
function qontak(...script) {
  const calls = [];
  const send = async (message, options) => { calls.push({ message, options }); return script[Math.min(calls.length - 1, script.length - 1)] ?? { ok: true, status: 201, id: 'msg-1' }; };
  return { send, calls };
}
function hooks(q, over = {}) {
  const alerts = [];
  return { alerts, env: { ...ENV }, send: q.send, sleep: async () => {}, retryDelays: [0, 0, 0], notify: async (html, key) => { alerts.push({ html, key }); return { sent: true }; }, ...over };
}

test('11: one paid webhook sends one template, with the four values, and records it', async () => {
  await seed();
  const q = qontak({ ok: true, status: 201, id: 'msg-77' });
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'sent');
  assert.equal(q.calls.length, 1);
  const { message } = q.calls[0];
  assert.equal(message.templateId, 'tpl-today');
  assert.equal(message.to, '6281298765432');
  assert.equal(message.language, 'id');
  assert.deepEqual(message.params, ['Dewi', 'DP-TLG-AAA1', 'Rp 385.000', '1x Moringa Powder 45 gr']);
  assert.deepEqual(message.names, ['nama', 'pesanan', 'total', 'isi']);
  const doc = await stored();
  assert.equal(doc.notify_status, 'sent');
  assert.equal(doc.notify_template, TODAY);
  assert.equal(doc.ship_promise, 'today');
  assert.equal(doc.notify_message_id, 'msg-77');
  assert.equal(doc.notify_attempts, 1);
  assert.ok(doc.notify_sent_at);
  assert.equal(h.alerts.length, 0, 'a success needs no alert');
});

test('12: the same payment reported three times sends once', async () => {
  await seed();
  const q = qontak();
  const h = hooks(q);
  for (let i = 0; i < 3; i += 1) await notifyPaid('TLG-AAA1', h);
  assert.equal(q.calls.length, 1);
});

test('13: two reports at the same moment send once', async () => {
  await seed();
  const q = qontak();
  const h = hooks(q);
  const out = await Promise.all([notifyPaid('TLG-AAA1', h), notifyPaid('TLG-AAA1', h), notifyPaid('TLG-AAA1', h)]);
  assert.equal(q.calls.length, 1);
  assert.equal(out.filter((o) => o.status === 'sent').length, 1);
});

test('14: switched off, nothing is sent to a buyer, it is recorded, and the order is still made', async () => {
  const xendit = { id: 'inv-1', external_id: 'TLG-AAA1', amount: 385000, status: 'PAID', paid_at: '2026-12-21T02:00:00.000Z' };
  await seed({ status: 'PENDING', paid_at: null, order_id: undefined, xendit_id: 'inv-1' });
  const q = qontak();
  let ensured = 0;
  let pending;
  const h = hooks(q, { env: { ...ENV, PAID_NOTIFY_ENABLED: 'false' } });
  const res = await call(xenditWebhook, { headers: { 'x-callback-token': 'token-callback-uji' }, body: { external_id: 'TLG-AAA1', status: 'PAID' } }, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => xendit, text: async () => JSON.stringify(xendit) }),
    ensure: async () => { ensured += 1; return { order_id: 'DP-TLG-AAA1' }; },
    notify: (ref) => { pending = notifyPaid(ref, h); return pending; },
  });
  await pending;
  assert.equal(res.status, 200);
  assert.equal(ensured, 1, 'the order is made first and whatever happens to the message');
  assert.equal(q.calls.length, 0);
  const doc = await stored();
  assert.equal(doc.notify_status, 'disabled');
  assert.equal(doc.status, 'PAID');
  assert.equal(doc.ship_promise, 'today', 'the promise is fixed when the money lands');
});

test('14b: switched off, a number on PAID_NOTIFY_TEST_NUMBERS is still messaged, and nobody else', async () => {
  await seed();
  const q = qontak();
  const env = { ...ENV, PAID_NOTIFY_ENABLED: 'false', PAID_NOTIFY_TEST_NUMBERS: '0812-9876-5432, 08111111111' };
  assert.equal((await notifyPaid('TLG-AAA1', hooks(q, { env }))).status, 'sent');
  await writeDoc('payments/TLG-BBB2', record({ ref: 'TLG-BBB2', customer: { name: 'Budi', phone: '08123456789' } }));
  assert.equal((await notifyPaid('TLG-BBB2', hooks(q, { env }))).status, 'disabled');
  assert.equal(q.calls.length, 1);
});

test('15: Qontak failing twice with a 500 and then answering: three calls, sent', async () => {
  await seed();
  const q = qontak({ ok: false, status: 500, error: 'oops' }, { ok: false, status: 502, error: 'oops' }, { ok: true, status: 201, id: 'm' });
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'sent');
  assert.equal(q.calls.length, 3);
  assert.equal((await stored()).notify_attempts, 3);
  assert.equal(h.alerts.length, 0);
});

test('15b: a 429 and a dropped connection are retried too, but not forever: four calls, then failed with an alert', async () => {
  await seed();
  const q = qontak({ ok: false, status: 429, error: 'slow down' }, { ok: false, error: 'ECONNRESET' });
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'failed');
  assert.equal(q.calls.length, 4);
  assert.equal(h.alerts.length, 1);
});

test('16: a 400 (template not approved) is not retried: one call, failed, the team is told', async () => {
  await seed();
  const q = qontak({ ok: false, status: 400, error: 'template belum approved' });
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'failed');
  assert.equal(q.calls.length, 1);
  const doc = await stored();
  assert.equal(doc.notify_status, 'failed');
  assert.match(doc.notify_error, /400/);
  assert.equal(h.alerts.length, 1);
  assert.match(h.alerts[0].html, /TLG-AAA1/);
  assert.match(h.alerts[0].html, /DP-TLG-AAA1/);
  assert.match(h.alerts[0].html, /belum approved/);
  assert.doesNotMatch(h.alerts[0].html, /6281298765432|081298765432/, 'the buyer\'s number is not in the alert');
});

test('17: Qontak not answering: one more try at most, then "sent, unconfirmed" - never a third copy', async () => {
  await seed();
  const q = qontak({ ok: false, timeout: true, error: 'timeout' });
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'sent_unconfirmed');
  assert.equal(q.calls.length, 2);
  assert.equal(h.alerts.length, 1);
  assert.equal((await stored()).notify_status, 'sent_unconfirmed');
  await notifyPaid('TLG-AAA1', h);
  assert.equal(q.calls.length, 2, 'and a later report does not send again');
});

test('18: a 401 (every call is signed afresh) is tried once more and goes through', async () => {
  await seed();
  const q = qontak({ ok: false, status: 401, error: 'unauthorized' }, { ok: true, status: 201, id: 'm' });
  assert.equal((await notifyPaid('TLG-AAA1', hooks(q))).status, 'sent');
  assert.equal(q.calls.length, 2);
  const stubborn = qontak({ ok: false, status: 401, error: 'unauthorized' });
  await writeDoc('payments/TLG-BBB2', record({ ref: 'TLG-BBB2' }));
  assert.equal((await notifyPaid('TLG-BBB2', hooks(stubborn))).status, 'failed');
  assert.equal(stubborn.calls.length, 2, 'only once more');
});

test('19: a phone number that is not one: no call, skipped, the team is told', async () => {
  await seed({ customer: { name: 'Dewi', phone: '12345' } });
  const q = qontak();
  const h = hooks(q);
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'skipped_invalid_phone');
  assert.equal(q.calls.length, 0);
  assert.equal((await stored()).notify_status, 'skipped_invalid_phone');
  assert.equal(h.alerts.length, 1);
});

test('20: no name still sends, as "Treelogy", and the log says so', async () => {
  await seed({ customer: { name: '', phone: '081298765432' } });
  const q = qontak();
  const warned = [];
  const original = console.warn;
  console.warn = (...args) => warned.push(args.join(' '));
  try { await notifyPaid('TLG-AAA1', hooks(q)); } finally { console.warn = original; }
  assert.equal(q.calls[0].message.params[0], 'Treelogy');
  assert.ok(warned.some((w) => /nama pembeli/.test(w)));
  assert.equal(core.firstName('  *** 123 ').value, 'Treelogy');
  assert.equal(core.firstName('  dewi\n lestari ').value, 'Dewi');
  assert.equal(core.firstName('Bapak-Budi-Santoso-Wijaya-Kusuma-Pratama-Putra').value.length, 30);
});

test('21: six kinds of goods and a gift fit one line of 200 characters, with no line breaks', async () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ name: `Moringa Capsules ${90 * (i + 1)} kapsul\n(paket ${i + 1} bulan)`, quantity: i + 1, price: 1, variant_id: `gid://x/${i}` }));
  await seed({ items, gifts: [{ name: 'Moringa Seed Oil 3 ml' }] });
  const q = qontak();
  await notifyPaid('TLG-AAA1', hooks(q));
  const line = q.calls[0].message.params[3];
  assert.ok(line.length <= 200, `${line.length} characters`);
  assert.doesNotMatch(line, /[\n\r\t]| {2,}/);
  assert.match(line, /, dan lainnya$/);
  assert.match(line, /^1x Moringa Capsules 90 kapsul \(paket 1 bulan\)/);
  const small = core.itemsLine({ items: [{ name: 'Moringa Powder 45 gr', quantity: 2 }, { name: 'Moringa Oil 30 ml', quantity: 1 }], gifts: [{ name: 'Moringa Seed Oil 3 ml' }] });
  assert.equal(small, '2x Moringa Powder 45 gr, 1x Moringa Oil 30 ml, bonus Moringa Seed Oil 3 ml');
});

test('22: no order could be made: the template still goes, naming the payment, and the status answer hands over', async () => {
  await seed({ order_id: undefined, order_error: 'daftar pesanan menolak' });
  const q = qontak();
  await notifyPaid('TLG-AAA1', hooks(q));
  assert.equal(q.calls[0].message.params[1], 'TLG-AAA1');
  const res = await call(paymentLink, { method: 'GET', url: '/api/payment-link?ref=TLG-AAA1', headers: { 'x-api-key': process.env.PAYMENT_API_KEY } });
  assert.equal(res.json.order_id, null);
  assert.equal(res.json.next_step, 'SEND_MESSAGE_THEN_HANDOVER');
});

test('23: a send that fails altogether never changes the answer to Xendit, the payment or the order', async () => {
  const xendit = { id: 'inv-1', external_id: 'TLG-AAA1', amount: 385000, status: 'PAID', paid_at: '2026-12-21T02:00:00.000Z' };
  await seed({ status: 'PENDING', paid_at: null, order_id: 'DP-TLG-AAA1', xendit_id: 'inv-1' });
  const q = qontak({ ok: false, status: 400, error: 'ditolak' });
  const h = hooks(q);
  let pending;
  const res = await call(xenditWebhook, { headers: { 'x-callback-token': 'token-callback-uji' }, body: { external_id: 'TLG-AAA1', status: 'PAID' } }, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => xendit, text: async () => JSON.stringify(xendit) }),
    ensure: async () => ({ order_id: 'DP-TLG-AAA1' }),
    notify: (ref) => { pending = notifyPaid(ref, h); return pending; },
  });
  await pending;
  assert.equal(res.status, 200);
  assert.deepEqual([res.json.ok, res.json.status], [true, 'PAID']);
  const doc = await stored();
  assert.deepEqual([doc.status, doc.order_id, doc.notify_status], ['PAID', 'DP-TLG-AAA1', 'failed']);
});

test('23b: a notifier that throws is swallowed - the callback is still answered', async () => {
  const xendit = { id: 'inv-1', external_id: 'TLG-AAA1', amount: 385000, status: 'PAID', paid_at: '2026-12-21T02:00:00.000Z' };
  await seed({ status: 'PENDING', paid_at: null, xendit_id: 'inv-1' });
  const res = await call(xenditWebhook, { headers: { 'x-callback-token': 'token-callback-uji' }, body: { external_id: 'TLG-AAA1' } }, {
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => xendit, text: async () => JSON.stringify(xendit) }),
    ensure: async () => ({ order_id: 'DP-TLG-AAA1' }),
    notify: async () => { throw new Error('boom'); },
  });
  assert.equal(res.status, 200);
});

// --------------------------------------------------------------------------------------------- the answer to the bot (24-26)

const status = (ref = 'TLG-AAA1') => call(paymentLink, { method: 'GET', url: `/api/payment-link?ref=${ref}`, headers: { 'x-api-key': process.env.PAYMENT_API_KEY } });

test('24: after "sent": customer_notified, the short sentence, and the same promise as the template', async () => {
  await seed();
  await notifyPaid('TLG-AAA1', hooks(qontak()));
  const { json } = await status();
  assert.equal(json.customer_notified, true);
  assert.equal(json.ship_promise, 'today');
  assert.equal(json.next_step, 'SEND_MESSAGE_ONLY');
  assert.equal(json.customer_message, 'Iya Kak, pembayarannya sudah kami terima dan pesanan DP-TLG-AAA1 sedang kami siapkan. Pesanannya kami kirim hari ini ya.');

  await writeDoc('payments/TLG-LATE', record({ ref: 'TLG-LATE', order_id: 'DP-TLG-LATE', paid_at: '2026-12-21T08:00:00.000Z', ship_promise: undefined })); // 16:00 WITA
  await notifyPaid('TLG-LATE', hooks(qontak()));
  const late = (await status('TLG-LATE')).json;
  assert.equal(late.ship_promise, 'next_business_day');
  assert.match(late.customer_message, /kami kirim di hari kerja berikutnya ya\.$/);
  assert.equal((await readDoc('payments/TLG-LATE')).notify_template, NEXT);
});

test('25: after "failed" (or never sent): not notified, and the full sentence carries the order and the promise', async () => {
  await seed();
  await notifyPaid('TLG-AAA1', hooks(qontak({ ok: false, status: 400, error: 'x' })));
  const { json } = await status();
  assert.equal(json.customer_notified, false);
  assert.equal(json.ship_promise, 'today');
  assert.match(json.customer_message, /DP-TLG-AAA1/);
  assert.match(json.customer_message, /kami kirim hari ini\./);
  assert.match(json.customer_message, /Nomor resinya kami kirim di chat ini/);
  // Never notified, and an unconfirmed send does not count as notified either.
  await writeDoc('payments/TLG-CCC3', record({ ref: 'TLG-CCC3', order_id: 'DP-TLG-CCC3', notify_status: 'sent_unconfirmed' }));
  assert.equal((await status('TLG-CCC3')).json.customer_notified, false);
  // A payment that is not paid carries neither field.
  await writeDoc('payments/TLG-DDD4', { ...record({ ref: 'TLG-DDD4' }), status: 'EXPIRED' });
  const expired = (await status('TLG-DDD4')).json;
  assert.equal('customer_notified' in expired, false);
});

test('25b: the sentences keep the voice rules (kami, kak, no technical words, no long dash, no "tunggu sebentar")', async () => {
  await seed();
  const first = (await status()).json.customer_message;
  await notifyPaid('TLG-AAA1', hooks(qontak()));
  const second = (await status()).json.customer_message;
  for (const text of [first, second]) {
    assert.doesNotMatch(text, /\b(error|kendala|gangguan|sistem|gagal|teknis|server|timeout)\b/i);
    assert.doesNotMatch(text, /—|–|tunggu sebentar/i);
    assert.match(text, /\bkami\b/);
  }
});

test('26: a payment that is not one of ours (a website order) is acknowledged and nothing is sent', async () => {
  const q = qontak();
  const h = hooks(q);
  let called = 0;
  const res = await call(xenditWebhook, { headers: { 'x-callback-token': 'token-callback-uji' }, body: { external_id: 'SHOPIFY-9999', status: 'PAID' } }, { notify: () => { called += 1; } });
  assert.equal(res.status, 200);
  assert.equal(called, 0);
  assert.deepEqual(await notifyPaid('SHOPIFY-9999', h), { status: null, skipped: 'not_paid' });
  assert.equal(q.calls.length, 0);
  await seed({ status: 'PENDING' });
  assert.equal((await notifyPaid('TLG-AAA1', h)).skipped, 'not_paid', 'N4: only a payment that is really PAID');
});

// --------------------------------------------------------------------------------------------- the rest of the rules

test('N7: a missing template id or channel stops the send, says which, and tells the team', async () => {
  await seed();
  const q = qontak();
  const h = hooks(q, { env: { ...ENV, QONTAK_TPL_PAID_TODAY_ID: '' } });
  assert.equal((await notifyPaid('TLG-AAA1', h)).status, 'failed_config');
  assert.equal(q.calls.length, 0);
  assert.match((await stored()).notify_error, /QONTAK_TPL_PAID_TODAY_ID/);
  assert.equal(h.alerts.length, 1);
  await writeDoc('payments/TLG-BBB2', record({ ref: 'TLG-BBB2' }));
  const noChannel = hooks(q, { env: { ...ENV, QONTAK_CHANNEL_INTEGRATION_ID: '' } });
  assert.equal((await notifyPaid('TLG-BBB2', noChannel)).status, 'failed_config');
});

test('the Qontak client: the label of each variable and the language go in, and a timeout says so', async () => {
  let seen;
  const env = { QONTAK_CLIENT_ID: 'id', QONTAK_CLIENT_SECRET: 'secret', QONTAK_CHANNEL_INTEGRATION_ID: 'chan' };
  const ok = await sendTemplate({ to: '081298765432', name: 'Dewi', templateId: 'tpl', params: ['Dewi', 'DP-1'], names: ['nama', 'pesanan'], language: 'id', timeoutMs: 8000 }, {
    env, fetchImpl: async (url, init) => { seen = { url, init, body: JSON.parse(init.body) }; return { ok: true, status: 201, json: async () => ({ data: { id: 'abc' } }) }; },
  });
  assert.deepEqual([ok.ok, ok.id], [true, 'abc']);
  assert.equal(seen.url, 'https://api.mekari.com/qontak/chat/v1/broadcasts/whatsapp/direct');
  assert.deepEqual(seen.body.parameters.body, [{ key: '1', value: 'nama', value_text: 'Dewi' }, { key: '2', value: 'pesanan', value_text: 'DP-1' }]);
  assert.deepEqual([seen.body.language, seen.body.to_number, seen.body.channel_integration_id], [{ code: 'id' }, '6281298765432', 'chan']);
  assert.ok(seen.init.signal, 'a deadline is set');
  assert.match(seen.init.headers.Authorization, /^hmac username="id"/);
  const slow = await sendTemplate({ to: '081298765432', templateId: 'tpl' }, { env, fetchImpl: async () => { const e = new Error('The operation was aborted due to timeout'); e.name = 'TimeoutError'; throw e; } });
  assert.deepEqual([slow.ok, slow.timeout], [false, true]);
  const rejected = await sendTemplate({ to: '081298765432', templateId: 'tpl' }, { env, fetchImpl: async () => ({ ok: false, status: 400, json: async () => ({ error: { messages: ['template belum approved'] } }) }) });
  assert.deepEqual([rejected.ok, rejected.status, rejected.error], [false, 400, 'template belum approved']);
});

test('a send cut off by a restart is closed as unconfirmed, a due retry is picked up again, and one summary goes out in the evening', async () => {
  await writeDoc('payments/TLG-STUCK', record({ ref: 'TLG-STUCK', notify_status: 'sending', notify_updated_at: Date.now() - 20 * 60_000, notify_template: TODAY }));
  await writeDoc('payments/TLG-RETRY', record({ ref: 'TLG-RETRY', notify_status: 'retrying', notify_next_at: Date.now() - 1000, notify_updated_at: Date.now() - 60_000, notify_template: TODAY }));
  await writeDoc('paid-notify/active', { refs: ['TLG-STUCK', 'TLG-RETRY'] });
  const q = qontak();
  const h = hooks(q);
  const out = await resumeNotifications(h);
  assert.deepEqual(out, { unconfirmed: 1, resumed: 1 });
  assert.equal((await readDoc('payments/TLG-STUCK')).notify_status, 'sent_unconfirmed');
  assert.equal((await readDoc('payments/TLG-RETRY')).notify_status, 'sent');
  assert.equal(q.calls.length, 1, 'only the retry sends; the cut-off one is never resent');
  assert.equal(h.alerts.length, 1);
  assert.deepEqual((await readDoc('paid-notify/active')).refs, []);

  const evening = Date.parse('2026-12-21T21:00:00+08:00');
  await writeDoc('paid-notify-stats/2026-12-21', { sent: 3, failed: 1 });
  assert.equal(await dailySummary({ ...h, now: () => evening - 3 * 3_600_000 }), false, 'not before the evening');
  assert.equal(await dailySummary({ ...h, now: () => evening }), true);
  assert.equal(await dailySummary({ ...h, now: () => evening }), false, 'only once');
  assert.match(h.alerts.at(-1).html, /terkirim 3, gagal 1/);
});

test('the preview says what would be sent without sending, masks the number, and needs its own key', async () => {
  await seed();
  const before = await stored();
  const q = qontak();
  const view = await previewNotify('TLG-AAA1', { env: ENV });
  assert.equal(view.template, TODAY);
  assert.deepEqual(view.variables, { 1: 'Dewi', 2: 'DP-TLG-AAA1', 3: 'Rp 385.000', 4: '1x Moringa Powder 45 gr' });
  assert.equal(view.would_send, true);
  assert.equal(view.to_number, '628…5432');
  assert.deepEqual(await stored(), before, 'nothing written');
  assert.equal(q.calls.length, 0);
  const blocked = await previewNotify('TLG-AAA1', { env: { ...ENV, PAID_NOTIFY_ENABLED: '' } });
  assert.equal(blocked.would_send, false);
  assert.match(blocked.blockers.join(' '), /PAID_NOTIFY_ENABLED/);

  const key = { 'x-api-key': process.env.INTERNAL_API_KEY };
  const ok = await call(preview, { headers: key, body: { ref: 'TLG-AAA1' } }, { preview: { env: ENV } });
  assert.equal(ok.status, 200);
  assert.equal(ok.json.template, TODAY);
  assert.equal((await call(preview, { headers: { 'x-api-key': process.env.PAYMENT_API_KEY }, body: { ref: 'TLG-AAA1' } })).status, 401, 'the AI agent\'s key does not open it');
  assert.equal((await call(preview, { headers: key, body: { ref: 'TLG-NOPE' } })).status, 404);
  assert.equal((await call(preview, { headers: key, body: { ref: '../x' } })).status, 400);
  assert.equal((await call(preview, { method: 'GET', headers: key })).status, 405);
  const saved = process.env.INTERNAL_API_KEY;
  delete process.env.INTERNAL_API_KEY;
  assert.equal((await call(preview, { headers: key, body: { ref: 'TLG-AAA1' } })).status, 503);
  process.env.INTERNAL_API_KEY = saved;
});

/** A request the way node hands it over, and a response that remembers what it was told. */
async function call(handler, { method = 'POST', url = '/api/x', headers = {}, body } = {}, deps = {}) {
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
