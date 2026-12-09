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
 * It ends at whichever comes first: 14 Dec 23:59 WITA, the quota below, or a person
 * pressing End on the Stok page. From that moment new orders take the usual contents. The 3 mL oil gift stays its own gift line.
 *
 * The offer has a quota (operator, 9 Dec 2026): 1850 units of Capsules 3 months in paid
 * orders, counted from Shopify's order webhooks the moment an order is paid
 * (src/promo-run.js); an unpaid order counts nothing until it is paid. The order that
 * reaches it ends the whole offer at that second, Inside Out included, exactly as if a
 * person had pressed End: names, both rollout themes and the warehouse go back to normal.
 * Orders placed before that keep the offer even if they land a few units past 1850: the
 * buyer saw it.
 */

export const PROMO = Object.freeze({
  id: '1212-2026',
  name: '12.12',
  tag: '12.12 offer',
  from: Math.floor(Date.parse('2026-12-10T00:01:00+08:00') / 1000),
  // The last moment of the offer (operator, 9 Dec 2026): 14 Dec 23:59 WITA.
  until: Math.floor(Date.parse('2026-12-14T23:59:00+08:00') / 1000),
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

/** 3 months units counted toward the quota so far, for the header and the Stok page. */
let capsUnits = 0;
export const setCapsUnits = (n) => { capsUnits = Math.max(0, Math.floor(Number(n) || 0)); };
export const capsUnitsNow = () => capsUnits;

/** Whether an order is one the offer applies to. */
export function inPromo(order) {
  if (!order || !PROMO.channels.includes(order.channel)) return false;
  const at = Number(order.createdAt);
  if (!(at >= PROMO.from)) return false;
  return at < PROMO.until && (endedAt == null || at < endedAt);
}

const MERGED = new WeakMap();
const EMPTY = {};

/**
 * The recipes an order is counted by: the page's edits, with the offer's contents on top
 * when the order is in the offer. The same object for the same edits, so callers that
 * cache by identity keep doing so.
 */
export function recipesForOrder(edited, order) {
  const base = edited && typeof edited === 'object' ? edited : EMPTY;
  if (!inPromo(order)) return base;
  let merged = MERGED.get(base);
  if (!merged) {
    merged = { ...base };
    for (const [sku, recipe] of Object.entries(PROMO.recipes)) merged[sku] = { ...recipe };
    MERGED.set(base, merged);
  }
  return merged;
}

/**
 * The offer's packs as the worklists badge and filter them (operator, 10 Dec 2026): on
 * Process and Labels the team sees which parcels take the offer's contents, and can take
 * those first. The SKUs are the recipe keys above, so a badge never disagrees with what
 * the warehouse books.
 */
export const PROMO_PACKS = Object.freeze([
  Object.freeze({ id: 'caps', label: '12.12 Capsules 270', note: '360 capsules: two 180-capsule tins', skus: Object.freeze(['OMC-270-001']) }),
  Object.freeze({ id: 'io', label: '12.12 Inside Out', note: 'Moringa Oil 60 mL instead of 30 mL', skus: Object.freeze(['Inside-Out-Protocol', 'Inside-Out-60-Protocol180+30']) }),
]);

/** The offer packs an order holds: none unless the order is in the offer. */
export function promoPacksOf(order) {
  if (!inPromo(order)) return [];
  const sold = new Set();
  for (const line of order.lines ?? []) {
    if ((Number(line?.qty) || 0) > 0) sold.add(String(line.sku ?? '').trim());
  }
  return PROMO_PACKS.filter((pack) => pack.skus.some((sku) => sold.has(sku)));
}

/** Where the offer stands at `now` (ms): upcoming, live or ended. */
export function promoPhase(now = Date.now()) {
  const at = Math.floor(now / 1000);
  if (at >= PROMO.until || (endedAt != null && at >= endedAt)) return 'ended';
  return at >= PROMO.from ? 'live' : 'upcoming';
}
