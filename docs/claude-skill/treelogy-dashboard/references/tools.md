# Treelogy connector tools

All tools are read-only. Every list takes `limit` and `offset`; every tool takes `response_format` (`markdown` by default, `json` only when exact values are needed).

| Tool | Arguments | Notes |
|---|---|---|
| `treelogy_sales_summary` | `from`, `to`, `group_by` = channel / day / sku | Headline includes change vs the previous period of equal length (windows up to 31 days) |
| `treelogy_label_queue` | `packer` (first name or `none`), `channel`, `limit`, `offset` | Oldest first; counts by channel and packer; flags parcels older than 24 h |
| `treelogy_stock_levels` | `query`, `max_available`, `limit`, `offset` | Lowest available first; counts items that are short |
| `treelogy_stock_movements` | `code`, `kind`, `limit`, `offset` | Newest first; change, balance after, note, who |
| `treelogy_search_orders` | `query`, `channel`, `stage`, `sku`, `from`, `to`, `limit`, `offset` | `query` of 4+ characters with a digit searches all history by order id |
| `treelogy_get_order` | `channel`, `id` | Lines, courier, resi, label state |
| `treelogy_promo_1212` | none | Quota, remaining, pace per hour, projected sell-out |
| `treelogy_consignment_stock` | `store`, `limit`, `offset` | Units per shop with items |
| `treelogy_activity_log` | `from`, `to`, `menu`, `q`, `failed_only`, `limit`, `offset` | Owner and admin only |

Channels: tokopedia, tiktok_shop, shopee, shopify, manual.
Stages: unpaid, to_ship, shipping, delivered, completed, cancelled, returned, refunded. `to_ship` means paid and waiting to be packed.

What each role sees: owner, admin, operator and viewer see orders, label queue, stock, 12.12 and consignment; the activity log is owner and admin only; the factory role sees stock tools only; packers have no connector access.
