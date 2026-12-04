import test from 'node:test';
import assert from 'node:assert/strict';
import { SOURCES, sourceOf, termDaysFor, isAutoPaid, uncoveredPrefixes } from '../src/sales/sources.js';
import { PREFIXES } from '../src/sales/prefix.js';

/**
 * The payment policy, checked as a rule rather than as a list of known rows: a platform
 * that collects the money itself is settled on Net 14, everything chased afterwards is Net 7.
 */

const entries = Object.entries(SOURCES);

test('the whole table splits exactly two ways: taken at the till, or chased afterwards', () => {
  for (const [prefix, source] of entries) {
    assert.equal(source.termDays, source.autoPaid ? 14 : 7,
      `${prefix}: autoPaid=${source.autoPaid} tapi termin ${source.termDays} hari`);
    assert.equal(typeof source.autoPaid, 'boolean', `${prefix}: autoPaid harus boolean`);
  }
});

test('which sources are settled by the platform, named the way the business names them', () => {
  const labels = (wanted) => [...new Set(entries.filter(([, s]) => s.autoPaid === wanted).map(([, s]) => s.label))].sort();
  assert.deepEqual(labels(true), ['Shopee', 'TikTok Shop', 'Tokopedia', 'Website']);
  assert.deepEqual(labels(false), ['Consignment', 'La Brisa', 'Resend', 'Walk in', 'WhatsApp', 'Wholesale']);
});

test('every prefix in the code table has a source, and nothing extra', () => {
  assert.deepEqual(uncoveredPrefixes(), []);
  assert.deepEqual(Object.keys(SOURCES).sort(), Object.keys(PREFIXES).sort());
});

test('an order is read through the source of its own prefix, falling back to the website', () => {
  assert.equal(sourceOf({ channel: 'shopee', id: 'A' }), SOURCES.SP);
  assert.equal(sourceOf({ channel: 'manual', id: 'CS-260911-001' }), SOURCES.CS);
  assert.equal(sourceOf({ channel: 'entah', id: 'A' }), SOURCES.SHF);
  assert.equal(termDaysFor({ channel: 'manual', id: 'WS-260911-001' }), 7);
  assert.equal(isAutoPaid({ channel: 'tiktok_shop', id: 'A' }), true);
});
