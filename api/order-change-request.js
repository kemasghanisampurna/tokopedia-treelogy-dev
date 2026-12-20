import { serveAgent } from '../src/agent-api.js';
import { handleChangeRequest } from '../src/agent/change-requests.js';
import { sweepSoon } from '../src/agent/request-sweep.js';

/**
 * A buyer asks to change an order that has not left yet (Qontak action `change_order`).
 *
 *   POST /api/order-change-request   flat JSON, every value a string (Qontak sends nothing else):
 *     order_id, type (address | items), phone_last4, recipient_name, recipient_phone, address1, district, city, province, zip,
 *     new_items (a JSON string: [{"key":"kapsul_180","quantity":"1"}]), note, idempotency_key
 *   -> 200 { ok, request_id, result, error_code, retryable, customer_message, next_step, data }
 *      result: accepted | duplicate | rejected | needs_info | not_found | failed
 *      next_step: SEND_MESSAGE_ONLY | SEND_MESSAGE_THEN_HANDOVER | ASK_CUSTOMER
 *
 * Nothing is changed: the request is recorded and the team told. Guards, vocabulary and examples are in
 * docs/agent-requests.md. Same `x-api-key` as the other agent endpoints (401 is the only 4xx a caller can cause).
 */
export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'order-change-request', methods: ['POST'], shape: 'v2', maxBody: 10 * 1024,
    run: async (ctx) => {
      const out = await handleChangeRequest(await ctx.json(), ctx, deps);
      sweepSoon({ orders: deps.orders, notify: deps.notify });
      return { body: out };
    },
  });
}
