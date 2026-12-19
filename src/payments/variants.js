import { shopifyGraphql } from '../shopify/client.js';

/**
 * Variant titles and prices straight from Shopify, so a total is never something the
 * caller says. Validated against the Admin GraphQL schema (2026-07); needs read_products.
 */

export const VARIANTS_QUERY = `
query TreelogyPaymentVariants($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on ProductVariant {
      id
      title
      sku
      price
      inventoryPolicy
      inventoryQuantity
      product { title status }
    }
  }
}`;

/** @returns {Promise<Array<object|null>>} one entry per id, null where Shopify has no such variant */
export async function fetchVariants(ids) {
  const data = await shopifyGraphql(VARIANTS_QUERY, { ids });
  return ids.map((_, i) => data.nodes?.[i]?.id ? data.nodes[i] : null);
}
