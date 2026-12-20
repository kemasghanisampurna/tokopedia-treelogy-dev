import { serveAgent } from '../src/agent-api.js';
import { cleanLookup, lookupOrders } from '../src/order-status.js';

/**
 * Where a buyer's order and parcel are, for the Qontak WhatsApp bot (action `get_order_status`).
 *
 *   POST /api/order-status   { order_id }  or  { resi }  or  { name, phone?, date?, channel? }
 *   -> 200 { ok, summary, next_step, found, count, is_ambiguous, needs_confirmation, confidence, orders[] }
 *
 * `summary` is what is true and `next_step` is what to do about it, first on purpose: the model
 * reading it starts at the top. Reads our own orders; the live parcel position comes from Klik Resi
 * (see src/order-status.js for what is paid for and what is not). Same `x-api-key` as the payment
 * endpoints. Buyer phone, email and address are never in the answer. Every answer, success or
 * failure, has the shape src/agent-api.js describes.
 */
export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'order-status', methods: ['POST'],
    run: async (ctx) => {
      const question = cleanLookup(await ctx.json(), { now: deps.now?.() });
      ctx.note({ by: question.orderId ? 'order_id' : question.resi ? 'resi' : 'name', channel: question.channel || undefined });
      return { body: await lookupOrders(question, deps) };
    },
  });
}
