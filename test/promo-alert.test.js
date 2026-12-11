import test from 'node:test';
import assert from 'node:assert/strict';
import { waNumber, signRequest } from '../src/qontak.js';
import { recipientsFrom, HALF_AT, maybeAlertHalfway } from '../src/promo-alert.js';

test('phone numbers become 62-form, anything else is refused', () => {
  assert.equal(waNumber('0852-1786-2489'), '6285217862489');
  assert.equal(waNumber('+62 811-3801-014'), '628113801014');
  assert.equal(waNumber('6285217862489'), '6285217862489');
  assert.equal(waNumber('12345'), null);
});

test('recipients are "Name:number" pairs', () => {
  assert.deepEqual(recipientsFrom('Sacha:+62 811-3801-014;Ghani:085217862489;junk'), [
    { name: 'Sacha', number: '628113801014' }, { name: 'Ghani', number: '6285217862489' },
  ]);
});

test('the signature is the HMAC of the date and request line', () => {
  const h = signRequest({ method: 'post', path: '/x', date: 'D', clientId: 'id', clientSecret: 's' });
  assert.match(h, /^hmac username="id", algorithm="hmac-sha256", headers="date request-line", signature="[A-Za-z0-9+/=]+"$/);
});

test('half of 1850 is 925', () => assert.equal(HALF_AT, 925));

test('below half, or unconfigured, nothing is sent', async () => {
  let sent = 0;
  const send = async () => { sent += 1; return { ok: true }; };
  const env = { QONTAK_CLIENT_ID: 'a', QONTAK_CLIENT_SECRET: 'b', QONTAK_CHANNEL_INTEGRATION_ID: 'c', PROMO_ALERT_TEMPLATE_ID: 't', PROMO_ALERT_RECIPIENTS: 'S:0811380101' };
  assert.equal(await maybeAlertHalfway({}, 924, { env, send }), null);
  assert.equal(await maybeAlertHalfway({}, 930, { env: {}, send }), null);
  assert.equal(sent, 0);
});
