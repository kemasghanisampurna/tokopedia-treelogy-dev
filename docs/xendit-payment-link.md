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
  "customer": { "name": "Budi Santoso", "phone": "08123456789", "email": "opsional@contoh.com" },
  "shipping_address": { "address1": "Jl. Melati No. 5", "address2": "RT 02/RW 03", "district": "Coblong",
                        "city": "Bandung", "province": "Jawa Barat", "zip": "40132" },
  "shipping": { "method": "regular" },
  "voucher_code": "HEMAT10",
  "discount": 5000,
  "note": "opsional" }
```


Field checkout (yang dibutuhkan untuk membuat order):

| Field | Wajib | Aturan |
|---|---|---|
| `customer.name`, `customer.phone` | ya | Nomor HP 9-15 digit; `08...` dan `+62...` dinormalkan jadi `62...` |
| `customer.email` | tidak | |
| `shipping_address.address1`, `city`, `province`, `zip` | ya | `zip` 5 digit. `address2`, `district`, `name`, `phone`, `country` opsional (`country` default `ID`; `name`/`phone` default dari customer) |
| `shipping.method`, `shipping.rate_handle` | tidak | **Tidak ada `cost`: ongkir selalu dihitung Shopify dari alamat.** `method`: `regular` (default), `instant`, `same_day` (preferensi pembeli untuk tim). `rate_handle` memilih salah satu tarif dari `/api/checkout-quote`; kosong = tarif termurah |
| `voucher_code`, `discount` | tidak | `discount` rupiah bulat, tidak boleh melebihi harga barang. Dihitung agent dari voucher di `get_catalog` |
| `note` | tidak | Maks 300 karakter |

`total` = harga barang (Shopify) + ongkir (tarif Shopify untuk alamat itu) - `discount`. Alamat yang tidak punya layanan pengiriman dijawab `422`. Kekurangan field dijawab `400` dengan nama field-nya.

`201 { ok, ref, status: "PENDING", total, payment_url, expires_at }`. Each item is `variant_id` (a Shopify gid or the bare number) or `key` (a catalog key such as
`kapsul_90`, used by the AI agent: see `docs/ai-agent-payment.md`); the same variant listed twice is added up; quantity is a whole number 1-9999, at most 50 lines.
Errors: 400 bad basket, 401 key, 422 variant unknown / not on sale / not enough stock (variants that deny
overselling), 502 Xendit refused or unreachable, 503 server not configured. The link is valid for 24 hours.

## Hitung total sebelum membuat link: `POST /api/checkout-quote`

Agent memanggil ini setelah pembeli memberi alamat, supaya total yang disebut ke pembeli sama persis dengan yang akan ditagih. Tidak ada yang dibuat.

```
POST /api/checkout-quote        (x-api-key sama)
{ "items": [ { "key": "kapsul_90", "quantity": 2 } ],
  "shipping_address": { "city": "Bandung", "province": "Jawa Barat", "zip": "40132" },
  "shipping": { "rate_handle": "opsional" }, "discount": 0 }
```
Hanya `city`, `province`, `zip` yang wajib untuk menghitung ongkir (street opsional). Ongkir diambil dari Shopify (`draftOrderCalculate`), jadi mengikuti zona dan profil pengiriman di admin Shopify (Bali Rp15.000, Java Rp25.000, Sumatra Rp35.000, Kalimantan & Sulawesi Rp45.000, Eastern Indonesia Rp85.000, gratis di atas Rp700.000 per 20 Des 2026; ubah di Shopify, bukan di kode).

`200`:
```json
{ "ok": true,
  "items": [ { "name": "...", "quantity": 2, "price": 95000, "line_total": 190000 } ],
  "subtotal": 190000,
  "shipping": { "title": "Domestic Shipping", "cost": 25000, "free": false, "rate_handle": "...", "method": "regular" },
  "shipping_options": [ { "rate_handle": "...", "title": "Domestic Shipping", "cost": 25000 } ],
  "discount": 0, "total_payable": 215000,
  "summary": "2x ... = Rp 190.000\nSubtotal Rp 190.000\nOngkir Domestic Shipping: Rp 25.000\nTotal yang dibayar Rp 215.000" }
```
`summary` siap dikirim ke pembeli. Gagal: `400` field kurang (nama field disebut), `422` stok/produk bermasalah atau tidak ada layanan pengiriman ke alamat itu atau Shopify menolak alamat (provinsi tidak dikenal), `401`/`503` kunci.

## Check payment

```
GET /api/payment-link?ref=TLG-XXXX      (same x-api-key)
-> { ok, ref, status: "PENDING" | "PAID" | "EXPIRED", paid, paid_at, total, payment_url, expires_at,
     subtotal, items, customer, shipping_address, shipping, voucher_code, discount, note }
```

## Webhook

`POST /api/webhook/xendit` is called by Xendit with `x-callback-token`. The body only identifies the payment;
the real status is read back from Xendit, so a forged body cannot mark anything paid. Paid is final (a late
EXPIRED never undoes it), the same callback twice is harmless, a callback for an unknown reference is
acknowledged and ignored, and a failed read answers 500 so Xendit retries.
