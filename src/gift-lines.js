/**
 * Gifts added to a marketplace order from the dashboard, as goods.
 *
 * A gift is not something the buyer bought: it is not on the platform's order, it carries
 * no price, and it never reaches the money - omzet, Jurnal and the forecast read
 * `order.lines` and `order.finance` and never see it. It is something the packer puts in
 * the box, so it comes off the shelf like any other jar. Everything that measures the
 * box - the warehouse (claims, shortages, what leaves at the picklist), the packer's
 * sheet and the hand-out board - reads goods through `goodsLinesOf`, which is the order's
 * own lines plus its gifts.
 *
 * Pure and import-free, so the warehouse can use it without pulling in the store.
 */

/** The channels a gift can be added to (the user's ask, 3 Dec 2026). */
export const GIFT_CHANNELS = new Set(['tokopedia', 'tiktok_shop', 'shopee']);

/** Stages in which the parcel is still to be packed. */
export const GIFT_STAGES = new Set(['unpaid', 'to_ship']);

/** An order's gifts as lines: {sku, name, variant, qty, gift: true}. */
export function giftLinesOf(order) {
  if (!Array.isArray(order?.gifts)) return [];
  return order.gifts
    .filter((g) => g && g.sku && Number.isInteger(Number(g.qty)) && Number(g.qty) > 0)
    .map((g) => ({ sku: String(g.sku), name: String(g.name ?? g.sku), variant: String(g.variant ?? ''), qty: Number(g.qty), gift: true }));
}

/** What goes into the box: the order's own lines, then its gifts. */
export const goodsLinesOf = (order) => [...(order?.lines ?? []), ...giftLinesOf(order)];
