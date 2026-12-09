/**
 * The 12.12 offer, as the warehouse and the dashboard see it.
 *
 * From 10 Dec 2026 00:01 WITA, treelogy.com sells two packs with more in the box than
 * their usual contents (operator, 9 Dec 2026):
 *
 *   Moringa Capsules 3 months (OMC-270-001)   3 months + 1 month free = 360 capsules,
 *                                              shipped as two 180-capsule tins
 *   Inside Out Protocol (90 + oil)             the oil is 60 mL instead of 30 mL
 *   Inside Out Protocol 60 Days (180 + oil)    the oil is 60 mL instead of 30 mL
 *
 * Only Shopify orders get it: the marketplaces sell the same SKUs without the offer. An
 * order belongs to the offer by when it was placed, not when it reaches the picklist, so
 * an order from the evening of the 12th packed on the 13th still ships the offer's goods.
 *
 * There is no end date: a person ends it on the Stok page, and from that moment new
 * orders take the usual contents again. The 3 mL oil gift stays its own gift line.
 *
 * The free month has a quota of its own (operator, 9 Dec 2026): 1850 units of 3 months.
 * Counted from Shopify's order webhooks the moment they arrive (src/promo-run.js); the
 * order that reaches the quota closes it, and every 3 months order placed after that is
 * the usual 3 months again - name, page and warehouse. Orders placed before the close
 * keep the free month even if they land a few units past 1850: the buyer saw the offer.
 */

export const PROMO = Object.freeze({
  id: '1212-2026',
  name: '12.12',
  tag: '12.12 offer',
  from: Math.floor(Date.parse('2026-12-10T00:01:00+08:00') / 1000),
  channels: Object.freeze(['shopify']),
  recipes: Object.freeze({
    'OMC-270-001': { 'M-037': 2 },
    'Inside-Out-Protocol': { 'M-036': 1, 'M-039': 1 },
    'Inside-Out-60-Protocol180+30': { 'M-037': 1, 'M-039': 1 },
  }),
  caps: Object.freeze({ sku: 'OMC-270-001', quota: 1850 }),
});

export const PROMO_DOC = 'promo/1212.json';

/**
 * When a person ended the offer, epoch seconds, or null while it runs. Kept here so the
 * warehouse can stay a pure function of its document: the runner loads it from the store
 * on start and on every tick, and the end action sets it the moment it is saved.
 */
let endedAt = null;
export const setPromoEnded = (at) => { endedAt = Number(at) > 0 ? Math.floor(Number(at)) : null; };
export const promoEndedAt = () => endedAt;

/** When the 3 months quota closed, epoch seconds, or null while it is open. */
let capsClosedAt = null;
export const setCapsClosed = (at) => { capsClosedAt = Number(at) > 0 ? Math.floor(Number(at)) : null; };
export const capsClosedAtNow = () => capsClosedAt;

/** Whether a line of this SKU, in an order placed at `at`, still has the offer. */
export function skuInOffer(sku, at) {
  if (!(sku in PROMO.recipes)) return false;
  return !(sku === PROMO.caps.sku && capsClosedAt != null && Number(at) >= capsClosedAt);
}

/** Whether an order is one the offer applies to. */
export function inPromo(order) {
  if (!order || !PROMO.channels.includes(order.channel)) return false;
  const at = Number(order.createdAt);
  if (!(at >= PROMO.from)) return false;
  return endedAt == null || at < endedAt;
}

const MERGED = new WeakMap();
const MERGED_NO_CAPS = new WeakMap();
const EMPTY = {};

/**
 * The recipes an order is counted by: the page's edits, with the offer's contents on top
 * when the order is in the offer. The same object for the same edits, so callers that
 * cache by identity keep doing so.
 */
export function recipesForOrder(edited, order) {
  const base = edited && typeof edited === 'object' ? edited : EMPTY;
  if (!inPromo(order)) return base;
  const caps = skuInOffer(PROMO.caps.sku, order.createdAt);
  const cache = caps ? MERGED : MERGED_NO_CAPS;
  let merged = cache.get(base);
  if (!merged) {
    merged = { ...base };
    for (const [sku, recipe] of Object.entries(PROMO.recipes)) {
      if (sku === PROMO.caps.sku && !caps) continue;
      merged[sku] = { ...recipe };
    }
    cache.set(base, merged);
  }
  return merged;
}

/** Where the offer stands at `now` (ms): upcoming, live or ended. */
export function promoPhase(now = Date.now()) {
  const at = Math.floor(now / 1000);
  if (endedAt != null && at >= endedAt) return 'ended';
  return at >= PROMO.from ? 'live' : 'upcoming';
}
