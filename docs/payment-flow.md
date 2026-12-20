# Alur pembayaran AI agent (Xendit): dokumen lengkap

Satu dokumen untuk seluruh alur: pembeli memilih varian dan jumlah di WhatsApp, AI agent membuat link bayar
Xendit, pembeli membayar, server menandai lunas lewat webhook, agent mengecek status dan berterima kasih.

Dokumen terkait: `docs/xendit-payment-link.md` (kontrak endpoint), `docs/ai-agent-payment.md` (setup Qontak),
`docs/ai-agent-catalog.md` (harga dan promo untuk agent). Diagram interaktif: artifact "Alur pembayaran AI agent".

## 1. Ringkasan

| | |
|---|---|
| Tujuan | Agent WhatsApp bisa menagih pembeli lewat link Xendit tanpa orang tim terlibat |
| Pihak | Pembeli, AI agent (Qontak), server Treelogy (VPS), Shopify (harga dan stok), Xendit (invoice dan pembayaran) |
| Endpoint | `POST /api/payment-link`, `GET /api/payment-link?ref=`, `POST /api/webhook/xendit` |
| Prinsip | Harga hanya dari Shopify. Status lunas hanya dari Xendit. Secret key hanya di server. |
| Mode | Xendit **Live** (uang sungguhan) |

## 2. Status per 19 Des 2026

| Bagian | Status |
|---|---|
| Endpoint buat link, cek status, webhook | Live (commit `6b48a07`), 14 test otomatis lolos dengan Xendit dan Shopify di-fake |
| Credential di server (`/etc/treelogy/env`) | Terisi. Secret key dicek ke Xendit: HTTP 200 |
| Webhook di dashboard Xendit | Terpasang (Payment Links → Invoices paid). Tes dashboard: 200 |
| Invoice Live sungguhan, dibayar, status berubah PAID | **Belum diuji** |
| Konfigurasi action di Qontak | **Belum dibuat** (dikerjakan di Qontak) |
| IP allowlist Xendit | **Belum diisi** (IP VPS: `203.145.35.26`) |
| Pesan terima kasih otomatis setelah bayar | **Belum ada** (butuh template WhatsApp) |
| Pembayaran lunas menjadi order di dashboard | **Belum ada** |

## 3. Diagram urutan

```mermaid
sequenceDiagram
    autonumber
    actor B as Pembeli (WhatsApp)
    participant A as AI Agent (Qontak)
    participant S as Server Treelogy
    participant SH as Shopify
    participant X as Xendit

    B->>A: "Mau kapsul 90 dua box + oil 30 ml"
    A->>S: get_catalog
    S-->>A: harga, stok, promo, key produk
    A->>B: Ringkasan + total. Lanjut bayar?
    B->>A: "Ya"
    A->>S: create_payment_link (key, qty, no. HP)
    S->>SH: harga + stok varian
    SH-->>S: harga, stok
    S->>X: buat invoice (total dari Shopify)
    X-->>S: invoice_url
    S-->>A: ref + payment_url (PENDING)
    A->>B: link bayar, berlaku 24 jam

    B->>X: bayar di halaman Xendit
    X->>S: webhook: invoice paid
    S->>X: baca ulang status invoice
    X-->>S: PAID
    S->>S: tandai PAID (final)

    Note over S,B: BELUM ADA: template WA "terima kasih sudah bayar"
    B->>A: "Sudah bayar kak"
    A->>S: check_payment(ref)
    S-->>A: paid: true
    A->>B: Terima kasih, pesanan diteruskan ke tim
```

## 4. Alur langkah demi langkah

**Tahap 1: pilih produk dan jumlah**
1. Pembeli menyebut produk dan jumlah.
2. Agent memanggil `get_catalog` untuk harga, stok, promo, dan `key` tiap produk (17 produk, mis. `kapsul_90`, `oil_30`).
3. Agent merangkum produk, jumlah, dan total perkiraan, lalu meminta persetujuan pembeli.

**Tahap 2: buat link pembayaran** (hanya setelah pembeli setuju)
4. Agent memanggil `create_payment_link` dengan `key` + `quantity` (bukan harga) dan nama serta nomor HP pembeli.
5. Server memvalidasi keranjang, membaca harga dan stok varian dari Shopify, menghitung total.
6. Server membuat invoice di Xendit (`external_id` = `ref`, IDR, berlaku 24 jam) dan menyimpan catatan `PENDING`.
7. Agent menerima `ref` + `payment_url` dan mengirim link ke pembeli. `ref` disimpan untuk pengecekan.

**Tahap 3: pembayaran**
8. Pembeli membayar di halaman Xendit (VA, e-wallet, QRIS, dan seterusnya sesuai channel aktif).
9. Xendit memanggil `POST /api/webhook/xendit` dengan header `x-callback-token`.
10. Server memeriksa token, lalu **membaca ulang invoice dari Xendit** (isi body webhook tidak dipercaya).
11. Kalau Xendit menjawab PAID dan nominalnya sama dengan total kita, status menjadi `PAID`. Kalau EXPIRED, menjadi `EXPIRED`.

**Tahap 4: notifikasi dan cek status**
12. Idealnya server mengirim template WhatsApp terima kasih secara otomatis (belum ada, lihat bagian 11).
13. Sekarang: pembeli menulis "sudah bayar", agent memanggil `check_payment(ref)`.
14. `paid: true` → agent berterima kasih dan meneruskan ke tim. `PENDING` → ingatkan link. `EXPIRED` → tawarkan link baru.

## 5. Kontrak API

Semua endpoint memakai base `https://api.treelogy-services.my.id`. Dua endpoint pertama memakai header
`x-api-key: <PAYMENT_API_KEY>`; yang ketiga dipanggil Xendit dengan `x-callback-token`.

### 5.1 `POST /api/payment-link`

Request:
```json
{
  "items": [
    { "key": "kapsul_90", "quantity": 2 },
    { "variant_id": "gid://shopify/ProductVariant/44527091318972", "quantity": 1 }
  ],
  "customer": { "name": "Budi Santoso", "phone": "08123456789", "email": "opsional@contoh.com" },
  "shipping_address": { "address1": "Jl. Melati No. 5", "address2": "RT 02/RW 03", "district": "Coblong",
                        "city": "Bandung", "province": "Jawa Barat", "zip": "40132" },
  "shipping": { "method": "regular" },
  "voucher_code": "HEMAT10",
  "discount": 5000,
  "note": "opsional"
}
```
- Tiap item memakai `key` (key katalog) **atau** `variant_id` (gid Shopify atau angka saja). Harga tidak pernah dikirim.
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
- Varian yang sama disebut dua kali dijumlahkan. Maksimal 50 baris, `quantity` bilangan bulat 1-9999, body maksimal 64 KB.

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

Respons `201` dari `POST /api/payment-link`:
```json
{ "ok": true, "ref": "TLG-MJ3K9X2-A1B2C3", "status": "PENDING", "total": 247000,
  "payment_url": "https://checkout.xendit.co/web/...", "expires_at": "2026-12-20T10:00:00.000Z" }
```

| HTTP | `error` / arti | Tindakan agent |
|---|---|---|
| 400 | Body bukan JSON, key tidak dikenal, jumlah tidak valid, keranjang kosong atau > 50 baris | Perbaiki dari katalog, jangan menebak |
| 401 | `x-api-key` salah atau tidak ada | Jangan ulangi, teruskan ke tim |
| 405 | Method selain GET/POST | (bug integrasi) |
| 422 | Varian tidak ada, tidak dijual (bukan ACTIVE), tanpa harga, atau stok kurang | Sampaikan sisa stok, tawarkan jumlah lain |
| 502 | Xendit atau Shopify menolak atau tidak terjangkau | Coba sekali lagi, lalu teruskan ke tim |
| 503 | `PAYMENT_API_KEY` atau `XENDIT_SECRET_KEY` belum diisi di server | Teruskan ke tim |

Catatan stok: pemeriksaan stok hanya berlaku untuk varian yang tidak boleh oversell (`inventoryPolicy = DENY`).

### 5.2 `GET /api/payment-link?ref=TLG-...`

Respons `200`:
```json
{ "ok": true, "ref": "TLG-...", "status": "PAID", "paid": true,
  "paid_at": "2026-12-19T10:00:00.000Z", "total": 247000,
  "payment_url": "https://checkout.xendit.co/web/...", "expires_at": "..." }
```
`400` kalau `ref` kosong, `404` kalau tidak dikenal, `401` tanpa kunci. Respons ini membaca catatan di server;
status diperbarui oleh webhook.

### 5.3 `POST /api/webhook/xendit` (dipanggil Xendit)

| Kondisi | Respons |
|---|---|
| `x-callback-token` salah | 401 |
| `XENDIT_CALLBACK_TOKEN` belum diisi | 503 |
| Body bukan JSON | 400 |
| `external_id` tidak dikenal (mis. callback contoh dari dashboard) | 200 `{"ok":true,"ignored":true}` |
| Berhasil diproses (termasuk callback ganda) | 200 |
| Gagal membaca invoice dari Xendit | 500, supaya Xendit mengulang (auto-retry aktif) |

## 6. Mesin status

```
            webhook: PAID (dicek ke Xendit, nominal sama)
 PENDING ───────────────────────────────────────────────► PAID   (final)
    │                                                       ▲
    │ webhook: EXPIRED                                      │ pembayaran masuk setelah expired
    ▼                                                       │ (centang "payment received after expiry")
 EXPIRED ───────────────────────────────────────────────────┘
```
- `PAID` final: EXPIRED yang datang terlambat tidak membatalkannya, PAID kedua tidak mengubah apa pun.
- Nominal dari Xendit yang berbeda dari total kita tidak dibukukan sebagai lunas.
- Pembaruan dilakukan atomik (`updateDoc`), aman bila dua callback tiba bersamaan.

## 7. Data yang disimpan

Satu dokumen per pembayaran di store aplikasi, kunci `payments/<ref>`:

| Field | Isi |
|---|---|
| `ref` | `TLG-<waktu base36>-<6 hex>`, juga dipakai sebagai `external_id` di Xendit |
| `status` | `PENDING`, `PAID`, `EXPIRED` |
| `total`, `items` | Total (IDR) dan baris (nama, qty, harga, `variant_id`) saat link dibuat |
| `customer`, `shipping_address`, `shipping` | Data checkout yang sudah dibersihkan; `shipping` = `method`, `rate_handle`, `title`, `cost` (tarif Shopify) |
| `subtotal`, `voucher_code`, `discount` | Harga barang, kode voucher, potongan |
| `note` | Catatan dari agent |
| `xendit_id`, `payment_url`, `expires_at` | Data invoice Xendit |
| `created_at`, `paid_at` | Waktu dibuat dan waktu lunas |

Dokumen ini berisi data pembeli (nama, HP, email); perlakukan sebagai data pribadi.

## 8. Keamanan

- **Secret key Xendit** hanya di `/etc/treelogy/env` (root:treelogy, mode 640). Tidak pernah diterima dari request,
  tidak ada di respons atau log. Scope key: **Money-in WRITE**, semua yang lain NONE.
- **API key agent** (`PAYMENT_API_KEY`, ≥16 karakter) dibandingkan dalam waktu konstan. Server tanpa kunci menjawab 503, bukan membuka akses.
- **Harga dari Shopify**: pemegang kunci pun tidak bisa mengubah total.
- **Webhook**: token diperiksa dengan perbandingan aman, status dibaca ulang dari Xendit, nominal dicocokkan.
- **IP allowlist Xendit** (disarankan, belum diisi): `203.145.35.26` (IPv4 VPS; server tidak punya IPv6). Berlaku hanya untuk
  panggilan API dari server kita, bukan untuk webhook. Efek samping: sistem lain yang memakai key ini dari IP berbeda akan ditolak.
- Jangan menaruh nilai kunci di repo, chat, atau prompt agent selain header rahasia di Qontak.

## 9. Konfigurasi

### 9.1 Server (`/etc/treelogy/env`, sudah terisi; backup sebelum perubahan: `/etc/treelogy/env.bak-xendit`)

| Variabel | Isi |
|---|---|
| `XENDIT_SECRET_KEY` | Secret key Xendit Live (`xnd_production_...`) |
| `XENDIT_CALLBACK_TOKEN` | Webhook verification token dari dashboard Xendit |
| `PAYMENT_API_KEY` | String acak ≥16 karakter, dipakai agent di `x-api-key` |
| `PUBLIC_BASE_URL` | Sudah ada; basis URL publik |

Ganti nilai lalu `sudo systemctl restart treelogy`. Catatan: baris `SMTP_FROM` di file itu tidak dikutip, jadi `source` di shell
akan error (aplikasi membacanya dengan benar). Baca variabel dengan `grep`, bukan `source`.

### 9.2 Dashboard Xendit (Settings → Developers)

- **API keys**: key khusus (mis. `treelogy-payment`) dengan Money-in = WRITE, lainnya NONE.
- **Webhooks → Payment Links → Invoices paid**: `https://api.treelogy-services.my.id/api/webhook/xendit`,
  dengan dua centang aktif: "notify when an invoice has expired" dan "notify when a payment has been received after expiry".
- **Webhook verification token**: salin ke `XENDIT_CALLBACK_TOKEN`.
- **IP Allowlist**: tambahkan `203.145.35.26` setelah uji bayar pertama berhasil.

### 9.3 Qontak (dikerjakan di Qontak)

1. API Integrations → tambah action `create_payment_link` (POST, body JSON seperti 5.1) dan `check_payment` (GET dengan `ref`).
   Header keduanya `x-api-key` (rahasia).
2. Deskripsi `create_payment_link`: "Panggil HANYA setelah pembeli menyetujui rincian produk, jumlah, dan total.
   Pakai key produk dari get_catalog. Jangan kirim harga."
3. Deskripsi `check_payment`: "Panggil dengan ref dari create_payment_link setiap kali pembeli menanyakan status pembayaran atau mengaku sudah membayar."
4. Pasang keduanya di capability **order_placement** bersama `get_catalog`.
5. Policy: "Link pembayaran hanya dari create_payment_link, jangan mengarang URL. Status lunas hanya dari check_payment (paid=true).
   Jangan meminta atau menyebut data kartu atau rekening. Kalau action gagal, teruskan ke tim."
6. Uji dari simulator Qontak bahwa array `items` benar-benar sampai ke server. Action Qontak kadang tidak mengirim parameter utuh
   (lihat catatan di `api/catalog.js`). Kalau array tidak bisa dikirim, perlu versi parameter datar (mis. `kapsul_90:2,oil_30:1`).

## 10. Aturan perilaku agent

1. Buat link hanya setelah pembeli menyetujui produk, jumlah, dan total.
2. Selalu kirim `customer.phone` (dibutuhkan untuk notifikasi otomatis nanti).
3. Link bayar hanya dari `create_payment_link`; jangan mengarang URL.
4. Lunas hanya jika `paid: true`. "Sudah transfer kak" bukan bukti.
5. Link EXPIRED: tawarkan link baru; jangan memakai ref lama.
6. Jangan meminta atau menyebut data kartu atau rekening.
7. Kalau action gagal dua kali, teruskan ke tim; jangan menebak.

## 11. Belum ada dan rencana

| Item | Yang dibutuhkan |
|---|---|
| **Pesan terima kasih otomatis** saat webhook menandai PAID | Template WhatsApp yang disetujui di Qontak (ID template). Pengiriman memakai `src/qontak.js` (`sendTemplate`), sekali per pembayaran, kegagalan kirim tidak membatalkan status lunas |
| **Order di dashboard** setelah lunas | Keputusan bentuk order (channel dan prefix kode) |
| **Pembaruan status saat webhook terlewat** | `GET` bisa membaca ulang invoice dari Xendit bila masih PENDING |
| **Refund** | Di luar cakupan; dilakukan lewat dashboard Xendit |
| **Pembatasan laju** untuk `POST /api/payment-link` | Saat ini hanya dilindungi kunci API |

## 12. Pengujian

- **Otomatis** (`test/xendit-payment.test.js`, 14 test, Xendit dan Shopify di-fake pada batasnya): buat link dan total dari Shopify,
  auth (tanpa kunci, kunci salah, server tanpa kunci), validasi keranjang, key katalog, stok, Xendit menolak, server belum
  dikonfigurasi, webhook (token salah, PAID, PAID palsu tidak dipercaya, callback ganda, EXPIRED susulan, ref tidak dikenal), status.
- **Uji bayar Live (belum dilakukan)**: buat link untuk satu varian termurah, bayar sendiri, pastikan
  `GET /api/payment-link?ref=...` berubah `PENDING` → `PAID`, lalu kembalikan dananya lewat Xendit. Setelah berhasil, isi IP allowlist
  dan ulangi pembuatan link sekali.

## 13. Operasional

- Log aplikasi: `journalctl -u treelogy` (kata kunci `payment-link:` dan `webhook/xendit:`).
- Log pengiriman webhook: Xendit → Developers → Webhook Logs.
- Deploy: push ke `main` → webhook → `deploy.sh` (test, restart, smoke, rollback otomatis).
- Mengganti `PAYMENT_API_KEY`: ubah di `/etc/treelogy/env`, restart service, perbarui header di Qontak.
