import { VARIANT_MAP } from './catalog.js';

/**
 * One name per product, whichever endpoint says it.
 *
 * The catalog names a product the way the bot should say it ("Moringa Capsules 90 kapsul
 * (1 bulan)"). Shopify's own titles differ ("Organic Moringa Capsules" + "1 month") and carry
 * stray double spaces, and an order line used to drop the variant altogether. So a line is
 * looked up in the catalog - by SKU for an order, by variant id for a basket - and takes the
 * catalog's name; anything the catalog does not know keeps its own, tidied.
 */

/** Spacing from Shopify's titles ("Up to  30 servings") collapsed. */
export const tidyText = (text) => String(text ?? '').replace(/\s+/g, ' ').trim();

const BY_SKU = new Map(VARIANT_MAP.map((row) => [row.sku.toUpperCase(), row]));
const BY_ID = new Map(VARIANT_MAP.map((row) => [String(row.id), row]));

/** @returns {{key: string|null, name: string}} */
export function displayName({ sku, variantId, name, variant } = {}) {
  const row = BY_SKU.get(String(sku ?? '').trim().toUpperCase())
    ?? BY_ID.get(String(variantId ?? '').split('/').pop());
  if (row) return { key: row.key, name: row.name };
  const title = tidyText(name);
  const option = tidyText(variant);
  return { key: null, name: option && option !== 'Default Title' && title ? `${title} - ${option}` : title };
}
