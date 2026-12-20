# AI Agent: membuat link pembayaran Xendit

Alur untuk AI agent WhatsApp di Qontak: pembeli memilih produk, agent membuat link bayar Xendit,
pembeli membayar, agent mengecek sudah lunas atau belum. Detail endpoint ada di
`docs/xendit-payment-link.md`; harga dan promo tetap dari `docs/ai-agent-catalog.md`.

## Alur

```
Pembeli: "mau kapsul 90 dua box + oil 30ml"
  1. get_catalog            -> harga, promo (key tiap produk: kapsul_90, oil_30, ...)
  2. Agent menyebut ringkasan + total perkiraan, minta pembeli konfirmasi
  3. create_payment_link    -> payment_url + ref   (hanya setelah pembeli bilang "ya")
  4. Agent kirim payment_url, simpan ref
  5. Pembeli bayar di halaman Xendit
     Xendit -> POST /api/webhook/xendit (otomatis, server kita yang menandai PAID)
  6. check_payment (ref)    -> PENDING | PAID | EXPIRED
  7. PAID    -> agent konfirmasi dan teruskan ke tim untuk pengiriman
     PENDING -> ingatkan link; EXPIRED -> tawarkan buat link baru (ulang dari langkah 3)
```

## Action 1: `create_payment_link`

- **POST** `https://api.treelogy-services.my.id/api/payment-link`
- Header: `x-api-key: <PAYMENT_API_KEY>` dan `Content-Type: application/json`
- Body:
  ```json
  {
    "items": [ { "key": "kapsul_90", "quantity": 2 }, { "key": "oil_30", "quantity": 1 } ],
"customer": { "name": "Budi Santoso", "phone": "08123456789", "email": "opsional@contoh.com" },
    "shipping_address": { "address1": "Jl. Melati No. 5", "address2": "RT 02/RW 03", "district": "Coblong",
                          "city": "Bandung", "province": "Jawa Barat", "zip": "40132" },
    "shipping": { "method": "regular" },
    "voucher_code": "HEMAT10",
    "discount": 5000,
    "note": "opsional"
  }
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

  `key` adalah field `key` dari `get_catalog` (17 produk). Harga TIDAK dikirim: server membacanya
  dari Shopify. Produk yang sama disebut dua kali dijumlahkan.
- Sukses `201`: `{ ok, ref, status: "PENDING", total, payment_url, expires_at }`. Link berlaku 24 jam.
- Gagal: `{ ok: false, error: "..." }`

| HTTP | Arti | Yang dilakukan agent |
|---|---|---|
| 400 | Keranjang tidak valid (key salah, qty bukan bilangan bulat 1-9999) | Perbaiki dari katalog, jangan menebak |
| 422 | Produk tidak dijual / stok kurang (`error` menyebut sisa stok) | Sampaikan stok tersisa, tawarkan jumlah lain |
| 401 / 503 | Kunci salah / server belum dikonfigurasi | Jangan coba lagi; teruskan ke tim |
| 502 | Xendit menolak atau tidak terjangkau | Minta maaf, coba sekali lagi, lalu teruskan ke tim |


## Action 1a: `check_shipping` (hitung ongkir dan total) - `POST /api/checkout-quote`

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

Panggil `check_shipping` setelah alamat lengkap, sebut `summary` ke pembeli, dan hanya setelah pembeli setuju panggil `create_payment_link` dengan keranjang dan alamat yang sama.

## Action 2: `check_payment`

- **GET** `https://api.treelogy-services.my.id/api/payment-link?ref={ref}`, header `x-api-key` sama.
- `200 { ok, ref, status, paid, paid_at, total, payment_url, expires_at }`; `404` kalau ref tidak dikenal.
- Hanya `paid: true` yang boleh dianggap lunas. Status berasal dari Xendit lewat webhook, bukan dari
  pengakuan pembeli ("sudah transfer kak" bukan bukti).

## Setup di Qontak (dikerjakan di Qontak, bukan di sini)

1. API Integrations: tambah dua action di atas. Simpan `PAYMENT_API_KEY` sebagai header rahasia.
2. Deskripsi `create_payment_link`: "Panggil HANYA setelah pembeli menyetujui rincian produk, jumlah, dan
   total. Pakai key produk dari get_catalog. Jangan kirim harga."
3. Deskripsi `check_payment`: "Panggil dengan ref dari create_payment_link setiap kali pembeli
   menanyakan status pembayaran atau mengaku sudah membayar."
4. Pasang kedua action di capability **order_placement** (bersama `get_catalog`).
5. Aturan (policy): "Link pembayaran hanya dari create_payment_link, jangan mengarang URL. Status lunas
   hanya dari check_payment (paid=true). Jangan pernah menyebut atau meminta data kartu/rekening.
   Kalau action gagal, teruskan ke tim."
6. Parameter action Qontak kadang tidak terkirim utuh (lihat `src/agent`/`api/catalog.js`). Setelah dibuat,
   uji `create_payment_link` dari simulator Qontak dan pastikan array `items` sampai (lihat log
   `/api/payment-link`). Kalau Qontak tidak bisa mengirim array, kabari saya, nanti dibuatkan versi
   parameter datar.

## Di luar cakupan sekarang

Pembayaran lunas belum otomatis menjadi order di dashboard; tim mengirim berdasarkan konfirmasi agent.
