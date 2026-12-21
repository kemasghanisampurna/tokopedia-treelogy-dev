# WhatsApp "pembayaran berhasil" otomatis

Saat Xendit mengonfirmasi pembayaran dari link chat sudah lunas, server mengirim **satu** template WhatsApp ke
pembeli lewat Qontak. AI agent tidak mengirimnya; ia hanya membaca hasilnya dari `GET /api/payment-link`.

```
Xendit webhook (PAID)  ->  tandai PAID  ->  draft order Shopify diselesaikan (lunas), pesanan #17271  ->  jawab 200 ke Xendit
                                                                  \->  (latar) pilih template -> kirim ke Qontak -> catat hasil
```

Kode: `src/payments/paid-notify-core.js` (pemilih template + variabel, murni), `src/payments/paid-notify.js`
(guard, kirim, ulang, alert), `src/qontak.js` (klien Qontak), `api/internal/paid-notify-preview.js`.
Tes: `test/paid-notify.test.js` (kasus 1-26 dari guide + tambahan).

## Dua template (kategori Utility, bahasa `id`)

| Nama | Dipakai kalau |
|---|---|
| `pembayaran_berhasil_kirim_hari_ini` | lunas di hari kirim, sebelum batas jam |
| `pembayaran_berhasil_kirim_berikutnya` | semua kondisi lain |

Variabel (sama untuk keduanya), label di log Qontak `nama, pesanan, total, isi`:
`{{1}}` kata pertama nama pembeli (huruf awal kapital, maks 30; kosong/tanpa huruf jadi `Treelogy` + peringatan di log),
`{{2}}` nomor pesanan Shopify `#17271` (atau `ref` TLG-... kalau pesanan gagal dibuat), `{{3}}` total `Rp 385.000`,
`{{4}}` `1x Moringa Powder 45 gr, ..., bonus Moringa Seed Oil 3 ml` (satu baris, maks 200 karakter, dipotong dengan
`dan lainnya`). Nilai dibersihkan: tanpa baris baru/tab, spasi beruntun jadi satu.

## Memilih template

Berdasarkan `paid_at` dari Xendit (kalau tidak ada, waktu webhook), dalam WITA (UTC+8):
hari kirim **dan** sebelum batas jam -> `hari_ini`; selain itu -> `berikutnya`. Tepat 15:00:00 sudah `berikutnya`.
Hasilnya (`ship_promise`: `today` / `next_business_day`) disimpan di catatan pembayaran saat lunas dan tidak dihitung ulang.

| Env | Default | Arti |
|---|---|---|
| `SHIP_CUTOFF_WITA` | `15:00` | batas jam (WITA) |
| `SHIP_DAYS` | `1,2,3,4,5` | hari kirim, 0 atau 7 = Minggu. **Keputusan pemilik: apakah Sabtu hari kirim?** Kalau ya: `1,2,3,4,5,6` |
| `SHIP_HOLIDAYS` | kosong | tanggal libur, `YYYY-MM-DD` dipisah koma, mis. `2026-12-25,2027-01-01` |

Aturan 15.00 harus sama dengan yang dipegang AI agent. Kalau berubah, ubah env ini **dan** knowledge bot.

## Qontak: yang benar-benar dipakai

Bukan OAuth. Kode memakai klien yang sudah jalan di server (`src/qontak.js`, juga dipakai alert promo), yaitu gateway
Mekari dengan tanda tangan HMAC per request, yang juga ada di dokumentasi resmi Qontak (docs.qontak.com, "API Mekari"):

- `POST https://api.mekari.com/qontak/chat/v1/broadcasts/whatsapp/direct`
- `Authorization: hmac username="<client id>", algorithm="hmac-sha256", headers="date request-line", signature="..."` + header `Date`
- body: `to_number`, `to_name`, `message_template_id`, `channel_integration_id`, `language: {code: "id"}`,
  `parameters.body[] = {key, value, value_text}`. Sukses 200/201, `data.id` = ID pesan (disimpan di `notify_message_id`).

Karena tiap request ditandatangani baru, tidak ada token yang perlu diperbarui. Jawaban 401 dicoba ulang **sekali** (jam
yang meleset sebentar), lalu dianggap gagal. Endpoint OAuth `service-chat.qontak.com` di guide tidak dipakai.

## Env

Sudah ada di server: `QONTAK_CLIENT_ID`, `QONTAK_CLIENT_SECRET`, `QONTAK_CHANNEL_INTEGRATION_ID`. Baru:

```
QONTAK_TPL_PAID_TODAY_ID=     ID template pembayaran_berhasil_kirim_hari_ini  (dari Qontak, setelah Approved)
QONTAK_TPL_PAID_NEXT_ID=      ID template pembayaran_berhasil_kirim_berikutnya
PAID_NOTIFY_ENABLED=false     saklar utama; true setelah template Approved dan tes lulus
PAID_NOTIFY_TEST_NUMBERS=     nomor uji, dipisah koma; selama saklar mati hanya nomor ini yang dikirimi
INTERNAL_API_KEY=             kunci endpoint preview (min. 16 karakter, bukan kunci AI agent)
SHIP_CUTOFF_WITA / SHIP_DAYS / SHIP_HOLIDAYS   (di atas)
```

## Guard (urutan)

N1 saklar (atau nomor uji) · N2/N4 hanya pembayaran dari link chat yang benar-benar `PAID` (pembayaran website tidak punya
catatan, jadi tidak pernah dikirimi) · N3 satu kali per `ref`: hak kirim diambil dengan satu tulis atomik **sebelum**
Qontak dipanggil · N5 nomor valid (`62...`, 10-15 digit) · N6 variabel dirapikan, tidak pernah gagal karenanya ·
N7 ID template dan channel ada.

Pengiriman berjalan di latar setelah jawaban 200 ke Xendit dan setelah pesanan dibuat; kegagalannya tidak mengubah keduanya.
Panggilan Qontak dibatasi 8 detik.

| Keadaan | Perlakuan |
|---|---|
| 5xx, 429, jaringan putus | ulang sampai 3 kali (jeda 30 detik, 2 menit, 10 menit); habis -> `failed` |
| timeout | ulang **1 kali**; tetap tidak menjawab -> `sent_unconfirmed` (tidak pernah dikirim ketiga kali) |
| 401 | ulang sekali |
| 4xx lain (template belum Approved, nomor tak terdaftar, variabel ditolak) | tidak diulang, `failed` |

Proses mati saat mengirim: penyapu (`src/agent/request-sweep.js`) menutup status `sending` yang menggantung >10 menit sebagai
`sent_unconfirmed` (tidak dikirim ulang, karena mungkin sudah sampai) dan melanjutkan `retrying` yang waktunya tiba.

## Catatan di pembayaran (`payments/<ref>`)

`notify_status` (`disabled | sending | retrying | sent | sent_unconfirmed | failed | failed_config | skipped_invalid_phone`),
`notify_template`, `notify_sent_at`, `notify_attempts`, `notify_error` (tanpa data pribadi), `notify_message_id`, `ship_promise`.

## `GET /api/payment-link` untuk PAID

```json
{ "status": "PAID", "paid": true, "order_id": "#17271", "customer_notified": true, "ship_promise": "today",
  "customer_message": "Iya Kak, pembayarannya sudah kami terima dan pesanan #17271 sedang kami siapkan. Pesanannya kami kirim hari ini ya.",
  "next_step": "SEND_MESSAGE_ONLY", "hint": "..." }
```

`customer_notified: false` (belum terkirim, dimatikan, gagal, atau `sent_unconfirmed`) -> `customer_message` lengkap:
`Terima kasih, Kak, pembayarannya sudah kami terima. Pesanan Kakak #17271 sedang kami siapkan dan kami kirim hari ini.
Nomor resinya kami kirim di chat ini begitu paket diserahkan ke kurir.` Kalimat terakhir pendek mengikuti `ship_promise`
(`hari ini` / `di hari kerja berikutnya`). Tanpa `order_id`: `next_step: SEND_MESSAGE_THEN_HANDOVER`.
`hint` hanyalah catatan untuk bot; yang diikuti tetap `next_step`.

## Log, alert, ringkasan

Satu baris log per pengiriman: `rid, ref, order, template, result, attempts, ms, to=…<4 digit terakhir>` (tanpa nomor penuh,
tanpa kunci). Alert Telegram hanya untuk `failed`, `failed_config`, `skipped_invalid_phone`, `sent_unconfirmed` (lewat antrean
Telegram yang sama, jadi yang tertolak dicoba lagi). Ringkasan harian (terkirim/gagal/dilewati) dikirim sekali setelah 20.00 WITA
oleh penyapu; penyapu berjalan setelah panggilan AI agent (paling sering tiap 10 menit), jadi ringkasan baru keluar saat ada
panggilan setelah jam itu.

## Preview (tanpa mengirim)

```
POST /api/internal/paid-notify/preview      x-api-key: <INTERNAL_API_KEY>
{ "ref": "TLG-..." }
-> { template, ship_promise, to_number: "628…5432", variables: {"1":..,"4":..}, would_send, blockers: [...], settings }
```

## Menyalakan

1. Tunggu dua template **Approved** di Qontak (cek kategori masih Utility).
2. Isi ID template di env server; `PAID_NOTIFY_TEST_NUMBERS` = nomor internal. Saklar tetap `false`.
3. `preview` untuk satu `ref` uji (kasus 27), lalu satu pembayaran kecil ke nomor internal (kasus 28), balas "kapan dikirim kak?" (kasus 29).
4. Sesuaikan instruksi AI agent dengan `customer_notified` dan `ship_promise`.
5. Baru `PAID_NOTIFY_ENABLED=true`.

## Hasil tes

Kasus 1-26 otomatis di `test/paid-notify.test.js` (lulus). Kasus 27-29 menunggu template Approved dan pembayaran sungguhan.
Perbedaan dari guide: kasus 18 (token) diganti "401 dicoba sekali lagi", karena tidak ada token OAuth.
