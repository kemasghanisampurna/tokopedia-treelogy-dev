import test from 'node:test';
import assert from 'node:assert/strict';
import { manualOutcome } from '../src/sales/manual.js';

/**
 * What the operator is told after typing in a sale, and it is only ever what happened.
 */

const base = { id: 'DW-260924-00001JN', total: 250000 };
const celebrated = (out) => Boolean(out.celebrate);

test('a clean save is the only thing that celebrates', () => {
  const out = manualOutcome({ ...base, status: 'created' });
  assert.equal(out.kind, 'ok');
  assert.equal(out.celebrate, 'Saved');
  assert.equal(out.message, 'DW-260924-00001JN saved for Rp250.000');
});

test('a sale that did not reach the order list says so and does not celebrate', () => {
  const out = manualOutcome({ ...base, status: 'created', listed: false, listError: 'kolom total menolak angka' });
  assert.equal(out.kind, 'error');
  assert.equal(celebrated(out), false);
  assert.match(out.message, /did not reach the order list: kolom total menolak angka/);
});

test('a sale that was already there is fine, and says so quietly', () => {
  const out = manualOutcome({ ...base, status: 'exists' });
  assert.equal(out.kind, 'ok');
  assert.equal(celebrated(out), false, 'idempotensi bekerja, bukan sesuatu untuk dirayakan');
  assert.match(out.message, /already in the order list/);
});

test('a status this code has never been taught is not guessed at', () => {
  for (const status of ['dry-run', 'needs_review', '', undefined]) {
    const out = manualOutcome({ ...base, status });
    assert.equal(out.kind, 'error', String(status));
    assert.equal(celebrated(out), false, String(status));
    assert.match(out.message, /it may not be saved/);
  }
});

test('nothing celebrates unless the sale really is on the list', () => {
  const every = ['created', 'exists', 'dry-run', 'aneh'];
  const celebrations = every
    .flatMap((status) => [true, false].map((listed) => manualOutcome({ ...base, status, listed, listError: 'x' })))
    .filter(celebrated);
  assert.equal(celebrations.length, 1, 'tepat satu kombinasi yang boleh merayakan');
  assert.equal(celebrations[0].message, 'DW-260924-00001JN saved for Rp250.000');
});
