# Claude connector (read-only MCP)

An admin presses **Connect** on a person's row in the Users menu; that person's Claude can then read the dashboard, and nothing else. Built to the mcp-builder guidance (agent-centric tools, annotations, validation, pagination, character limit, actionable errors) and the skill-building guide (a companion Skill for the knowledge layer).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Transport | Stateless Streamable HTTP, `POST /api/mcp`, JSON replies, no event stream | A read-only server has nothing to push; no session to hijack or lose on restart |
| SDK | None: ~150 lines of JSON-RPC in `src/mcp/protocol.js` | The project has four dependencies; a read-only surface stays auditable |
| Auth | Personal token `tlm_` + 43 chars; only its SHA-256 is stored; shown once | 256 bits of randomness: nothing to brute force, no timing leak on lookup |
| Delivery | `Authorization: Bearer` (Claude Code) **or** `/api/mcp/<token>` (the claude.ai form has no header field) | Both Claude front doors work. The path form is lifted out of the URL in `server.js` before any log line and nginx does not log that location |
| Authority | Decided on every call from the live account: active, role, menu permission | Disabling, deleting or demoting a user takes effect on the next request; nothing to remember to revoke |
| Roles | owner/admin/operator/viewer: orders, labels, stock, 12.12, consignment. Activity log: owner/admin. Factory: stock tools only. Packer: none | Same limits as the menus; never wider |
| Privacy | Buyers are first name + initial. No phone, email, address, for any role | The answer goes to a third party's model |
| Read-only | No writer imported; test fails if one is; all tools carry `readOnlyHint` | Structural, not a promise |
| Audit | Every call is an Activity entry (menu AI Agent, verb Read); token create/revoke under Users | Next to every write: who asked Claude what |
| Abuse | 60 calls/min per token; 5 wrong tokens locks that address 15 min (own bucket, not the login's); body 64 KB; Origin must be Claude's | |

## Tools (9)
`sales_summary`, `label_queue`, `stock_levels`, `search_orders`, `get_order`, `stock_movements`, `promo_1212`, `consignment_stock`, `activity_log`.

Built for questions, not endpoints: each leads with the headline (count, age of the oldest, change vs the previous period, projected sell-out), then one short table with short column names; times WITA, money with dots. Descriptions are one or two lines because every conversation pays for them; the answer is text only (no duplicated structured copy). Overview tools first, drill-down tools second.

## Companion Skill
`docs/claude-skill/treelogy-dashboard/` (SKILL.md + references/tools.md): which tool to pick, answer style, the rules that prevent a wrong answer. `npm run skill:zip` makes the upload file for claude.ai. Not required: the connector works alone.

## Not done, on purpose
- OAuth: claude.ai custom connectors take OAuth or no auth; the secret-path token is the simpler safe choice for a team of a few. Revisit if the team grows.
- Write tools: none, by request.
