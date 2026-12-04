import { fetchOrdersByIds } from '../omni.js';
import { fetchOrderByGid } from '../shopify/shop.js';
import { invalidate } from '../cache.js';
import { notifyCrash } from '../notify/telegram.js';
import { announceExpress } from '../alerts-express.js';
import { followAfterOrder } from '../stock-watch.js';
import { warehouseAfterOrder } from '../warehouse-run.js';
import { rememberOrder } from '../orders-source.js';

/**
 * What happens between a push arriving and the order being in our table.
 *
 * The push is treated as a rumour, never as data: all we take from it is which order
 * changed. The order is then re-read from the platform over our own signed connection,
 * so a forged or replayed push can at worst make us look up an order we already own.
 */

/**
 * Re-read the one order the push named.
 *
 * Shopify is addressed by GID rather than searched, because its orders have no batch
 * read by id and scanning sixty days of history per push would spend hundreds of orders'
 * worth of API budget to find one.
 */
async function readOrder({ channel, id, gid }) {
  if (channel === 'shopify') return gid ? fetchOrderByGid(gid) : null;

  const { orders } = await fetchOrdersByIds([{ channel, id }]);
  // Matched on id alone for the TikTok account, because one push covers two storefronts:
  // an order pushed as TikTok Shop is very often a Tokopedia order, and insisting the
  // channel match would silently drop every Tokopedia sale.
  if (channel === 'shopee') return orders.find((o) => o.id === id && o.channel === 'shopee') ?? null;
  return orders.find((o) => o.id === id && o.channel !== 'shopee' && o.channel !== 'shopify') ?? null;
}

export async function handlePush(push) {
  let outcome;
  try {
    outcome = await handleVerifiedPush(push);
    // A push accepted without a matching signature is still acted on - the order is
    // re-read either way - but it is never allowed to look like a verified one.
    if (push.unverified) outcome = { ...outcome, status: `${outcome.status} · tak-terverifikasi` };
  } catch (error) {
    // A crash here would answer the platform with a 500 and nothing else; say so.
    await notifyCrash({ source: `webhook ${push.channel}`, error });
    throw error;
  }
  if (outcome.status === 'failed') {
    await notifyCrash({ source: `webhook ${push.channel}`, error: outcome.error });
  }
  return outcome;
}

async function handleVerifiedPush({ channel, id, gid = null, reason = 'push' }) {
  if (!id && !gid) return { status: 'ignored', reason: 'tanpa nomor pesanan' };

  // One call per push is what realtime costs: the dashboard reads orders from the
  // database, so a push is the moment a stage changes from "to_ship" to "shipping", and
  // skipping the read would mean the screen shows yesterday's state until the next sweep.
  const order = await readOrder({ channel, id, gid });
  if (!order) return { status: 'ignored', reason: 'pesanan tidak ditemukan di platform' };
  const saved = await rememberOrder(order, { source: `webhook:${channel}` });
  const stored = !saved?.error;

  // Once the order is in the database the push has done what only a push can do. What
  // follows is follow-up, and the sweep retries it from the stored order anyway. A
  // follow-up failure must not crash the push into a 500: Shopify deletes a subscription
  // after 8 consecutive failures. `stored` is what lets statusFor answer 200 while still
  // reporting the failure.
  try {
    await afterStored(order);
    const outcome = { status: stored ? 'stored' : 'ignored', id: order.id, stage: order.stage };
    console.log(`webhook/${channel}: ${order.id} ${reason} -> ${outcome.status}`);
    return stored ? { ...outcome, stored } : outcome;
  } catch (error) {
    if (!stored) throw error;
    return { status: 'failed', stored, id: order.id, error: `pesanan tersimpan, tindak lanjut gagal: ${error.message}` };
  }
}

/** Everything a push does after the order is read and stored: alerts and stock. */
async function afterStored(order) {
  // A driver may already be on the way for this one. The useful window is minutes, and it
  // rings once per order however many times the platform pushes it.
  await announceExpress(order);

  /*
   * What just left the shelf comes off every channel, not only the one it sold on.
   *
   * Deliberately not awaited. The order is already stored, the platform wants its 200
   * quickly, and a catalogue read plus a few stock writes is seconds - seconds of a
   * marketplace waiting to be told we heard it. It swallows its own failures; the
   * half-hourly run reads the stored order again and finishes the job either way.
   */
  void followAfterOrder(order);
  // And the real shelf, kept apart: an order that has shipped comes off the warehouse by
  // its recipe. It never touches a marketplace.
  void warehouseAfterOrder(order);

  // The order has just changed in the database, so every cached list of orders is now a
  // description of the past: without this the screen keeps serving the snapshot from
  // before the push, and an order paid at 15:18 could sit unseen until somebody happened
  // to load the page twice.
  invalidate('orders');
}

/**
 * Which HTTP status a push gets back.
 *
 * Only a genuine, retryable failure returns 5xx. Everything else is a 200, because the
 * platforms read a non-2xx as "deliver it again" and a stream of them gets the whole push
 * channel suspended - which would cost us far more orders than the one we could not save.
 */
// A failure after the order is stored is still a 200: a redelivery would only repeat the
// failed follow-up, and enough non-2xx in a row makes the platform drop the subscription.
export const statusFor = (outcome) => (outcome.status === 'failed' && !outcome.stored ? 500 : 200);
