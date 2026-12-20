import { serveAgent } from '../src/agent-api.js';
import { createSupportTicket } from '../src/agent/team-requests.js';

/**
 * A complaint the bot cannot solve by itself, written down so the team starts with the facts.
 *
 *   POST /api/support-ticket   { category: damaged | wrong_item | missing_item | lost | refund | side_effect,
 *                                order_id?, customer? { name?, phone? }, description, has_photo? }
 *   -> 200 { ok, ticket_id, category, customer_message, next_step }
 *
 * Needs an order_id or a phone. The team is told on Telegram; the same complaint sent again the same
 * day updates the one ticket (a photo arriving later is added, not a second ticket). Refunds stay with
 * the team, but arrive as a ticket. Same `x-api-key` as the other agent endpoints.
 */
export default function handler(req, res, deps = {}) {
  return serveAgent({
    req, res, deps, endpoint: 'support-ticket', methods: ['POST'],
    run: async (ctx) => {
      const body = await ctx.json();
      ctx.note({ category: body?.category });
      const out = await createSupportTicket(body, deps);
      ctx.note({ ticket_id: out.ticket_id, replayed: out.replayed || undefined });
      return { body: out };
    },
  });
}
