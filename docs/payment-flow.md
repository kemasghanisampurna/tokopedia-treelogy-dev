# Alur pembayaran AI agent (Xendit): dokumen lengkap

Satu dokumen untuk seluruh alur: pembeli memilih varian dan jumlah di WhatsApp, memberi alamat, agent menghitung
ongkir dan total yang harus dibayar, membuat link bayar Xendit, pembeli membayar, server menandai lunas lewat
webhook, agent mengecek status dan berterima kasih.

Dokumen terkait: `docs/xendit-payment-link.md` (kontrak endpoint), `docs/ai-agent-payment.md` (setup Qontak),
`docs/ai-agent-catalog.md` (harga dan promo untuk agent). Diagram interaktif: artifact "Alur pembayaran AI agent".

## 1. Ringkasan

| | |
|---|---|
| Tujuan | Agent WhatsApp bisa menagih pembeli lewat link Xendit tanpa orang tim terlibat |
| Pihak | Pembeli, AI agent (Qontak), server Treelogy (VPS), Shopify (harga, stok, ongkir), Xendit (invoice dan pembayaran) |
| Endpoint | `POST /api/checkout-quote`, `POST /api/payment-link`, `GET /api/payment-link?ref=`, `POST /api/webhook/xendit` |
| Prinsip | Harga dan ongkir hanya dari Shopify. Status lunas hanya dari Xendit. Secret key hanya di server. |
| Mode | Xendit **Live** (uang sungguhan) |
| Total yang ditagih | harga barang (Shopify) + ongkir (tarif Shopify untuk alamat pembeli) - diskon |

## 2. Status per 20 Des 2026

| Bagian | Status |
|---|---|
| Buat link, cek status, webhook | Live. Tes otomatis lolos dengan Xendit dan Shopify di-fake |
| Hitung ongkir dan total dari alamat (`/api/checkout-quote`) | Live (commit `10b48a5`). Diuji di production dengan Shopify sungguhan: Bandung Rp25.000, Denpasar Rp15.000, Jayapura Rp85.000, provinsi tidak dikenal 422 |
| Gratis ongkir minimal Rp700.000 (tepat Rp700.000 sudah gratis) dan profil khusus produk | **Belum diuji** langsung (ditangani Shopify) |
| Link bayar dengan data checkout dan ongkir baru | Live, tapi **belum dicoba dengan invoice Xendit sungguhan** |
| Credential di server (`/etc/treelogy/env`) | Terisi. Secret key dicek ke Xendit: HTTP 200 |
| Webhook di dashboard Xendit | Terpasang (Payment Links → Invoices paid). Tes dashboard: 200 |
| Invoice Live sungguhan, dibayar, status berubah PAID | **Belum diuji** |
| Action di Qontak (`check_shipping`, `create_payment_link`, `check_payment`) | **Belum dibuat/diperbarui** (dikerjakan di Qontak) |
| IP allowlist Xendit | **Belum diisi** (IP VPS: `203.145.35.26`) |
| Pesan terima kasih otomatis setelah bayar | **Belum ada** (butuh template WhatsApp) |
| Pembayaran lunas menjadi order | **Ada**: link = draft order Shopify (tag `AI agent`), lunas = draft diselesaikan sebagai paid, masuk dashboard lewat webhook Shopify (docs/agent-requests.md, A1) |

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
    A->>B: Minta nama, HP, alamat lengkap
    B->>A: data pengiriman
    A->>S: check_shipping (key, qty, alamat)
    S->>SH: harga + stok varian, ongkir untuk alamat
    SH-->>S: harga, stok, tarif pengiriman
    S-->>A: rincian + total_payable + summary
    A->>B: Rincian (barang, ongkir, total). Lanjut bayar?
    B->>A: "Ya"
    A->>S: create_payment_link (key, qty, data checkout)
    S->>SH: hitung ulang harga + ongkir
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

**Tahap 2: data pengiriman dan total yang harus dibayar**
3. Agent meminta nama, nomor HP, dan alamat lengkap (alamat, kota, provinsi, kode pos).
4. Agent memanggil `check_shipping` (`POST /api/checkout-quote`) dengan keranjang dan alamat. Server membaca harga dan stok dari Shopify
   dan menanyakan ongkir ke Shopify untuk alamat itu (zona dan profil pengiriman di admin Shopify).
5. Server mengembalikan rincian: baris barang, subtotal, ongkir, diskon, `total_payable`, dan `summary` siap kirim.
6. Agent mengirim rincian itu ke pembeli dan meminta persetujuan. Total yang disebut = total yang nanti ditagih.

**Tahap 3: buat link pembayaran** (hanya setelah pembeli setuju)
7. Agent memanggil `create_payment_link` dengan keranjang, data pembeli, dan alamat yang sama. Agent **tidak** mengirim harga atau ongkir.
8. Server memvalidasi, menghitung ulang harga dan ongkir dari Shopify, membuat invoice Xendit (`external_id` = `ref`, IDR, berlaku 24 jam),
   dan menyimpan catatan `PENDING` lengkap dengan data checkout.
9. Agent menerima `ref` + `payment_url`, mengirim link ke pembeli, dan menyimpan `ref`.

**Tahap 4: pembayaran**
10. Pembeli membayar di halaman Xendit (VA, e-wallet, QRIS, dan seterusnya sesuai channel aktif).
11. Xendit memanggil `POST /api/webhook/xendit` dengan header `x-callback-token`.
12. Server memeriksa token, lalu **membaca ulang invoice dari Xendit** (isi body webhook tidak dipercaya).
13. Kalau Xendit menjawab PAID dan nominalnya sama dengan total kita, status menjadi `PAID`. Kalau EXPIRED, menjadi `EXPIRED`.

**Tahap 5: notifikasi dan cek status**
14. Idealnya server mengirim template WhatsApp terima kasih otomatis (belum ada, lihat bagian 11).
15. Sekarang: pembeli menulis "sudah bayar", agent memanggil `check_payment(ref)`.
16. `paid: true` → agent berterima kasih dan meneruskan ke tim. `PENDING` → ingatkan link. `EXPIRED` → tawarkan link baru.

## 5. Kontrak API

Semua endpoint memakai base `https://api.treelogy-services.my.id`. Tiga endpoint pertama memakai header
`x-api-key: <PAYMENT_API_KEY>`; webhook dipanggil Xendit dengan `x-callback-token`.

### 5.1 `POST /api/checkout-quote` (hitung total, tidak membuat apa pun)

Dipanggil setelah pembeli memberi alamat, supaya total yang disebut ke pembeli sama persis dengan yang akan ditagih.

Request:
```json
{
  "items": [ { "key": "kapsul_90", "quantity": 2 } ],
  "shipping_address": { "city": "Bandung", "province": "Jawa Barat", "zip": "40132" },
  "shipping": { "rate_handle": "opsional" },
  "discount": 0
}
```
Hanya `city`, `province`, dan `zip` (5 digit) yang wajib; `address1` dan lainnya opsional untuk perhitungan.

Respons `200`:
```json
{ "ok": true,
  "items": [ { "name": "Organic Moringa Capsules - 1 month", "quantity": 2, "price": 455000, "line_total": 910000 } ],
  "subtotal": 910000,
  "shipping": { "title": "Domestic Shipping", "cost": 0, "free": true, "rate_handle": "...", "method": "regular" },
  "shipping_options": [ { "rate_handle": "...", "title": "Domestic Shipping", "cost": 0 } ],
  "discount": 0, "total_payable": 910000,
  "summary": "2x Organic Moringa Capsules - 1 month = Rp 910.000\nSubtotal Rp 910.000\nOngkir Domestic Shipping: GRATIS\nTotal yang dibayar Rp 910.000" }
```
(Contoh gratis ongkir di atas ilustrasi; belum diuji langsung.) `summary` siap dikirim ke pembeli.

Ongkir diambil dari Shopify lewat `draftOrderCalculate` (butuh scope `write_draft_orders`, sudah ada), jadi mengikuti zona dan profil pengiriman
di admin Shopify. Per 20 Des 2026 tarif Domestic Shipping: Bali Rp15.000, Java Rp25.000, Sumatra Rp35.000, Kalimantan & Sulawesi Rp45.000,
Eastern Indonesia Rp85.000, gratis untuk pesanan ≥ Rp700.000. Tarif **diubah di Shopify, bukan di kode**. Kalau ada lebih dari satu tarif,
server memilih yang termurah kecuali `shipping.rate_handle` menyebut yang lain.

| HTTP | Arti | Tindakan agent |
|---|---|---|
| 400 | Body bukan JSON, key tidak dikenal, jumlah tidak valid, `city`/`province`/`zip` kurang (nama field disebut) | Tanya ulang data yang kurang |
| 401 / 503 | Kunci salah / server belum dikonfigurasi | Jangan ulangi, teruskan ke tim |
| 405 | Bukan POST | (bug integrasi) |
| 422 | Produk tidak dijual atau stok kurang; tidak ada layanan pengiriman ke alamat itu; Shopify menolak alamat (provinsi tidak dikenal) | Sampaikan masalahnya, minta alamat yang benar atau tawarkan jumlah lain |
| 502 | Shopify tidak terjangkau | Coba sekali lagi, lalu teruskan ke tim |

### 5.2 `POST /api/payment-link` (membuat link Xendit)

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
- Varian yang sama disebut dua kali dijumlahkan. Maksimal 50 baris, `quantity` bilangan bulat 1-9999, body maksimal 64 KB.

Field checkout (yang dibutuhkan untuk membuat order):

| Field | Wajib | Aturan |
|---|---|---|
| `customer.name`, `customer.phone` | ya | Nomor HP 9-15 digit; `08...` dan `+62...` dinormalkan jadi `62...` |
| `customer.email` | tidak | |
| `shipping_address.address1`, `city`, `province`, `zip` | ya | `zip` 5 digit. `address2`, `district`, `name`, `phone`, `country` opsional (`country` default `ID`; `name`/`phone` default dari customer) |
| `shipping.method`, `shipping.rate_handle` | tidak | **Tidak ada `cost`: ongkir selalu dihitung Shopify dari alamat, field itu diabaikan.** `method`: `regular` (default), `instant`, `same_day` (preferensi pembeli untuk tim; Shopify tidak membedakan tarifnya). `rate_handle` memilih tarif dari `/api/checkout-quote`; kosong = termurah |
| `voucher_code`, `discount` | tidak | `discount` rupiah bulat, tidak boleh melebihi harga barang. Dihitung agent dari voucher di `get_catalog` (server tidak memvalidasi kode voucher) |
| `note` | tidak | Maks 300 karakter |

`total` = harga barang (Shopify) + ongkir (tarif Shopify untuk alamat itu) - `discount`. Kekurangan field dijawab `400` dengan nama field-nya.
Di halaman Xendit, baris barang dan ongkir ditampilkan; kalau ada `discount`, rincian baris tidak dikirim supaya tidak selisih dengan total (belum diuji dengan Xendit sungguhan).

Respons `201`:
```json
{ "ok": true, "ref": "TLG-MJ3K9X2-A1B2C3", "status": "PENDING", "total": 247000,
  "payment_url": "https://checkout.xendit.co/web/...", "expires_at": "2026-12-20T10:00:00.000Z" }
```

| HTTP | `error` / arti | Tindakan agent |
|---|---|---|
| 400 | Body bukan JSON, key tidak dikenal, jumlah tidak valid, keranjang kosong atau > 50 baris, field checkout kurang atau tidak valid | Perbaiki, tanya ulang data yang kurang, jangan menebak |
| 401 | `x-api-key` salah atau tidak ada | Jangan ulangi, teruskan ke tim |
| 405 | Method selain GET/POST | (bug integrasi) |
| 422 | Varian tidak ada, tidak dijual (bukan ACTIVE), tanpa harga, stok kurang, tidak ada layanan pengiriman ke alamat, diskon melebihi harga barang | Sampaikan masalahnya, tawarkan alternatif |
| 502 | Xendit atau Shopify menolak atau tidak terjangkau | Coba sekali lagi, lalu teruskan ke tim |
| 503 | `PAYMENT_API_KEY` atau `XENDIT_SECRET_KEY` belum diisi di server | Teruskan ke tim |

Catatan stok: pemeriksaan stok hanya berlaku untuk varian yang tidak boleh oversell (`inventoryPolicy = DENY`).

### 5.3 `GET /api/payment-link?ref=TLG-...`

Respons `200`:
```json
{ "ok": true, "ref": "TLG-...", "status": "PAID", "paid": true,
  "paid_at": "2026-12-19T10:00:00.000Z", "total": 247000,
  "payment_url": "https://checkout.xendit.co/web/...", "expires_at": "...",
  "subtotal": 235000, "items": [], "customer": {}, "shipping_address": {}, "shipping": {},
  "voucher_code": "", "discount": 0, "note": "" }
```
Selain status, respons memuat data checkout lengkap (dipakai tim untuk memproses pesanan). `400` kalau `ref` kosong, `404` kalau
tidak dikenal, `401` tanpa kunci. Respons ini membaca catatan di server; status diperbarui oleh webhook.

### 5.4 `POST /api/webhook/xendit` (dipanggil Xendit)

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
| `subtotal`, `voucher_code`, `discount` | Harga barang, kode voucher, potongan. `total` = `subtotal` + `shipping.cost` - `discount` |
| `note` | Catatan dari agent |
| `xendit_id`, `payment_url`, `expires_at` | Data invoice Xendit |
| `created_at`, `paid_at` | Waktu dibuat dan waktu lunas |

Dokumen ini berisi data pembeli (nama, HP, email); perlakukan sebagai data pribadi.

## 8. Keamanan

- **Secret key Xendit** hanya di `/etc/treelogy/env` (root:treelogy, mode 640). Tidak pernah diterima dari request,
  tidak ada di respons atau log. Scope key: **Money-in WRITE**, semua yang lain NONE.
- **API key agent** (`PAYMENT_API_KEY`, ≥16 karakter) dibandingkan dalam waktu konstan. Server tanpa kunci menjawab 503, bukan membuka akses.
- **Harga dan ongkir dari Shopify**: pemegang kunci pun tidak bisa mengubah total. Ongkir yang dikirim agent diabaikan.
- **Data pribadi**: nama, HP, dan alamat pembeli tersimpan di catatan pembayaran dan tampil di `GET /api/payment-link`; jaga kerahasiaan `PAYMENT_API_KEY`.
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
| `SHOPIFY_ADMIN_API`, `STORE_NAME` | Sudah ada. Token harus punya `read_products` dan `write_draft_orders` (untuk hitung ongkir); keduanya sudah terpasang |

Ganti nilai lalu `sudo systemctl restart treelogy`. Catatan: baris `SMTP_FROM` di file itu tidak dikutip, jadi `source` di shell
akan error (aplikasi membacanya dengan benar). Baca variabel dengan `grep`, bukan `source`.

### 9.2 Dashboard Xendit (Settings → Developers)

- **API keys**: key khusus (mis. `treelogy-payment`) dengan Money-in = WRITE, lainnya NONE.
- **Webhooks → Payment Links → Invoices paid**: `https://api.treelogy-services.my.id/api/webhook/xendit`,
  dengan dua centang aktif: "notify when an invoice has expired" dan "notify when a payment has been received after expiry".
- **Webhook verification token**: salin ke `XENDIT_CALLBACK_TOKEN`.
- **IP Allowlist**: tambahkan `203.145.35.26` setelah uji bayar pertama berhasil.

### 9.3 Qontak (dikerjakan di Qontak)

1. API Integrations → tiga action, semuanya dengan header rahasia `x-api-key`:
   - `check_shipping`: `POST /api/checkout-quote`, body seperti 5.1 (`items`, `shipping_address`, opsional `discount`).
   - `create_payment_link`: `POST /api/payment-link`, body seperti 5.2.
   - `check_payment`: `GET /api/payment-link?ref=`.
2. Deskripsi `check_shipping`: "Panggil setelah pembeli memberi alamat lengkap (kota, provinsi, kode pos). Sebut isi `summary` ke pembeli
   apa adanya. Jangan menghitung ongkir sendiri."
3. Deskripsi `create_payment_link`: "Panggil HANYA setelah pembeli menyetujui rincian dari check_shipping. Pakai keranjang dan alamat yang sama.
   Pakai key produk dari get_catalog. Jangan kirim harga atau ongkir."
4. Deskripsi `check_payment`: "Panggil dengan ref dari create_payment_link setiap kali pembeli menanyakan status pembayaran atau mengaku sudah membayar."
5. Pasang ketiganya di capability **order_placement** bersama `get_catalog`.
6. Policy: "Total dan ongkir hanya dari check_shipping. Link pembayaran hanya dari create_payment_link, jangan mengarang URL. Status lunas hanya dari
   check_payment (paid=true). Jangan meminta atau menyebut data kartu atau rekening. Kalau action gagal, teruskan ke tim."
7. Uji dari simulator Qontak bahwa array `items` dan objek `shipping_address` benar-benar sampai ke server. Action Qontak kadang tidak mengirim
   parameter utuh (lihat catatan di `api/catalog.js`). Kalau array/objek tidak bisa dikirim, perlu versi parameter datar
   (mis. `kapsul_90:2,oil_30:1` dan field alamat terpisah).

## 10. Aturan perilaku agent

1. Minta alamat lengkap sebelum menyebut total. Ongkir tergantung alamat dan produk, jangan memperkirakan.
2. Total hanya dari `check_shipping` (`summary`/`total_payable`). Jangan menghitung ongkir atau total sendiri.
3. Buat link hanya setelah pembeli menyetujui rincian itu, dengan keranjang dan alamat yang sama.
4. Selalu kirim `customer.phone` (dibutuhkan untuk notifikasi otomatis nanti).
5. Link bayar hanya dari `create_payment_link`; jangan mengarang URL.
6. Lunas hanya jika `paid: true`. "Sudah transfer kak" bukan bukti.
7. Link EXPIRED: tawarkan link baru (cek ulang dengan `check_shipping` bila alamat atau keranjang berubah); jangan memakai ref lama.
8. Alamat ditolak (422): minta pembeli memeriksa provinsi dan kode pos, jangan memaksa.
9. Jangan meminta atau menyebut data kartu atau rekening.
10. Kalau action gagal dua kali, teruskan ke tim; jangan menebak.

## 11. Belum ada dan rencana

| Item | Yang dibutuhkan |
|---|---|
| **Pesan terima kasih otomatis** saat webhook menandai PAID | Template WhatsApp yang disetujui di Qontak (ID template). Pengiriman memakai `src/qontak.js` (`sendTemplate`), sekali per pembayaran, kegagalan kirim tidak membatalkan status lunas |
| **Order di dashboard** setelah lunas | Keputusan bentuk order (channel dan prefix kode). Data checkout (pembeli, alamat, ongkir, voucher) sudah tersimpan di catatan pembayaran |
| **Validasi voucher di server** | Saat ini `discount` dihitung dan dikirim agent; server hanya membatasinya tidak melebihi harga barang |
| **Pilihan instant/same day** | Tarif Shopify tidak membedakannya; `shipping.method` hanya penanda untuk tim |
| **Pembaruan status saat webhook terlewat** | `GET` bisa membaca ulang invoice dari Xendit bila masih PENDING |
| **Refund** | Di luar cakupan; dilakukan lewat dashboard Xendit |
| **Pembatasan laju** untuk `POST /api/payment-link` | Saat ini hanya dilindungi kunci API |

## 12. Pengujian

- **Otomatis** (`test/xendit-payment.test.js`, 22 test, Xendit dan Shopify di-fake pada batasnya): buat link dan total dari Shopify, auth
  (tanpa kunci, kunci salah, server tanpa kunci), validasi keranjang, key katalog, stok, field checkout wajib dan dinormalkan,
  ongkir dari Shopify (ongkir kiriman agent diabaikan, tarif termurah, `rate_handle`, gratis ongkir = 0, tanpa layanan = 422),
  `/api/checkout-quote` (rincian, tidak menyentuh Xendit, validasi alamat), bentuk panggilan `draftOrderCalculate`, Xendit menolak,
  server belum dikonfigurasi, webhook (token salah, PAID, PAID palsu tidak dipercaya, callback ganda, EXPIRED susulan, ref tidak dikenal), status.
- **Production, Shopify sungguhan (sudah, 20 Des 2026)**: `/api/checkout-quote` untuk Bandung (Rp25.000), Denpasar (Rp15.000), Jayapura (Rp85.000)
  dan provinsi tidak dikenal (422). Belum: pesanan ≥ Rp700.000 (harus gratis) dan produk di profil pengiriman khusus.
- **Uji bayar Live (belum dilakukan)**: buat link untuk satu varian termurah dengan alamat sungguhan, bayar sendiri, pastikan
  `GET /api/payment-link?ref=...` berubah `PENDING` → `PAID`, lalu kembalikan dananya lewat Xendit. Setelah berhasil, isi IP allowlist
  dan ulangi pembuatan link sekali.

## 13. Operasional

- Log aplikasi: `journalctl -u treelogy` (kata kunci `payment-link:` dan `webhook/xendit:`).
- Log pengiriman webhook: Xendit → Developers → Webhook Logs.
- Deploy: push ke `main` → webhook → `deploy.sh` (test, restart, smoke, rollback otomatis).
- Mengganti `PAYMENT_API_KEY`: ubah di `/etc/treelogy/env`, restart service, perbarui header di Qontak.


## Putaran 3: pesanan otomatis, hadiah, kalimat siap kirim

Lihat `docs/agent-requests.md`. Ringkasnya: `POST /api/checkout-quote` dan `POST /api/payment-link` mengembalikan `gifts`,
`customer_message`, dan `next_step`; link berisi `expires_at_text` (WITA); `GET /api/payment-link` membaca ulang Xendit saat
PENDING, bisa dicari dengan `?phone=`, dan memuat `order_id` setelah PAID karena pesanan Shopify dibuat otomatis dari draft saat lunas.
`items[]` boleh memakai `name` ("kapsul 90") selain `key` dan `variant_id`.
