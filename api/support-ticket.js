import { serveAgent } from '../src/agent-api.js';
import { handleSupportTicket } from '../src/agent/support-tickets.js';
import { sweepSoon } from '../src/agent/request-sweep.js';

/**
 * A complaint the bot cannot settle, written down for the team (Qontak action `create_support_ticket`).
 *
 *   POST /api/support-ticket   flat JSON, every value a string:
 *     category (damaged | wrong_item | missing_item | lost | late | refund | side_effect | other, Indonesian words accepted),
 *     description, order_id, customer_name, order_date, channel, phone_last4, has_photo, product, usage_days, daily_dose, idempotency_key
 *   -> 200 { ok, request_id, result, error_code, retryable, customer_message, next_step, data }   (same vocabulary as order-change-request)
 *
 * A complaint is kept even when its order is not found. The bot never sees a photo: `has_photo` says whether the customer
 * sent one in the chat. Guards T0-T7 are in docs/agent-requests.md.
 */
export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'support-ticket', methods: ['POST'], shape: 'v2', maxBody: 10 * 1024,
    run: async (ctx) => {
      const out = await handleSupportTicket(await ctx.json(), ctx, deps);
      sweepSoon({ orders: deps.orders, notify: deps.notify });
      return { body: out };
    },
  });
}
