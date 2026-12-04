import { PREFIXES, orderPrefix } from './prefix.js';

/**
 * Where a sale came from, and what that means for how it is paid.
 *
 * One table, so "how is a wholesale order settled" has a single answer and a way to check
 * it. Only the facts this app itself uses live here: the label, the payment term printed on
 * an invoice, and whether the platform already took the money.
 */

/**
 * @typedef {object} Source
 * @property {string} label      how the business names it
 * @property {number} termDays   payment term
 * @property {boolean} autoPaid  settled by the platform before it ships, so printed as paid
 */

/** @type {Record<string, Source>} */
export const SOURCES = {
  // Marketplaces and the web shop collect the money themselves.
  SP: { label: 'Shopee', termDays: 14, autoPaid: true },
  TP: { label: 'Tokopedia', termDays: 14, autoPaid: true },
  // TikTok Shop settles through the same account as Tokopedia.
  TT: { label: 'TikTok Shop', termDays: 14, autoPaid: true },
  SHF: { label: 'Website', termDays: 14, autoPaid: true },
  WA: { label: 'Website', termDays: 14, autoPaid: true },
  WX: { label: 'Website', termDays: 14, autoPaid: true },

  // Everything below is paid later, by transfer or in person, so the term is a week, not
  // a fortnight: these are the ones that need chasing.
  CS: { label: 'Consignment', termDays: 7, autoPaid: false },
  WS: { label: 'Wholesale', termDays: 7, autoPaid: false },
  LB: { label: 'La Brisa', termDays: 7, autoPaid: false },
  DP: { label: 'WhatsApp', termDays: 7, autoPaid: false },
  DW: { label: 'Walk in', termDays: 7, autoPaid: false },
  // A resend is not a sale and carries no payment. It is here because every typed-in
  // source is read through this table - the form reads the term to draw a due date - and a
  // source missing from it is a source that throws on the way in.
  RS: { label: 'Resend', termDays: 7, autoPaid: false },
};

/**
 * The source record for an order.
 *
 * Falls back to the website's treatment rather than throwing, because an order that
 * cannot be classified is still a real sale; the prefix table is what keeps it from
 * having to guess.
 */
export function sourceOf(order) {
  const prefix = orderPrefix(order);
  return SOURCES[prefix] ?? SOURCES.SHF;
}

/** @returns {number} payment term in days. */
export const termDaysFor = (order) => sourceOf(order).termDays;

/** @returns {boolean} whether the platform already took the money. */
export const isAutoPaid = (order) => sourceOf(order).autoPaid;

/**
 * Every prefix in the code table is covered here, and nothing extra.
 *
 * Exported rather than asserted at import time so the check is a test, not a crash on a
 * production box.
 */
export const uncoveredPrefixes = () => Object.keys(PREFIXES).filter((p) => !SOURCES[p]);
