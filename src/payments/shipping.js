import crypto from 'node:crypto';
import { shopifyGraphql } from '../shopify/client.js';
import { cached } from '../cache.js';

/**
 * Shipping for a basket and an address, as Shopify itself would quote it at checkout.
 *
 * draftOrderCalculate runs the store's shipping profiles and zones (flat rate per region,
 * free above the threshold, the promo/gift profiles) without creating anything. Asking
 * Shopify means a change to a rate or a profile in the admin is the only place to make it.
 * Validated against the Admin GraphQL schema (2026-07); needs write_draft_orders.
 */

export const SHIPPING_RATES_MUTATION = `
mutation TreelogyShippingRates($input: DraftOrderInput!) {
  draftOrderCalculate(input: $input) {
    calculatedDraftOrder {
      lineItemsSubtotalPrice { shopMoney { amount currencyCode } }
      availableShippingRates { handle title price { amount currencyCode } }
    }
    userErrors { field message }
  }
}`;

/** Shopify refused the address or the basket: the message is Shopify's own. */
export class ShippingError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ShippingError';
  }
}

/**
 * @param {{lines: {variantId: string, quantity: number}[], address: object}} input
 * @returns {Promise<{handle: string, title: string, amount: number}[]>} rupiah, as Shopify lists them
 */
const RATES_TTL_MS = 5 * 60_000;
const RATES_STALE_MS = 30 * 60_000;

/**
 * Shipping for a basket and a place, asked of Shopify at most once in five minutes: the same
 * basket to the same city is the same answer, and the bot asks again whenever the buyer changes
 * their mind. An answer a little old is still served if Shopify is slow, because a rate that was
 * right five minutes ago beats a buyer being told to wait. Only used with the real Shopify; a
 * caller that injects its own `graphql` (a test) is never cached.
 */
export function fetchShippingRates(input, options = {}) {
  const useCache = options.cache ?? !options.graphql;
  if (!useCache) return fetchShippingRatesUncached(input, options);
  const { lines, address } = input;
  const key = crypto.createHash('sha256').update(JSON.stringify([
    [...lines].map((l) => `${l.variantId}x${l.quantity}`).sort(),
    [address.city, address.province, address.zip, address.country || 'ID'].map((v) => String(v ?? '').trim().toLowerCase()),
  ])).digest('hex').slice(0, 32);
  return cached(`shipping:${key}`, RATES_TTL_MS, () => fetchShippingRatesUncached(input, options), { staleMs: RATES_STALE_MS });
}

export async function fetchShippingRatesUncached({ lines, address }, { graphql = shopifyGraphql } = {}) {
  const [firstName, ...rest] = String(address.name ?? '').split(' ').filter(Boolean);
  const shippingAddress = {
    address1: address.address1 || undefined,
    address2: address.address2 || undefined,
    city: address.city,
    province: address.province,
    zip: address.zip,
    countryCode: address.country || 'ID',
    firstName: firstName || undefined,
    lastName: rest.join(' ') || undefined,
    phone: address.phone ? `+${address.phone}` : undefined,
  };
  const input = { lineItems: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })), shippingAddress };
  const data = await graphql(SHIPPING_RATES_MUTATION, { input });
  const result = data?.draftOrderCalculate;
  const errors = result?.userErrors ?? [];
  if (errors.length) throw new ShippingError(errors.map((e) => e.message).join('; '));
  return (result?.calculatedDraftOrder?.availableShippingRates ?? []).map((r) => ({
    handle: r.handle,
    title: r.title,
    amount: Math.round(Number(r.price?.amount ?? 0)),
  }));
}
