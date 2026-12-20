import { serveAgent } from '../src/agent-api.js';
import { requestOrderChange } from '../src/agent/team-requests.js';

/**
 * A buyer asks to change an order that has not left yet: a new address, or different products.
 *
 *   POST /api/order-change-request   { order_id, type: "address" | "items", shipping_address? { address1, city, province, zip, name?, phone? },
 *                                      items? [{ key|name|variant_id, quantity }], note?, phone? (last digits of the number on the order) }
 *   -> 200 { ok, accepted, change_id?, order_id, customer_message, next_step }
 *
 * Only an order that is paid and not yet with a courier ("to ship") is accepted. The request is written
 * down, the team is told on Telegram with what to change, and the buyer is told it was noted. A parcel
 * already shipped gets `accepted: false` and the sentence that says the courier has to be reached.
 * Same `x-api-key` as the other agent endpoints; every answer has the shape src/agent-api.js describes.
 */
export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'order-change-request', methods: ['POST'],
    run: async (ctx) => {
      const body = await ctx.json();
      ctx.note({ type: body?.type });
      const out = await requestOrderChange(body, deps);
      ctx.note({ accepted: out.accepted, change_id: out.change_id });
      return { body: out };
    },
  });
}
