import test from 'node:test';
import assert from 'node:assert/strict';
import { linkNote } from '../api/labels.js';

test('the log line says what the Bluetooth link cost', () => {
  assert.equal(linkNote('36659,7900,180,0,1'), ' (35.8 KB, 7.9 dtk, 180 B/kirim)');
  assert.equal(linkNote('48000,57000,20,2,1'), ' (46.9 KB, 57.0 dtk, 20 B/kirim, turun 2x)');
  assert.equal(linkNote('48000,1200,244,0,0'), ' (46.9 KB, 1.2 dtk, 244 B/kirim tanpa balasan)');
});

test('a missing or malformed figure says nothing', () => {
  for (const raw of [null, undefined, '', '1,2,3', 'a,b,c,d,e', '-1,2,3,4,1', '0,0,0,0,0']) assert.equal(linkNote(raw), '');
});
