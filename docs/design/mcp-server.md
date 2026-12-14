# Claude connector (read-only MCP)

An admin presses **Connect** on a person's row in the Users menu; that person's Claude can then read the dashboard, and nothing else. Built to the mcp-builder guidance (agent-centric tools, annotations, validation, pagination, character limit, actionable errors) and the skill-building guide (a companion Skill for the knowledge layer).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Transport | Stateless Streamable HTTP, `POST /api/mcp`, JSON replies, no event stream | A read-only server has nothing to push; no session to hijack or lose on restart |
| SDK | None: ~150 lines of JSON-RPC in `src/mcp/protocol.js` | The project has four dependencies; a read-only surface stays auditable |
| Auth | OAuth 2.1, signing in with the person's **own Treelogy login**: discovery (RFC 9728 / 8414), client registration (RFC 7591), authorization code + PKCE S256, 1 h access tokens, rotating 30-day refresh tokens | This is what Claude's connector speaks; no token, URL or command is ever copied. Claude's docs also forbid credentials in URLs |
| The button | A Claude icon in the header of every eligible person's dashboard opens a page with one orange button. It opens `claude.ai/customize/connectors?modal=add-custom-connector` with name and URL prefilled; the person presses Add, signs in to Treelogy if asked, and presses Allow | Three plain steps, nothing technical |
| Clients | Registered on the fly, **stateless**: the client id is a signed statement of its own redirect addresses. Only Claude's callbacks (claude.ai, claude.com, loopback for Claude Code) can be registered | Nothing to fill up; the consent page can never be pointed at a stranger |
| Grants | One per connected Claude (max 5 per person); only the hash of the refresh token is stored; a replayed refresh token ends the grant | Theft detection without a session store |
| Authority | Decided on every call from the live account: active, role, menu permission | Disabling, deleting or demoting a user takes effect on the next request. A person can Disconnect from their own Claude page; an admin can from the Users menu |
| Roles | owner/admin/operator/viewer: orders, labels, stock, 12.12, consignment. Activity log: owner/admin. Factory: stock tools only. Packer: none | Same limits as the menus; never wider |
| Privacy | Buyers are first name + initial. No phone, email, address, for any role | The answer goes to a third party's model |
| Read-only | No writer imported; test fails if one is; all tools carry `readOnlyHint` | Structural, not a promise |
| Audit | Every call is an Activity entry (menu AI Agent, verb Read); token create/revoke under Users | Next to every write: who asked Claude what |
| Abuse | 60 calls/min per grant; 120 sign-in requests/min per address; body 64 KB; Origin must be Claude's. No lockout by address on the connector: Claude's servers share addresses | |

## Tools (9)
`sales_summary`, `label_queue`, `stock_levels`, `search_orders`, `get_order`, `stock_movements`, `promo_1212`, `consignment_stock`, `activity_log`.

Built for questions, not endpoints: each leads with the headline (count, age of the oldest, change vs the previous period, projected sell-out), then one short table with short column names; times WITA, money with dots. Descriptions are one or two lines because every conversation pays for them; the answer is text only (no duplicated structured copy). Overview tools first, drill-down tools second.

## Companion Skill
`docs/claude-skill/treelogy-dashboard/` (SKILL.md + references/tools.md): which tool to pick, answer style, the rules that prevent a wrong answer. `npm run skill:zip` makes the upload file for claude.ai. Not required: the connector works alone.

## Not done, on purpose
- Static tokens and secret URLs: replaced by OAuth (version 1 of this connector had them; they are gone).
- Enterprise Managed Auth (auto-connect without a consent screen): possible later if the team is on a Claude Team plan.
- Write tools: none, by request.
