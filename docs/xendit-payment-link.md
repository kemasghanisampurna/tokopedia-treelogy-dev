# Xendit payment link API

Basket of Shopify variants in, Xendit payment link out, and a webhook that records when it was paid.
Prices always come from Shopify; the caller never sends a price.

## Server setup (once, in `/etc/treelogy/env`)

| Variable | What |
|---|---|
| `XENDIT_SECRET_KEY` | Xendit secret API key (Settings > API keys; needs invoice write). |
| `XENDIT_CALLBACK_TOKEN` | The account's callback verification token (Settings > Webhooks). |
| `PAYMENT_API_KEY` | Any random string of 16+ characters; callers send it as `x-api-key`. |

Then in the Xendit dashboard (Settings > Webhooks) set the **Invoices paid** and **Invoices expired**
callback URL to `https://api.treelogy-services.my.id/api/webhook/xendit`.
Until the three variables are set the endpoints answer 503 and name the missing one.

## Create a link

```
POST /api/payment-link
x-api-key: <PAYMENT_API_KEY>

{ "items": [ { "variant_id": "gid://shopify/ProductVariant/123", "quantity": 2 },
             { "variant_id": 456, "quantity": 1 } ],
  "customer": { "name": "Budi", "email": "budi@example.com", "phone": "0812..." },
  "note": "optional" }
```

`201 { ok, ref, status: "PENDING", total, payment_url, expires_at }`. Each item is `variant_id` (a Shopify gid or the bare number) or `key` (a catalog key such as
`kapsul_90`, used by the AI agent: see `docs/ai-agent-payment.md`); the same variant listed twice is added up; quantity is a whole number 1-9999, at most 50 lines.
Errors: 400 bad basket, 401 key, 422 variant unknown / not on sale / not enough stock (variants that deny
overselling), 502 Xendit refused or unreachable, 503 server not configured. The link is valid for 24 hours.

## Check payment

```
GET /api/payment-link?ref=TLG-XXXX      (same x-api-key)
-> { ok, ref, status: "PENDING" | "PAID" | "EXPIRED", paid, paid_at, total, payment_url, expires_at }
```

## Webhook

`POST /api/webhook/xendit` is called by Xendit with `x-callback-token`. The body only identifies the payment;
the real status is read back from Xendit, so a forged body cannot mark anything paid. Paid is final (a late
EXPIRED never undoes it), the same callback twice is harmless, a callback for an unknown reference is
acknowledged and ignored, and a failed read answers 500 so Xendit retries.
