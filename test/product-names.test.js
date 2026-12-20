import test from 'node:test';
import assert from 'node:assert/strict';
import { VARIANT_MAP } from '../src/agent/catalog.js';
import { displayName, tidyText } from '../src/agent/product-names.js';
import { priceBasket } from '../src/payments/checkout.js';
import { cleanTrackerMessage } from '../src/order-status.js';

/**
 * One product, one name - in the catalog, in a quote, on a payment link and in an order's
 * status. They used to be three: "Moringa Capsules 90 kapsul (1 bulan)" from the catalog,
 * "Organic Moringa Capsules - 1 month" from a quote and "Organic Moringa Capsules" (the
 * variant dropped) from an order, so the buyer was told three names for what they bought.
 */

test('every catalog row is pinned to the SKU Shopify gives that variant', () => {
  for (const row of VARIANT_MAP) assert.ok(row.sku, `${row.key} has no sku`);
  assert.equal(new Set(VARIANT_MAP.map((r) => r.sku.toUpperCase())).size, VARIANT_MAP.length, 'two rows share a sku');
});

test('an order line is named the way the catalog names it, found by SKU', () => {
  const out = displayName({ sku: 'OMC-270-001', name: 'Organic Moringa Capsules', variant: '3 months' });
  assert.deepEqual(out, { key: 'kapsul_270', name: 'Moringa Capsules 270 kapsul (3 bulan)' });
  assert.equal(displayName({ sku: 'omc-90-001' }).key, 'kapsul_90', 'a SKU is matched however it is cased');
});

test('a quote line is named the same way, found by variant id', () => {
  assert.deepEqual(displayName({ variantId: 'gid://shopify/ProductVariant/44527085617340', name: 'Organic Moringa Capsules', variant: '1 month' }),
    { key: 'kapsul_90', name: 'Moringa Capsules 90 kapsul (1 bulan)' });
  assert.equal(displayName({ variantId: 44527085617340 }).key, 'kapsul_90');
});

test('something not in the catalog keeps its own name, with the variant added and the spacing tidied', () => {
  assert.deepEqual(displayName({ sku: 'GFT-MYST-001', name: 'Mystery  Gift', variant: 'Default Title' }), { key: null, name: 'Mystery Gift' });
  assert.equal(displayName({ sku: 'X-1', name: 'Organic Moringa  Cold-Pressed Seed Oil', variant: '30  ml' }).name, 'Organic Moringa Cold-Pressed Seed Oil - 30 ml');
  assert.equal(displayName({ name: 'Bamboo Scoop', variant: 'Default Title' }).name, 'Bamboo Scoop');
  assert.equal(displayName({}).name, '');
});

test('double spaces from Shopify never reach the customer', () => {
  assert.equal(tidyText(' Up to  30   servings '), 'Up to 30 servings');
});

test('a basket is priced under the catalog name', async () => {
  const variants = async () => [{ id: 'gid://shopify/ProductVariant/47255408378044', title: '3 months', price: '1145000.00', inventoryPolicy: 'CONTINUE', product: { title: 'Organic Moringa Capsules', status: 'ACTIVE' } }];
  const { items } = await priceBasket([{ variantId: 'gid://shopify/ProductVariant/47255408378044', quantity: 1 }], { variants });
  assert.equal(items[0].name, 'Moringa Capsules 270 kapsul (3 bulan)');
});

// --- P9: what the courier wrote, made readable ---

test('courier prose loses its internal codes', () => {
  assert.equal(cleanTrackerMessage('Paket akan dikirimkan ke JKT_GATEWAY. Mobil.'), 'Paket akan dikirimkan ke hub Jakarta.');
  assert.equal(cleanTrackerMessage('Paket tiba di DPS_GATEWAY'), 'Paket tiba di hub Denpasar');
  assert.equal(cleanTrackerMessage('Paket tiba di XYZ_GATEWAY. Pesawat.'), 'Paket tiba di hub XYZ.');
  assert.equal(cleanTrackerMessage('Paketmu dalam penerbangan menuju kota tujuan'), 'Paketmu dalam penerbangan menuju kota tujuan');
  assert.equal(cleanTrackerMessage('  '), '');
});
