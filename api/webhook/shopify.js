import { readRawBody, verifyShopify } from '../../src/webhooks/verify.js';
import { handlePush, statusFor } from '../../src/webhooks/handle.js';
import { loadShopifyConfig } from '../../src/shopify/config.js';
import { shopifyPushOrder } from '../../src/webhooks/shopify-push.js';

/**
 * Shopify webhook receiver for orders/paid and orders/edited.
 *
 * Shopify posts the whole order, but only its id is used: the order is re-read through
 * the Admin API so the numbers that reach the books come from a call we signed. Shopify
 * retries a failed delivery on its own schedule for up to 48 hours, which is the safety
 * net for a deploy that happened mid-push.
 */

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end('method not allowed');
  }

  let raw;
  try {
    raw = await readRawBody(req);
  } catch (error) {
    res.statusCode = 400;
    return res.end(error.message);
  }

  const config = loadShopifyConfig();
  // An app's own subscriptions are signed with its client secret; webhooks made in the
  // admin's Notifications page are signed with the secret shown there. Either will do.
  const header = req.headers['x-shopify-hmac-sha256'];
  let check = verifyShopify({ rawBody: raw, header, secret: config.clientSecret });
  if (!check.ok && config.webhookSecret) check = verifyShopify({ rawBody: raw, header, secret: config.webhookSecret });
  if (!check.ok) {
    console.warn('webhook/shopify: tanda tangan ditolak');
    res.statusCode = 401;
    return res.end('invalid signature');
  }

  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    res.statusCode = 400;
    return res.end('bad json');
  }
  const order = shopifyPushOrder(body);
  // The 12.12 quota counts this order now, not on the next poll (src/promo-run.js).
  import('../../src/promo-run.js').then((m) => m.noteWebhookOrder(order)).catch((error) => console.warn(`promo: webhook - ${error.message}`));

  // The webhook body is REST-shaped; `admin_graphql_api_id` is the GID the Admin API
  // wants, and the numeric id only becomes one by string surgery, so prefer the former.
  const gid = order.admin_graphql_api_id || (order.id ? `gid://shopify/Order/${order.id}` : null);
  const outcome = await handlePush({
    channel: 'shopify', id: order.name ?? '', gid,
    reason: req.headers['x-shopify-topic'] ?? 'order',
  });

  res.statusCode = statusFor(outcome);
  res.end(outcome.status);
}
