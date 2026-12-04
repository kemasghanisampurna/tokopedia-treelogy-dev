import test from 'node:test';
import assert from 'node:assert/strict';

import { renderManual, renderDashboard, EDITABLE_MANUAL_SOURCES } from '../src/dashboard-page.js';
import { labelReadiness } from '../src/labels.js';
import { summarize } from '../src/omni.js';

/**
 * Correcting a WhatsApp sale that was agreed in a conversation that carried on.
 *
 * Two things have to move together: our own row, and a label already on paper that no
 * longer describes the parcel.
 */

const whatsapp = {
  channel: 'manual', id: 'DP-261001-000036F', source: 'DP', total: 1940000,
  createdAt: 1790000000, status: 'MANUAL', stage: 'completed',
  buyer: 'Rahtika Widania', buyerPhone: '08111-67020', buyerEmail: '',
  shipTo: 'Jl. Jaya Mandala 3 No.9 Tebet', carrier: 'Lion Parcel', tracking: '',
  note: 'titip salam - ditambahkan oleh Kemas', items: 2,
  lines: [{ sku: 'OMC-270-001', name: 'Moringa Capsules', variant: '270 caps', qty: 1 }],
  finance: {
    lines: [
      { sku: 'OMC-270-001', name: 'Moringa Capsules', variant: '270 caps', qty: 1, unitPrice: 1145000, unitDiscount: 0 },
      { sku: 'OMC-180-001', name: 'Moringa Capsules', variant: '180 caps', qty: 2, unitPrice: 795000, unitDiscount: 39750, discountPercent: 5 },
    ],
    shipping: 25000,
  },
};

/** The page body, and the form's own script - which is the last one on the page. */
const form = (over = {}) => {
  const parts = renderManual({
    source: 'DP', code: 'DP-x', today: '2026-10-01', contacts: [], existingCodes: [],
    prices: { 'OMC-270-001': 1145000, 'OMC-180-001': 795000 },
    csrf: 'tok', range: {}, errors: {}, generatedAt: 0, ...over,
  }).split('<script>');
  return [parts[0], parts[parts.length - 1].split('</script>')[0]];
};

test('the edit form opens on what is already there, down to the discount unit', () => {
  const [body] = form({ editing: whatsapp });

  assert.match(body, /name="action" value="manual_update"/);
  assert.match(body, /<option value="OMC-270-001" selected/);
  assert.match(body, /<option value="OMC-180-001" selected/);
  assert.deepEqual(body.match(/name="qty" value="\d+"/g), ['name="qty" value="1"', 'name="qty" value="2"']);
  assert.match(body, /id="shipping"[^>]*value="25000"/);
  assert.match(body, /value="Rahtika Widania"/);
  assert.match(body, /<option value="Lion Parcel" selected>/);
  assert.match(body, /Jl\. Jaya Mandala 3 No\.9 Tebet/);
  // A discount given as a percentage comes back as a percentage: the operator gave an
  // instruction, not an amount, and the form should show the instruction back.
  assert.deepEqual(body.match(/name="discountMode" value="\w+"/g),
    ['name="discountMode" value="rp"', 'name="discountMode" value="pct"']);
  assert.match(body, /name="unitDiscount" value="5"/);
  // The author suffix is added again on save, so it must not be edited back in by hand.
  assert.match(body, /id="note"[^>]*value="titip salam"/);
  assert.ok(!/ditambahkan oleh/.test(body.match(/id="note"[^>]*>/)[0]));
});

test('the code and the source are fixed, because both identify the sale', () => {
  const [body, script] = form({ editing: whatsapp });
  assert.match(body, /id="code"[^>]*value="DP-261001-000036F"[^>]*readonly/s);
  assert.ok(!/data-code/.test(body), 'kode tidak diregenerasi saat mengubah');
  assert.deepEqual(body.match(/name="source" value="\w+"/g), ['name="source" value="DP"']);
  assert.match(body, /Save changes/);
  assert.ok(!/Mengubah transaksi yang sudah tercatat/.test(body), "tanpa banner peringatan");
  // Save stays down until the form differs from what was loaded (checked in Chrome: on
  // load disabled, a note typed enables it, typed back disables it, a qty enables it).
  assert.match(script, /baseline = fingerprint\(\)/);
  assert.match(script, /Nothing has been changed/);
});

test('a product the storefront no longer sells keeps its place on a line already there', () => {
  // Narrowing the list to what Shopify prices must not silently empty a row nobody
  // touched - the save would then rebuild the sale without it.
  const gift = {
    ...whatsapp,
    finance: { lines: [{ sku: 'GFT-MYST-001', name: 'Moringa Seed Oil 3ml', qty: 1, unitPrice: 0, unitDiscount: 0 }], shipping: 0 },
  };
  const [body] = form({ editing: gift });
  assert.match(body, /<option value="GFT-MYST-001" selected/);
});

test('a new row added while editing arrives empty, not carrying the row it was cloned from', () => {
  const [, script] = form({ editing: whatsapp });
  assert.match(script, /row\.querySelector\('\[name="qty"\]'\)\.value = '1';/);
  assert.match(script, /row\.querySelector\('\[name="discountMode"\]'\)\.value = 'rp';/);
  // And every row is wired, not just the first: rows past it had no remove button.
  assert.match(script, /lines\.querySelectorAll\('\[data-row\]'\), wire/);
});

test('the form still works where there is no code field to regenerate', () => {
  const [, script] = form({ editing: whatsapp });
  assert.match(script, /if \(codeIsOurs && codeField\)/);
  assert.doesNotThrow(() => new Function(script));
});

/* -------------------------------------------------------------------- the label */

test('a label printed before the edit goes back into the queue, and says why', () => {
  const shipping = { ...whatsapp, shipTo: 'Jl. Jaya Mandala 3 No.9 Tebet' };
  const key = 'manual:DP-261001-000036F';

  assert.deepEqual(labelReadiness(shipping, { [key]: { at: 1, by: 'a', times: 1 } }),
    { state: 'reprint', note: 'already printed' });

  // Marked stale by an edit: the sheet exists and it is wrong, so the parcel is waiting
  // to be printed again rather than done.
  assert.deepEqual(labelReadiness(shipping, { [key]: { at: 1, by: 'a', times: 1, stale: true } }),
    { state: 'needsPrint', changed: true, note: 'changed after printing - print again' });
});

/* ------------------------------------------------------------------- the buttons */

const page = (orders, over = {}) => renderDashboard({
  orders, summary: summarize(orders), errors: {}, shopeeShop: null,
  range: { preset: '7d', from: '2026-09-23', to: '2026-10-01', label: '7 hari', since: 1, until: 2, clamped: false },
  generatedAt: Date.now(), baseQuery: 'view=orders&channel=manual', csrf: 'tok', ...over,
});

test('every typed-in sale offers the edit button; a resend does not', () => {
  assert.deepEqual([...EDITABLE_MANUAL_SOURCES].sort(), ['CS', 'DP', 'DW', 'LB', 'WS']);

  const html = page([
    whatsapp,
    { ...whatsapp, id: 'CS-1', source: 'CS' },
    { ...whatsapp, id: 'LB-261019-00007G8', source: 'LB' },
    { ...whatsapp, id: 'RS-1', source: 'RS' },
  ]);
  assert.match(html, /href="\?view=manual&amp;edit=DP-261001-000036F/);
  assert.match(html, /href="\?view=manual&amp;edit=LB-261019-00007G8/);
  assert.equal((html.match(/view=manual&amp;edit=/g) ?? []).length, 3, 'kirim ulang tidak ditawari ubah');
  assert.equal((html.match(/value="discard_manual"/g) ?? []).length, 4);
});

test('an order that has been edited says so, and by whom', () => {
  const html = page([{ ...whatsapp, editedBy: 'Kemas', editedAt: 1790003600, editedTimes: 2 }]);
  assert.match(html, /class="od__edited"/);
  assert.match(html, /Edited by <b>Kemas<\/b>/);
  assert.match(html, /2&times;/, 'berapa kali diubah ikut disebut');
  // An untouched order carries no such line at all; the stylesheet names the class on
  // every page, so only the markup after it counts.
  assert.ok(!/class="od__edited"/.test(page([whatsapp])));
});

/* ---------------------------------------------- the ones that leave in a parcel */

test('a typed-in sale that ships enters as work, one that does not enters as done', async () => {
  const { buildManualOrder } = await import('../src/sales/manual.js');
  const { nextAction } = await import('../src/fulfillment.js');
  const { labelReadiness, PRINTABLE_STAGES } = await import('../src/labels.js');
  const { PICKABLE_STAGES } = await import('../src/picklist.js');

  const base = {
    date: '2026-10-02', buyer: 'A', shipTo: 'Jl. Mawar 1', note: '', addedBy: 'K',
    lines: [{ sku: 'OMC-270-001', qty: 1, unitPrice: 100000, unitDiscount: 0 }],
  };
  const of = (source) => buildManualOrder({ ...base, source, code: `${source}-261002-001` });

  /*
   * A consignment slip, a walk-in and a wholesale order are written down after the fact -
   * the goods have gone and nothing is left to do. The two that leave in a parcel have
   * the whole of the packing still ahead of them, and entered as done they were invisible
   * to the two screens that exist to make sure a parcel leaves.
   */
  assert.equal(of('DP').stage, 'to_ship');
  for (const source of ['CS', 'DW', 'WS', 'LB']) assert.equal(of(source).stage, 'completed', source);

  const whatsapp = of('DP');
  assert.deepEqual(nextAction(whatsapp, {}), { action: 'arrange_local', label: 'Arrange shipping', needs: [] });
  assert.ok(PICKABLE_STAGES.has(whatsapp.stage), 'ikut dipetik');
  assert.deepEqual(labelReadiness(whatsapp, {}, {}), { state: 'arrange', note: 'arrange shipping first' });
  assert.deepEqual(labelReadiness(whatsapp, {}, { [whatsapp.id]: { at: 1 } }), { state: 'needsPrint', note: 'ready to print' });

  // A walk-in is never offered a courier and never asks for a label.
  assert.equal(nextAction(of('DW'), {}), null);

  assert.ok(PRINTABLE_STAGES.has('to_ship'));
});
