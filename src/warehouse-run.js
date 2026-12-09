import { updateDoc, readDoc } from './store/index.js';
import { WAREHOUSE_DOC, emptyWarehouse, openWarehouse, applyOrders, manualMove, receiveGoods, swapGoods, setRecipe, verifyWarehouse, recordPick, holdRefund, resolveRefund } from './warehouse.js';
export { verifyWarehouse };
import { invalidate } from './cache.js';
import { printedLabels } from './shopify/label.js';
import { sourceShips } from './sales/prefix.js';
import { ordersInRange } from './db/orders.js';
import { requestCatalogPublish } from './db/catalog.js';
import { withGifts } from './order-gifts.js';
import { PROMO_DOC, setPromoEnded, setCapsClosed } from './promo.js';
import { applyConsignSales, isConsignSale, sendToStore, storeMove, saveStore, unsell } from './consignment.js';

/**
 * The first time each order's label came out of the printer, onto the order. Read from
 * the print ledger; an order with no entry was never printed here.
 */
export async function withPrintTimes(orders, printed) {
  const ledger = printed ?? await printedLabels().catch(() => ({}));
  return (orders ?? []).map((order) => {
    const entry = ledger[`${order.channel}:${order.id}`] ?? ledger[order.id] ?? null;
    // A backlog marked printed without printing says nothing about when it left, but it
    // does say a label exists: `labelled` without a `printedAt`.
    const at = entry && !entry.marked ? Number(entry.first ?? entry.at) : 0;
    if (at > 0) return { ...order, printedAt: at, labelled: true };
    return entry ? { ...order, labelled: true } : order;
  });
}

/**
 * The warehouse, run. Only ever touches warehouse/stock.json - never a marketplace and
 * never the master stock the channels follow.
 */

export async function loadWarehouse() {
  const doc = await readDoc(WAREHOUSE_DOC).catch(() => null);
  return openWarehouse(doc ?? emptyWarehouse());
}

/** Count these orders against the shelf. Idempotent: an order already counted is skipped. */
/**
 * Whether an order has reached the picklist - and so leaves the shelf now:
 *   its label has been printed (here, or marked as printed elsewhere);
 *   a typed-in sale that ships no parcel (walk-in, consignment, La Brisa, wholesale) at
 *     once, as there is no label to wait for - WhatsApp and resends do wait for theirs;
 *   and, as the net under both, one that has shipped without ever being counted - its
 *     label came out of some other printer, and the goods are gone all the same.
 */
export function onPicklist() {
  return (order) => {
    // A consignment slip that names its shop sells goods that left the rack when they were
    // sent to that shop; it comes off the shop's count (src/consignment.js), never the rack.
    // A slip from before shops were named was counted here and is left as it was.
    if (isConsignSale(order)) return false;
    if (order.channel === 'manual' && !sourceShips(order.source ?? String(order.id ?? '').split('-')[0])) return true;
    if (order.labelled) return true;
    return LEFT.has(order.stage);
  };
}
const LEFT = new Set(['shipping', 'delivered', 'completed']);

/**
 * Count these orders against the shelf, in one transaction: an order that has reached
 * the picklist is taken off once, a cancel puts back what was taken, an edit moves the
 * difference. Idempotent - run it as often as orders arrive.
 */
export async function syncWarehouse(orders, { now = Date.now(), update = updateDoc, printed, arranged } = {}) {
  // The 12.12 offer's end and its 3 months quota decide which contents an order takes;
  // this may run outside the web process, so it reads them itself.
  const promo = await readDoc(PROMO_DOC).catch(() => null);
  if (promo) { setPromoEnded(promo.endedAt ?? null); setCapsClosed(promo.caps?.closedAt ?? null); }
  orders = await withPrintTimes(orders, printed);
  // The shelf remembers what it counted, gifts included; an order read here without its
  // gifts would look edited and put them back. Unreadable gifts stop the count instead.
  orders = await withGifts(orders, { strict: true });
  void arranged;
  const ready = onPicklist();
  let moved = [];
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    const before = new Set(Object.entries(opened.orders).filter(([, o]) => !o.undone).map(([k]) => k));
    const out = applyOrders(opened, orders, { now, admit: ready, by: 'otomatis' });
    moved = out.moved;
    const taken = Object.entries(out.doc.orders).filter(([k, o]) => !o.undone && !before.has(k) && o.picked === Math.floor(now / 1000)).map(([k]) => k);
    const sold = applyConsignSales(out.doc, orders, { now, by: 'otomatis' });
    moved = [...moved, ...sold.moved];
    return recordPick(sold.doc, { at: Math.floor(now / 1000), by: 'otomatis', taken });
  }, emptyWarehouse());
  if (moved.length) invalidate('warehouse');
  return { moved };
}

/**
 * Labels came out (or something else moved orders on): read the week's orders and count
 * whatever reached the picklist. Never throws, never awaited by its caller.
 */
export function warehouseSweep() {
  const now = Math.floor(Date.now() / 1000);
  return ordersInRange({ since: now - 7 * 86400, until: now })
    .then((orders) => syncWarehouse(orders))
    .then(({ moved }) => { if (moved.length) console.log(`gudang: ${moved.length} gerakan dari picklist`); })
    .catch((error) => console.warn(`gudang: sapuan gagal - ${error.message}`));
}

/** A person's movement, in one transaction. */
export async function recordMove(input, { now = Date.now(), update = updateDoc } = {}) {
  // Assigned inside the transaction and read after it: a retried commit re-runs the
  // function on the fresh document, and only the run that committed is the one returned.
  let out = { record: null, duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    out = manualMove(opened, input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/** A supplier delivery, every line in one transaction. */
export async function recordReceipt(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { records: [], duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    out = receiveGoods(opened, input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/** A product's recipe set (or put back to built-in), in one transaction with the shelf. */
export async function saveRecipe(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { recipe: null, changed: false };
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    out = setRecipe(opened, input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  // The effective recipe is what Finance books cost of goods by. Never awaited: the
  // recipe is saved, and a Supabase that is down must not say otherwise.
  if (out.changed) void requestCatalogPublish(`isi produk ${input?.sku ?? ''} diubah`.trim());
  return out;
}

/**
 * An order refunded from the dashboard, or a typed-in sale deleted: if its goods had
 * left the shelf, it becomes a refund row on the Stok page. Never throws - the refund
 * itself has already happened, and the row is only a question about the shelf.
 */
export async function holdRefundFor({ channel, id, reason }, { now = Date.now(), update = updateDoc } = {}) {
  const key = `${channel}|${id}`;
  let held = false;
  try {
    await update(WAREHOUSE_DOC, (current) => {
      const opened = openWarehouse(current ?? emptyWarehouse(), { now });
      const out = holdRefund(opened, key, { at: Math.floor(now / 1000), reason, label: `${channel === 'manual' ? '' : `${channel} `}${id}` });
      held = Boolean(out.refunds);
      return held ? { ...opened, ...out } : opened;
    }, emptyWarehouse());
    if (held) invalidate('warehouse');
  } catch (error) {
    console.warn(`gudang: refund ${key} tidak tercatat - ${error.message}`);
  }
  return { held };
}

/** The answer to a refund row, in one transaction with the shelf. */
export async function decideRefund(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { records: [], duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    out = resolveRefund(opened, input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/** Goods sent from the rack to a consignment shop, every line in one transaction. */
export async function recordConsignSend(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { records: [], duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    out = sendToStore(openWarehouse(current ?? emptyWarehouse(), { now }), input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/** Goods pulled back from a shop, or a shop's count, in one transaction with the rack. */
export async function recordConsignMove(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { record: null, duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    out = storeMove(openWarehouse(current ?? emptyWarehouse(), { now }), input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/** A consignment shop added, changed or removed. */
export async function recordConsignStore(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { store: null, created: false };
  await update(WAREHOUSE_DOC, (current) => {
    out = saveStore(openWarehouse(current ?? emptyWarehouse(), { now }), input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

/**
 * A consignment slip deleted: its goods go back on the shop's count. Never throws - the
 * slip is already gone, and the count is only the shelf's side of it.
 */
export async function unsellConsign({ id, by = '' }, { now = Date.now(), update = updateDoc } = {}) {
  let moved = [];
  try {
    await update(WAREHOUSE_DOC, (current) => {
      const out = unsell(openWarehouse(current ?? emptyWarehouse(), { now }), `manual|${id}`, { now, by });
      moved = out.moved;
      return out.doc;
    }, emptyWarehouse());
    if (moved.length) invalidate('warehouse');
  } catch (error) {
    console.warn(`consignment: ${id} tidak dikembalikan ke toko - ${error.message}`);
  }
  return { moved };
}

let running = null;
/** A resend's confirmed stock swap, every line in one transaction. */
export async function recordSwap(input, { now = Date.now(), update = updateDoc } = {}) {
  let out = { records: [], duplicate: false };
  await update(WAREHOUSE_DOC, (current) => {
    const opened = openWarehouse(current ?? emptyWarehouse(), { now });
    out = swapGoods(opened, input, { now });
    return out.doc;
  }, emptyWarehouse());
  invalidate('warehouse');
  return out;
}

let queued = [];

/** An order arrived. Never throws, never awaited by the webhook that called it. */
export function warehouseAfterOrder(order, options = {}) {
  if (order) queued.push(order);
  if (running) return running;
  running = (async () => {
    try {
      while (queued.length) {
        const batch = queued;
        queued = [];
        const { moved } = await syncWarehouse(batch, options);
        if (moved.length) console.log(`gudang: ${batch.map((o) => o.id).join(', ')} - ${moved.length} gerakan`);
      }
    } catch (error) {
      console.warn(`gudang: gagal mencatat pesanan - ${error.message}`);
    } finally {
      running = null;
    }
  })();
  return running;
}

export function resetWarehouseRun() { running = null; queued = []; }

