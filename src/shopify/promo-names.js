import { shopifyGraphql } from './client.js';
import { PROMO } from '../promo.js';

/**
 * What the 12.12 offer changes on treelogy.com, and puts back when it ends.
 *
 * The variant names a buyer reads in the cart, at checkout and in the order email, and the
 * cart line under the Inside Out protocols (variant metafield custom.cart_item_description),
 * in English and in the Indonesian translation:
 *
 *   OMC-270-001                 "3 months"                  -> "3 months + 1 month free"
 *                               "3 bulan"                   -> "3 bulan + 1 bulan gratis"
 *   the two Inside Out variants "... + 30ml Moringa Oil"    -> "... + 60ml Moringa Oil"
 *                               "90 Capsules + 30ml Oil"    -> "90 Capsules + 60ml Oil"
 *
 * Every change records exactly what it replaced, so ending the offer restores those words
 * rather than guessing them back.
 */

export const PROMO_HANDLES = ['organic-moringa-capsules', 'moringa-inside-out-protocol', 'inside-out-moringa-protocol'];
const LOCALE = 'id';

const RENAMES = {
  'OMC-270-001': { en: () => '3 months + 1 month free', id: () => '3 bulan + 1 bulan gratis' },
  'Inside-Out-Protocol': { en: (s) => s.replace(/30\s*ml/i, '60ml'), id: (s) => s.replace(/30\s*ml/i, '60ml') },
  'Inside-Out-60-Protocol180+30': { en: (s) => s.replace(/30\s*ml/i, '60ml'), id: (s) => s.replace(/30\s*ml/i, '60ml') },
};

const PRODUCT = `query($handle: String!) {
  productByIdentifier(identifier: { handle: $handle }) {
    id
    handle
    variants(first: 20) {
      nodes {
        id
        sku
        selectedOptions { optionValue { id name } }
        label: metafield(namespace: "custom", key: "cart_item_description") { id type value }
      }
    }
  }
}`;

const TRANSLATIONS = `query($id: ID!, $locale: String!) {
  translatableResource(resourceId: $id) {
    translatableContent { key value digest }
    translations(locale: $locale) { key value }
  }
}`;

const OPTION_UPDATE = `mutation($productId: ID!, $option: OptionUpdateInput!, $values: [OptionValueUpdateInput!]) {
  productOptionUpdate(productId: $productId, option: $option, optionValuesToUpdate: $values) {
    userErrors { field message code }
  }
}`;

const PRODUCT_OPTIONS = `query($id: ID!) {
  product(id: $id) { options { id optionValues { id } } }
}`;

const METAFIELDS_SET = `mutation($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) { userErrors { field message code } }
}`;

const TRANSLATIONS_REGISTER = `mutation($resourceId: ID!, $translations: [TranslationInput!]!) {
  translationsRegister(resourceId: $resourceId, translations: $translations) {
    userErrors { field message code }
  }
}`;

const SCOPES = `{ currentAppInstallation { app { title apiKey } accessScopes { handle } } }`;

const ORDERS = `query($query: String!, $after: String) {
  orders(first: 100, after: $after, query: $query, sortKey: CREATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt tags lineItems(first: 50) { nodes { sku } } }
  }
}`;

const CAPS_POLL = `query($query: String!, $after: String) {
  orders(first: 100, after: $after, query: $query, sortKey: UPDATED_AT) {
    pageInfo { hasNextPage endCursor }
    nodes { id name createdAt updatedAt cancelledAt displayFinancialStatus lineItems(first: 50) { nodes { sku currentQuantity } } }
  }
}`;

const ENDED_FLAG = `mutation($metafields: [MetafieldsSetInput!]!) {
  metafieldsSet(metafields: $metafields) { metafields { id } userErrors { field message } }
}`;

const PRODUCT_ID = `query($handle: String!) { productByIdentifier(identifier: { handle: $handle }) { id } }`;

const TAGS_ADD = `mutation($id: ID!, $tags: [String!]!) {
  tagsAdd(id: $id, tags: $tags) { userErrors { field message } }
}`;

const fail = (where, errors) => {
  if (errors?.length) throw new Error(`${where}: ${errors.map((e) => e.message).join('; ')}`);
};

/** Which of the scopes the offer needs the token holds. */
export async function promoScopes(gql = shopifyGraphql) {
  const data = await gql(SCOPES);
  const have = new Set((data.currentAppInstallation?.accessScopes ?? []).map((s) => s.handle));
  const need = ['write_products', 'read_translations', 'write_translations', 'read_orders', 'write_orders'];
  const scopes = Object.fromEntries(need.map((s) => [s, have.has(s)]));
  // Which app the token belongs to, so a missing scope can be added to the right one.
  const app = data.currentAppInstallation?.app ?? null;
  return { scopes, missing: need.filter((s) => !have.has(s)), app: app && { title: app.title, clientId: app.apiKey } };
}

async function translationOf(gql, id, key) {
  const data = await gql(TRANSLATIONS, { id, locale: LOCALE });
  const res = data.translatableResource;
  const content = res?.translatableContent?.find((c) => c.key === key) ?? null;
  const translated = res?.translations?.find((t) => t.key === key)?.value ?? null;
  return { source: content?.value ?? null, translated };
}

/**
 * The changes the offer makes, read from the shop as it is now. Pure apart from the
 * reads: nothing is written. Each change carries both sides in both languages.
 */
export async function planPromoNames(gql = shopifyGraphql) {
  const changes = [];
  const seenValues = new Set();
  for (const handle of PROMO_HANDLES) {
    const product = (await gql(PRODUCT, { handle })).productByIdentifier;
    if (!product) continue;
    for (const variant of product.variants.nodes) {
      const rule = RENAMES[variant.sku];
      if (!rule) continue;
      const value = variant.selectedOptions?.[0]?.optionValue;
      if (value && !seenValues.has(value.id)) {
        seenValues.add(value.id);
        const t = await translationOf(gql, value.id, 'name');
        const to = rule.en(value.name);
        if (to !== value.name) {
          changes.push({
            kind: 'option', productId: product.id, handle, sku: variant.sku, id: value.id,
            from: value.name, to, idFrom: t.translated, idTo: t.translated ? rule.id(t.translated) : null,
          });
        }
      }
      const label = variant.label;
      if (label && /30\s*ml/i.test(label.value)) {
        const t = await translationOf(gql, label.id, 'value');
        changes.push({
          kind: 'label', productId: product.id, handle, sku: variant.sku, id: label.id, ownerId: variant.id, type: label.type,
          from: label.value, to: rule.en(label.value), idFrom: t.translated, idTo: t.translated ? rule.id(t.translated) : null,
        });
      }
    }
  }
  return changes;
}

async function optionIdOf(gql, productId, valueId) {
  const data = await gql(PRODUCT_OPTIONS, { id: productId });
  return data.product?.options?.find((o) => o.optionValues.some((v) => v.id === valueId))?.id ?? null;
}

/** Registers the Indonesian words against the source text as it now stands. */
async function translate(gql, id, key, value) {
  if (value == null) return;
  const t = await gql(TRANSLATIONS, { id, locale: LOCALE });
  const digest = t.translatableResource?.translatableContent?.find((c) => c.key === key)?.digest;
  if (!digest) throw new Error(`no ${key} to translate on ${id}`);
  const data = await gql(TRANSLATIONS_REGISTER, { resourceId: id, translations: [{ key, value, locale: LOCALE, translatableContentDigest: digest }] });
  fail(`translationsRegister ${id}`, data.translationsRegister.userErrors);
}

/**
 * Writes one side of each change: `forward` puts the offer's words in, otherwise the
 * recorded originals go back. Each change is tried on its own, so one refusal does not
 * leave the rest undone; the result says which went through.
 */
export async function writePromoNames(changes, { forward = true, gql = shopifyGraphql } = {}) {
  const results = [];
  for (const c of changes) {
    const en = forward ? c.to : c.from;
    const id = forward ? c.idTo : c.idFrom;
    try {
      if (c.kind === 'option') {
        const optionId = await optionIdOf(gql, c.productId, c.id);
        if (!optionId) throw new Error('option not found');
        const data = await gql(OPTION_UPDATE, { productId: c.productId, option: { id: optionId }, values: [{ id: c.id, name: en }] });
        fail('productOptionUpdate', data.productOptionUpdate.userErrors);
        await translate(gql, c.id, 'name', id);
      } else {
        const data = await gql(METAFIELDS_SET, { metafields: [{ ownerId: c.ownerId, namespace: 'custom', key: 'cart_item_description', type: c.type || 'single_line_text_field', value: en }] });
        fail('metafieldsSet', data.metafieldsSet.userErrors);
        await translate(gql, c.id, 'value', id);
      }
      results.push({ ...c, ok: true, en, idText: id });
    } catch (error) {
      results.push({ ...c, ok: false, en, idText: id, error: error.message });
    }
  }
  return results;
}

/**
 * Tags the offer's orders "12.12 offer": Shopify orders placed from the start (and before
 * the end, once there is one) with at least one of the offer's SKUs. Orders already
 * tagged are not asked for. Returns the orders tagged this time.
 */
export async function tagPromoOrders({ endedAt = null, gql = shopifyGraphql } = {}) {
  const since = new Date(PROMO.from * 1000).toISOString();
  const query = `created_at:>='${since}' -tag:'${PROMO.tag}'`;
  const skus = new Set(Object.keys(PROMO.recipes));
  const tagged = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const data = await gql(ORDERS, { query, after });
    for (const order of data.orders.nodes) {
      const at = Math.floor(Date.parse(order.createdAt) / 1000);
      if (at < PROMO.from || (endedAt != null && at >= endedAt)) continue;
      if (order.tags?.includes(PROMO.tag)) continue;
      if (!order.lineItems.nodes.some((l) => skus.has(String(l.sku ?? '').trim()))) continue;
      const res = await gql(TAGS_ADD, { id: order.id, tags: [PROMO.tag] });
      fail(`tagsAdd ${order.name}`, res.tagsAdd.userErrors);
      tagged.push(order.name);
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    after = data.orders.pageInfo.endCursor;
  }
  return tagged;
}


/**
 * Payment states in which an order's units count toward the quota (operator, 9 Dec 2026:
 * an order counts once it is paid). Refunded quantities leave through currentQuantity.
 * Lower case, as the webhook's financial_status writes them.
 */
export const PAID = new Set(['paid', 'partially_paid', 'partially_refunded', 'refunded']);

/**
 * The 3 months units in every Shopify order changed since `since` (ISO), for the quota:
 * the fallback for a webhook that never arrived. A cancelled or unpaid order counts nothing.
 */
export async function pollCapsOrders({ since, gql = shopifyGraphql } = {}) {
  const query = `created_at:>='${new Date(PROMO.from * 1000).toISOString()}' updated_at:>='${since}'`;
  const out = [];
  let after = null;
  for (let page = 0; page < 20; page++) {
    const data = await gql(CAPS_POLL, { query, after });
    for (const o of data.orders.nodes) {
      const units = o.cancelledAt || !PAID.has(String(o.displayFinancialStatus ?? '').toLowerCase()) ? 0 : o.lineItems.nodes
        .filter((l) => String(l.sku ?? '').trim() === PROMO.caps.sku)
        .reduce((n, l) => n + (Number(l.currentQuantity) || 0), 0);
      out.push({ id: o.id, name: o.name, at: Math.floor(Date.parse(o.createdAt) / 1000), updated: Date.parse(o.updatedAt) || 0, units });
    }
    if (!data.orders.pageInfo.hasNextPage) break;
    after = data.orders.pageInfo.endCursor;
  }
  return out;
}

/**
 * The flag both rollout themes read to drop every 12.12 element and show the usual page:
 * product.metafields.promo1212.ended on each of the offer's products. Every product is
 * tried; the ones that went through are returned with the errors of the rest.
 */
export async function flagPromoEnded({ skip = [], gql = shopifyGraphql } = {}) {
  const done = [];
  const errors = [];
  for (const handle of PROMO_HANDLES) {
    if (skip.includes(handle)) continue;
    try {
      const id = (await gql(PRODUCT_ID, { handle })).productByIdentifier?.id;
      if (!id) throw new Error(`${handle}: product not found`);
      const data = await gql(ENDED_FLAG, { metafields: [{ ownerId: id, namespace: 'promo1212', key: 'ended', type: 'boolean', value: 'true' }] });
      fail(`metafieldsSet ${handle}`, data.metafieldsSet.userErrors);
      done.push(handle);
    } catch (error) {
      errors.push(error.message);
    }
  }
  return { done, errors };
}
