import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openWarehouse, emptyWarehouse, verifyWarehouse, OPENING_AT } from '../src/warehouse.js';
import {
  openConsign, sendToStore, storeMove, applyConsignSales, unsell, saveStore, verifyConsign, isConsignSale, SEED_STORES, storeList, shortfalls, shortageLine,
} from '../src/consignment.js';
import { phoneForWa, phoneDisplay, waLink } from '../src/phone.js';
import { buildManualOrder } from '../src/sales/manual.js';

const NOW = (OPENING_AT + 30 * 86400) * 1000;
const fresh = () => openWarehouse(emptyWarehouse(), { now: NOW });
const slip = (id, consignee, lines, extra = {}) => ({
  channel: 'manual', id, source: 'CS', stage: 'completed', createdAt: OPENING_AT + 29 * 86400, consignee,
  lines: lines.map(([sku, qty]) => ({ sku, qty })), ...extra,
});

test('every phone is kept one way and opens a WhatsApp chat', () => {
  for (const typed of ['0821-4690-8910', '62 821-4690-8910', '+62 821 4690 8910', '821-4690-8910']) {
    assert.equal(phoneForWa(typed), '6282146908910', typed);
  }
  assert.equal(phoneDisplay('6282146908910'), '+62 821-4690-8910');
  assert.equal(waLink('6282146908910'), 'https://wa.me/6282146908910');
  assert.equal(phoneForWa(''), '');
  assert.equal(phoneForWa('2 472 26 51 86'), null);
  assert.equal(waLink(''), '');
});

test('the shops from the contact sheet are there on first open; a number that is not one is kept to fix', () => {
  const consign = openConsign(fresh(), { now: NOW });
  assert.equal(Object.keys(consign.stores).length, SEED_STORES.length);
  assert.equal(consign.stores['alchemy-canggu'].phone, '6282146908910');
  assert.equal(consign.stores['alive-wholefoods'].phone, '628170776374');
  const kult = storeList(consign).find((s) => s.name.startsWith('Kult'));
  assert.deepEqual([kult.phone, kult.phoneRaw], ['', '2 472 26 51 86']);
  // Seeded once: a shop removed stays removed.
  const removed = saveStore({ ...fresh(), consign }, { id: 'alchemy-ubud', remove: true }, { now: NOW }).doc;
  assert.equal(openConsign(removed).stores['alchemy-ubud'], undefined);
});

test('goods sent to a shop leave the rack and arrive at the shop, in one write, once', () => {
  const doc = fresh();
  const before = doc.items['M-036'].qty;
  const out = sendToStore(doc, { store: 'alchemy-canggu', lines: [{ code: 'M-036', qty: 10 }, { code: 'M-038', qty: 4 }], by: 'Kemas', token: 'tok-aaaaaaaaaaaaaaaa' }, { now: NOW });
  assert.equal(out.doc.items['M-036'].qty, before - 10);
  assert.deepEqual(out.doc.consign.stock['alchemy-canggu'], { 'M-036': 10, 'M-038': 4 });
  assert.equal(out.doc.moves.at(-1).kind, 'consign');
  assert.deepEqual(verifyWarehouse(out.doc), []);
  assert.deepEqual(verifyConsign(out.doc.consign), []);
  const again = sendToStore(out.doc, { store: 'alchemy-canggu', lines: [{ code: 'M-036', qty: 10 }], token: 'tok-aaaaaaaaaaaaaaaa' }, { now: NOW });
  assert.equal(again.duplicate, true);
  assert.throws(() => sendToStore(doc, { store: 'alchemy-canggu', lines: [{ code: 'M-034', qty: 999 }] }, { now: NOW }), /not enough/);
  assert.throws(() => sendToStore(doc, { store: 'nope', lines: [{ code: 'M-036', qty: 1 }] }, { now: NOW }), /select a consignment shop/);
});

test('a consignment slip comes off its shop, never off the rack', async () => {
  const { onPicklist } = await import('../src/warehouse-run.js');
  const { applyOrders } = await import('../src/warehouse.js');
  let doc = sendToStore(fresh(), { store: 'bokashi-berawa', lines: [{ code: 'M-036', qty: 10 }] }, { now: NOW }).doc;
  const rack = doc.items['M-036'].qty;
  const sale = slip('CS-261204-0000AAA', 'bokashi-berawa', [['OMC-90-001', 3]]);
  assert.equal(isConsignSale(sale), true);
  doc = applyOrders(doc, [sale], { now: NOW, admit: onPicklist() }).doc;
  assert.equal(doc.items['M-036'].qty, rack, 'the rack does not move');
  doc = applyConsignSales(doc, [sale], { now: NOW }).doc;
  assert.equal(doc.consign.stock['bokashi-berawa']['M-036'], 7);
  // Read again: nothing moves twice.
  doc = applyConsignSales(doc, [sale], { now: NOW }).doc;
  assert.equal(doc.consign.stock['bokashi-berawa']['M-036'], 7);
  // Edited to 5: two more leave.
  doc = applyConsignSales(doc, [slip(sale.id, 'bokashi-berawa', [['OMC-90-001', 5]])], { now: NOW }).doc;
  assert.equal(doc.consign.stock['bokashi-berawa']['M-036'], 5);
  // Moved to another shop: the first gets its goods back, the second gives them.
  doc = applyConsignSales(doc, [slip(sale.id, 'grams-market', [['OMC-90-001', 5]])], { now: NOW }).doc;
  assert.equal(doc.consign.stock['bokashi-berawa']['M-036'], 10);
  assert.equal(doc.consign.stock['grams-market']['M-036'], -5);
  // Deleted: the goods are still at the shop.
  doc = unsell(doc, `manual|${sale.id}`, { now: NOW }).doc;
  assert.equal(doc.consign.stock['grams-market']['M-036'], 0);
  assert.deepEqual(verifyConsign(doc.consign), []);
  assert.deepEqual(verifyWarehouse(doc), []);
});

test('a slip from before shops were named still leaves the rack as it always did', async () => {
  const { onPicklist } = await import('../src/warehouse-run.js');
  const { applyOrders } = await import('../src/warehouse.js');
  const doc = fresh();
  const old = slip('CS-261101-0000BBB', undefined, [['OMC-90-001', 2]]);
  delete old.consignee;
  const out = applyOrders(doc, [old], { now: NOW, admit: onPicklist() }).doc;
  assert.equal(out.items['M-036'].qty, doc.items['M-036'].qty - 2);
});

test('the sweep counts a slip against its shop in the same write as the rack', async () => {
  const { syncWarehouse } = await import('../src/warehouse-run.js');
  let state = sendToStore(fresh(), { store: 'seseh-market', lines: [{ code: 'M-038', qty: 6 }] }, { now: NOW }).doc;
  const update = async (_k, fn, empty) => { state = fn(structuredClone(state ?? empty)); return state; };
  const rack = state.items['M-038'].qty;
  const { moved } = await syncWarehouse([slip('CS-261204-0000CCC', 'seseh-market', [['OMO-30-001', 2]])], { update, printed: {}, now: NOW });
  assert.equal(moved.length, 1);
  assert.equal(state.consign.stock['seseh-market']['M-038'], 4);
  assert.equal(state.items['M-038'].qty, rack);
});

test('pulled back to the warehouse, or counted at the shop', () => {
  let doc = sendToStore(fresh(), { store: 'green-habit', lines: [{ code: 'M-037', qty: 8 }] }, { now: NOW }).doc;
  const rack = doc.items['M-037'].qty;
  doc = storeMove(doc, { store: 'green-habit', code: 'M-037', kind: 'back', qty: 3 }, { now: NOW }).doc;
  assert.deepEqual([doc.items['M-037'].qty, doc.consign.stock['green-habit']['M-037']], [rack + 3, 5]);
  assert.throws(() => storeMove(doc, { store: 'green-habit', code: 'M-037', kind: 'back', qty: 9 }, { now: NOW }), /only holds 5/);
  doc = storeMove(doc, { store: 'green-habit', code: 'M-037', kind: 'count', qty: 2 }, { now: NOW }).doc;
  assert.deepEqual([doc.items['M-037'].qty, doc.consign.stock['green-habit']['M-037']], [rack + 3, 2]);
  assert.deepEqual(verifyConsign(doc.consign), []);
  assert.deepEqual(verifyWarehouse(doc), []);
});

test('shops are added and edited with a checked number, and one holding goods is not removed', () => {
  let doc = fresh();
  const added = saveStore(doc, { name: 'Toko Baru Sanur', phone: '0812 3456 7890', address: 'Jl. Danau Tamblingan' }, { now: NOW });
  assert.equal(added.created, true);
  assert.equal(added.store.phone, '6281234567890');
  doc = added.doc;
  assert.throws(() => saveStore(doc, { name: 'toko baru sanur' }, { now: NOW }), /already exists/);
  assert.throws(() => saveStore(doc, { name: 'X', phone: '12' }, { now: NOW }), /is not valid/);
  const kult = storeList(openConsign(doc)).find((s) => s.name.startsWith('Kult'));
  const fixed = saveStore(doc, { id: kult.id, name: kult.name, phone: '0819-1111-2222', address: kult.address }, { now: NOW });
  assert.deepEqual([fixed.store.phone, fixed.store.phoneRaw], ['6281911112222', undefined]);
  doc = sendToStore(doc, { store: added.store.id, lines: [{ code: 'M-036', qty: 1 }] }, { now: NOW }).doc;
  assert.throws(() => saveStore(doc, { id: added.store.id, remove: true }, { now: NOW }), /still holds/);
});

test('a CS slip naming a shop bills the shop, with its number and address', () => {
  const store = { id: 'alchemy-canggu', name: 'Alchemy Canggu', phone: '6282146908910', address: 'Jl. Tanah Barak No.1a' };
  const order = buildManualOrder({
    store, source: 'CS', code: 'CS-261101-0000AAA', date: '2026-11-01', now: NOW,
    buyer: 'ignored', buyerPhone: '000', lines: [{ sku: 'OMC-90-001', qty: 2, unitPrice: 100000 }],
  });
  assert.deepEqual([order.consignee, order.customer, order.buyer, order.buyerPhone, order.shipTo, order.carrier], ['alchemy-canggu', 'Alchemy Canggu', 'Alchemy Canggu', '082146908910', 'Jl. Tanah Barak No.1a', '']);
  assert.throws(() => buildManualOrder({ store, source: 'WS', code: 'WS-261101-0000AAA', date: '2026-11-01', now: NOW, lines: [{ sku: 'OMC-90-001', qty: 1, unitPrice: 1 }] }), /only for the Consignment source/);
});

test('a slip bigger than its own shop holds is refused, naming the item and what is left', () => {
  let doc = sendToStore(fresh(), { store: 'bokashi-berawa', lines: [{ code: 'M-036', qty: 4 }] }, { now: NOW }).doc;
  const sale = (qty, shop = 'bokashi-berawa') => slip('CS-261204-0000DDD', shop, [['OMC-90-001', qty]]);
  assert.deepEqual(shortfalls(doc, sale(4)), []);
  const [short] = shortfalls(doc, sale(5));
  assert.deepEqual([short.code, short.need, short.have], ['M-036', 5, 4]);
  assert.match(shortageLine(short), /^Stock .+ tidak cukup, hanya tersisa 4$/);
  // Another shop's goods do not count, nor does the rack.
  assert.equal(shortfalls(doc, sale(1, 'grams-market'))[0].have, 0);
  // Edited after it was counted: its own goods are available to it again.
  doc = applyConsignSales(doc, [sale(3)], { now: NOW }).doc;
  assert.deepEqual(shortfalls(doc, sale(4)), []);
  assert.equal(shortfalls(doc, sale(5))[0].have, 4);
  // Not a consignment slip: nothing to check.
  assert.deepEqual(shortfalls(doc, slip('WS-1', undefined, [['OMC-90-001', 99]], { source: 'WS', consignee: undefined })), []);
});
