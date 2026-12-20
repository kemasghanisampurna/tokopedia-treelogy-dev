# Cek status pesanan & tracking resi (bot WhatsApp)

Action Qontak `get_order_status` menjawab "pesanan saya sampai mana?". Menggantikan service
`no-invoice-qontak` yang membaca Jubelio: sekarang sumbernya order omnichannel kita sendiri
(Shopify, Shopee, Tokopedia, TikTok Shop, penjualan WhatsApp), dan posisi paket dibaca dari
Klik Resi.

Panduan yang sama ada di dashboard: menu **AI Agent**, kartu "Order status & tracking".

## Endpoint

`POST /api/order-status` dengan header `x-api-key` (kunci yang sama dengan action payment; lihat
kartu "API keys" di menu AI Agent).

Body, salah satu:

| Cara | Body | Catatan |
|---|---|---|
| Nomor pesanan | `{ "order_id": "#17253" }` | Alias: `order_no`, `no_pesanan`, `kode_pesanan`, `salesorder_no`. Minimal 4 karakter. Nomor yang pas menang atas yang hanya mengandung. |
| Nama pemesan | `{ "name": "Dhini Ardhini", "phone": "7890", "date": "18/12/2026", "channel": "shopify" }` | Hanya `name` yang wajib (min. 3 huruf; alias `nama`, `customer_name`). `phone` = 4+ digit terakhir. `date` = dd/mm/yyyy, yyyy-mm-dd, `hari ini`, `kemarin` (±1 hari). `channel` = shopify/web, shopee, tokopedia/tokped, tiktok, whatsapp. Dicari di 90 hari terakhir. |

Respons 200:

```json
{
  "ok": true, "found": true, "count": 1,
  "is_ambiguous": false, "needs_confirmation": false, "confidence": "exact",
  "orders": [{
    "order_id": "#17253", "channel": "shopify", "channel_label": "Shopify",
    "ordered_at": "2026-12-18T04:00:00.000Z", "ordered_at_text": "18 Desember 2026, 11:00 WIB",
    "buyer": "Dhini A.",
    "status": { "stage": "shipping", "text": "Dalam pengiriman" },
    "total": 411750,
    "items": [{ "name": "Moringa Capsules 90 kapsul", "quantity": 1 }],
    "shipping": {
      "courier": "Lion Parcel", "tracking_number": "11LP1794499838883",
      "tracker": { "source": "klikresi", "status": "InTransit", "status_text": "Paket dalam perjalanan",
                   "last_update": "...", "delivered_at": null,
                   "history": [{ "at": "...", "status": "InTransit", "message": "Paket tiba di hub Bandung" }] }
    }
  }],
  "summary": "Pesanan #17253 (Shopify, ...): Dalam pengiriman. Total Rp 411.750. ..."
}
```

`summary` adalah teks siap dibacakan bot. `tracker` hanya ada untuk pesanan yang sedang dikirim dan
punya resi dengan kurir yang dikenali; selain itu `null`.

Error: `400` (pertanyaan kurang/salah, pesan menyebut field-nya), `401` (kunci), `405` (bukan POST),
`502` (pembacaan gagal; tanpa pesan internal). Pesanan tidak ketemu bukan error: `200` dengan `found: false`.

## Privasi

Pembeli hanya nama depan + inisial (`Dhini A.`). Nomor HP, email, dan alamat tidak pernah ada di
jawaban. Nama hanyalah cara mencari:

- satu pembeli yang cocok persis: detail pesanannya (maks. 5 terbaru);
- lebih dari satu pembeli (nama sama, nomor HP beda), atau hanya mirip ejaannya (typo, sinonim):
  daftar kandidat singkat (kanal, tanggal, jumlah barang) **tanpa** total/resi/detail, dengan
  `needs_confirmation: true`. Bot meminta nomor pesanan atau 4 digit terakhir HP lalu memanggil lagi.

## Dari mana posisi paket

Klik Resi, akun yang sama dengan sync harian (`KLIK_RESI_API` atau `KLIKRESI_API_KEY` di
`/etc/treelogy/env`). Setiap cek yang berhasil berbayar Rp15; resi yang belum dikenal kurir gratis.
Karena itu hanya ditanyakan bila perlu:

1. hanya pesanan `shipping` yang punya resi dan kurirnya dikenali (`src/shipments/couriers.js`);
   stage lain sudah cukup jelas dari statusnya;
2. perjalanan yang disimpan sync harian dan lebih baru dari 6 jam dipakai apa adanya;
3. jawaban Klik Resi diingat 30 menit per resi;
4. batas 300 cek berbayar per hari per proses.

Klik Resi mati/saldo habis/kunci kosong: pesanan tetap dijawab, `tracker.status` = `Unavailable`
(pesan vendor tidak diteruskan ke pembeli). Kurir belum mengenal resi: `NotFound`.

## Setup di Qontak

Tambah action `get_order_status`: `POST https://api.treelogy-services.my.id/api/order-status`,
header `x-api-key` (kunci dari kartu "API keys"), `Content-Type: application/json`, parameter
`order_id` (string, opsional), `name`, `phone`, `date`, `channel` (string, opsional). Kirim
parameter sebagai field datar, bukan objek bersarang.
Kebijakan untuk bot ada di kartu panduan menu AI Agent.
