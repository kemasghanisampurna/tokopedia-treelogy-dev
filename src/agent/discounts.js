import { shopifyGraphql } from '../shopify/client.js';
import { isShopifyConfigured } from '../shopify/config.js';
import { cached, invalidate } from '../cache.js';
import { witaToday, isOffered, toVoucher } from './catalog.js';

export { isOffered, toVoucher };

/**
 * Discount vouchers, read from Shopify.
 *
 * The codes the team makes in Shopify are the codes the bot may offer. They used to be typed
 * a second time into this dashboard, which meant two places to keep right and a bot that
 * could offer a code Shopify had already ended. Now this only reads: the dashboard lists
 * them and searches them, the bot is told the ones a buyer can use today, and creating or
 * changing one happens in Shopify, where it is checked against how checkout really works.
 *
 * Needs the `read_discounts` scope. Without it Shopify refuses the read, and that is reported
 * as its own state ("no_access") so the page can say exactly what to grant instead of looking
 * like an outage - and the bot is told the codes are unknown, never that there are none.
 */

/** Validated against the live 2026-07 Admin schema (`discountNodes`; `codeDiscountNodes` is deprecated). */
export const CODE_DISCOUNTS_QUERY = `query TreelogyCodeDiscounts($cursor: String) {
  discountNodes(first: 100, after: $cursor, query: "method:code", sortKey: CREATED_AT, reverse: true) {
    pageInfo { hasNextPage endCursor }
    nodes {
      id
      discount {
        __typename
        ... on DiscountCodeBasic { title summary status startsAt endsAt usageLimit asyncUsageCount context { __typename } codes(first: 3) { nodes { code } } }
        ... on DiscountCodeBxgy { title summary status startsAt endsAt usageLimit asyncUsageCount context { __typename } codes(first: 3) { nodes { code } } }
        ... on DiscountCodeFreeShipping { title summary status startsAt endsAt usageLimit asyncUsageCount context { __typename } codes(first: 3) { nodes { code } } }
        ... on DiscountCodeApp { title status startsAt endsAt usageLimit asyncUsageCount context { __typename } codes(first: 3) { nodes { code } } }
      }
    }
  }
}`;

const KINDS = {
  DiscountCodeBasic: 'amount_off',
  DiscountCodeBxgy: 'buy_x_get_y',
  DiscountCodeFreeShipping: 'free_shipping',
  DiscountCodeApp: 'app',
};
/** Who a code is for, from Shopify's own buyer selection. Anything not plainly "everyone" is held back. */
const AUDIENCES = { DiscountBuyerSelectionAll: 'everyone', DiscountCustomers: 'customers', DiscountCustomerSegments: 'segments' };
const STATUSES = { ACTIVE: 'active', SCHEDULED: 'scheduled', EXPIRED: 'expired' };
const STATUS_ORDER = { active: 0, scheduled: 1, expired: 2 };

/** A moment as the WITA calendar date the team reads. */
const date = (iso) => (iso ? witaToday(new Date(iso)) : null);

/** @returns {object|null} null for anything that is not a code a buyer could type */
export function normalizeDiscount(node) {
  const d = node?.discount;
  const codes = (d?.codes?.nodes ?? []).map((c) => c.code).filter(Boolean);
  if (!d || codes.length === 0) return null;
  return {
    id: String(node.id).split('/').pop(),
    code: codes[0],
    codes,
    name: d.title ?? codes[0],
    kind: KINDS[d.__typename] ?? 'other',
    summary: d.summary ?? '',
    status: STATUSES[d.status] ?? 'expired',
    audience: AUDIENCES[d.context?.__typename] ?? 'restricted',
    starts_at: date(d.startsAt),
    ends_at: date(d.endsAt),
    usage_limit: d.usageLimit ?? null,
    times_used: Number(d.asyncUsageCount) || 0,
  };
}

/** Every code discount, active first. Capped so an unusually large store cannot run away. */
export async function fetchDiscounts({ graphql = shopifyGraphql, max = 500 } = {}) {
  const rows = [];
  let cursor = null;
  do {
    const data = await graphql(CODE_DISCOUNTS_QUERY, { cursor });
    const page = data?.discountNodes;
    for (const node of page?.nodes ?? []) {
      const row = normalizeDiscount(node);
      if (row) rows.push(row);
    }
    cursor = page?.pageInfo?.hasNextPage ? page.pageInfo.endCursor : null;
  } while (cursor && rows.length < max);
  return rows
    .slice(0, max)
    .map((row, i) => ({ row, i }))
    .sort((a, b) => STATUS_ORDER[a.row.status] - STATUS_ORDER[b.row.status] || a.i - b.i)
    .map(({ row }) => row);
}

const TTL_MS = 60_000;
const STALE_MS = 10 * 60_000;
const KEY = 'agent:discounts';
const NO_ACCESS = /access scope|access denied|read_discounts|not approved/i;

/** The test runner never reaches Shopify (the deploy runs the suite with the live environment loaded). */
const testing = () => Boolean(process.env.NODE_TEST_CONTEXT);

let failure = null;
const FAILURE_MS = 60_000;

export const forgetDiscounts = () => { invalidate(KEY); failure = null; };

/**
 * @returns {Promise<{status: 'ok'|'no_access'|'unavailable'|'not_configured', items: object[], problem?: string}>}
 * Never rejects: the catalog and the dashboard page both read this and neither may fail with it.
 */
export async function loadDiscounts({ fetch = fetchDiscounts, configured = isShopifyConfigured, force = false } = {}) {
  if ((testing() && !force) || !configured()) return { status: 'not_configured', items: [] };
  // A refused read is remembered for a minute: the bot asks on every call, and asking Shopify
  // again and again for something it has just said no to helps nobody.
  if (failure && failure.until > Date.now() && !force) return { status: failure.status, items: [], problem: failure.problem };
  try {
    const items = await cached(KEY, TTL_MS, () => fetch(), { staleMs: STALE_MS });
    failure = null;
    return { status: 'ok', items };
  } catch (error) {
    const status = NO_ACCESS.test(error?.message ?? '') ? 'no_access' : 'unavailable';
    const problem = status === 'no_access'
      ? 'Shopify has not given this app the read_discounts permission'
      : 'Shopify could not be reached';
    console.warn(`agent: diskon Shopify tidak terbaca (${status}) - ${error?.message ?? error}`);
    failure = { status, problem, until: Date.now() + FAILURE_MS };
    return { status, items: [], problem };
  }
}
