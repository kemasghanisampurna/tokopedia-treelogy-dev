---
name: treelogy-dashboard
description: Answers questions about Treelogy's orders, stock, label queue, the 12.12 offer, consignment shops and team activity through the read-only Treelogy dashboard connector. Use when the user asks about sales ("how much did we sell this week"), orders ("find order 17050", "what is stuck"), labels ("how many labels are left", "what is Rifal printing"), stock ("do we have enough capsules", "what is running low", "why did M-037 drop"), the 12.12 offer quota or pace, consignment stock, or who did something in the dashboard. Requires the Treelogy connector.
license: MIT
compatibility: Needs the Treelogy read-only MCP connector (tools named treelogy_*). Read-only; cannot change anything.
metadata:
  author: Treelogy
  version: 1.0.0
  mcp-server: treelogy-dashboard
---

# Treelogy dashboard

The connector is read-only. It can look, never change. If the user asks to change stock, print, assign or edit anything, say it must be done in the dashboard.

## Answer style
- Lead with the number or the verdict, then at most one short table. No preamble, no restating the question.
- Keep the tools' own figures and wording: times are WITA, money is rupiah, buyers are first name + initial. Never try to find a phone, email or address; the connector does not return them.
- Say the period behind every number ("7-14 Dec").

## Pick the tool by the question
| Question | Start with |
|---|---|
| How are we doing, which channel, top SKUs | `treelogy_sales_summary` (gives change vs the previous period) |
| What is waiting for labels, who has what, is anything late | `treelogy_label_queue` |
| Enough stock, running low, what is claimed | `treelogy_stock_levels` (use `max_available`) |
| Why did a stock number move | `treelogy_stock_levels` for the code, then `treelogy_stock_movements` with `code` |
| Find or check an order | `treelogy_search_orders`, then `treelogy_get_order` for lines and label state |
| 12.12 quota, pace, sell-out time | `treelogy_promo_1212` |
| Stock at consignment shops | `treelogy_consignment_stock` |
| Who did what, who printed these | `treelogy_activity_log` (owner and admin only) |

Overview first, detail second: one summary call usually answers the question; drill down only for the part the user cares about.

## Rules that save a wrong answer
1. **Dates**: `from`/`to` are `YYYY-MM-DD` in WITA, at most 90 days, default last 7. For "today" pass today's date for both.
2. **Order ids** are exact: Shopify ids carry the `#` ("#17050"); Shopee ids look like `261214TUNWW60T`; Tokopedia ids are long numbers. If `get_order` says not found, search with part of the id.
3. **Available stock = on shelf - claimed.** Negative or ⚠ means more is promised than is on the shelf. The shelf is shared oldest order first.
4. **Sales** exclude unpaid, cancelled, returned and refunded orders. Revenue is per order, so it is never split by SKU.
5. **Pages**: when an answer says `next: offset=N` and the user needs the rest, call again with that offset. Do not guess the missing rows.
6. A refusal such as "not offered to your role" is final for that user; do not look for a workaround.

## Examples
- "Sales this week by channel?" -> `treelogy_sales_summary` with `group_by=channel`. Report total, change vs previous, top channel and its share.
- "Anything stuck in labels?" -> `treelogy_label_queue`. Report the count, the oldest age, how many are older than 24 h, and who holds the most.
- "Will we run out of 12.12 capsules?" -> `treelogy_promo_1212`. Report remaining, pace and the projected sell-out against the closing time.
- "Why is M-037 so low?" -> `treelogy_stock_levels` with `query=M-037`, then `treelogy_stock_movements` with `code=M-037`; explain the last few movements.

More on each tool's arguments: see `references/tools.md`.
