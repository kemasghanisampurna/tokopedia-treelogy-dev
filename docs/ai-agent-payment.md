# AI Agent: membuat link pembayaran Xendit

Alur untuk AI agent WhatsApp di Qontak: pembeli memilih produk, agent membuat link bayar Xendit,
pembeli membayar, agent mengecek sudah lunas atau belum. Detail endpoint ada di
`docs/xendit-payment-link.md`; harga dan promo tetap dari `docs/ai-agent-catalog.md`.

## Alur

```
Pembeli: "mau kapsul 90 dua box + oil 30ml"
  1. get_catalog            -> harga, ongkir, promo (key tiap produk: kapsul_90, oil_30, ...)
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
    "customer": { "name": "Budi", "phone": "628123456789", "email": "opsional@contoh.com" },
    "note": "opsional"
  }
  ```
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
