import { shopifyGraphql } from '../shopify/client.js';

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
export async function fetchShippingRates({ lines, address }, { graphql = shopifyGraphql } = {}) {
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
