# Bot tanpa handover: ubah pesanan, tiket komplain, pesanan otomatis saat lunas

Brief putaran 3 (20 Des 2026): selama bot hanya bisa membaca, setiap perubahan dan komplain berakhir di handover. Tiga hal ini
menutup celah itu. Semua memakai `x-api-key` yang sama dan bentuk jawaban `src/agent-api.js` (selalu 200 untuk kegagalan yang
bisa ditindaklanjuti, `request_id`, `customer_message`, `next_step`).

## A1. Link pembayaran = draft order Shopify, lunas = pesanan Shopify

`src/payments/shopify-order.js` (diubah 21 Des 2026; sebelumnya server menulis pesanan `DP-` sendiri di dashboard, itu dihapus).

- **Link dibuat** -> `draftOrderCreate` di latar (pembeli tidak menunggu): barang, alamat, ongkir, diskon/voucher, catatan, hadiah
  (di catatan `HADIAH: ...` dan atribut `Hadiah`), tag **`AI agent`**, `xendit`, dan ref pembayaran. Tag ikut ke pesanan.
- **Xendit PAID** (webhook, atau pengecekan `GET /api/payment-link`) -> `draftOrderComplete` tanpa argumen tambahan, yang menandai
  pesanan **lunas** (default Shopify). Draft yang belum ada (gagal dibuat tadi, atau dihapus di admin) dibuat dulu, atau ditemukan
  lewat tag ref, lalu diselesaikan.
- Shopify lalu mengirim `orders/paid`; webhook Shopify yang sudah ada menarik pesanan itu ke dashboard seperti pesanan Shopify lain,
  dengan nomor Shopify-nya (`#17271`). Tidak ada lagi tulis ke daftar pesanan dashboard dari sisi pembayaran.
- **Link kedaluwarsa** (EXPIRED) -> draft yang belum dibayar dihapus (`draftOrderDelete`); draft yang sudah jadi pesanan tidak pernah disentuh.
- `order_id` di catatan pembayaran = nama pesanan Shopify (`#17271`); itulah yang dilihat pembeli dan dipakai `get_order_status`.
  Indeks `payments-order/<nama>` -> ref dipakai permintaan ubah pesanan untuk menghitung selisih harga dari alamat dan ongkir yang dibayar.
- Idempotent: satu kunci kunci per pembayaran (satu proses, satu antrean), cek status draft sebelum menyelesaikan, dan pencarian lewat
  tag bila id draft tidak sempat tersimpan. Webhook dobel, pengecekan ulang, dan balapan antara draft dan pembayaran tetap menghasilkan satu draft dan satu pesanan.
- Gagal (mis. stok tidak cukup)? Pembayaran tetap PAID, `order_error` tercatat, tim dapat alert Telegram ("sudah LUNAS tapi pesanan
  belum terbuat", dengan nama draft untuk diselesaikan manual), dan pengecekan berikutnya mencoba lagi.
- Total di Shopify dibandingkan dengan yang dibayar; selisih (harga berubah antara penawaran dan bayar) dikabari ke tim, pesanan tetap dibuat.
- Divalidasi ke schema Admin API 2026-07; `draftOrderCalculate` dengan isi draft yang sama diuji ke toko asli tanpa membuat apa pun.

## `GET /api/payment-link`

- `?ref=TLG-...` atau `?phone=0812...` (customer di chat baru yang bilang "sudah transfer" tanpa kode). Pencarian lewat nomor
  mengembalikan link terbaru dengan nomor itu, tanpa alamat dan nama (nomor bukan bukti siapa yang bertanya).
- Status `PENDING` dibaca ulang ke Xendit sebelum menjawab, supaya callback yang terlewat tidak membuat yang sudah bayar
  dijawab "belum masuk". Jika Xendit tidak terjangkau, jawaban memakai catatan terakhir.
- `customer_message` dan `next_step` per status (PAID, PENDING, EXPIRED), `expires_at_text` dalam WITA.

## Kontrak `order-change-request` dan `support-ticket` (final, 20 Des 2026)

Kode: `src/agent/request-core.js` (kosakata, normalisasi, guard penyalahgunaan, Telegram), `change-requests.js`,
`support-tickets.js`, `request-sweep.js`. Tes: `test/agent-requests.test.js` (40 tes, termasuk tes 1-35 dari brief).

### Prinsip

- Pemanggilnya model bahasa di belakang form yang hanya mengenal **string datar**. Nilai bisa kosong, `"null"`, `"-"`,
  `"n/a"`, atau `{{variabel}}` yang tidak terganti: semuanya dianggap **tidak diisi**. Array dikirim sebagai string JSON
  (`new_items`) dan juga diterima sebagai array asli; JSON rusak = pertanyaan (`invalid_input`), bukan 500.
- Server yang memutuskan. Dua endpoint ini **hanya mencatat** dan memberi tahu tim; Shopify, marketplace, stok, dan Xendit
  tidak disentuh. `before`, snapshot pesanan, tanggal beli, dan garansi dihitung server dari data pesanan.
- Semua hasil yang bisa ditindaklanjuti HTTP 200. Hanya key salah yang 401 (dan 405/503 untuk metode salah dan server belum
  dikonfigurasi). Body maksimal 10 KB (lebih = `invalid_input`).

### Bentuk jawaban

```json
{ "ok": true, "request_id": "rq_...", "result": "accepted", "error_code": null, "retryable": false,
  "customer_message": "...", "next_step": "SEND_MESSAGE_ONLY", "data": {} }
```

`result`: `accepted | duplicate | rejected | needs_info | not_found | failed` (`ok` true hanya untuk `accepted` dan `duplicate`).
`next_step`: `SEND_MESSAGE_ONLY | SEND_MESSAGE_THEN_HANDOVER | ASK_CUSTOMER`. `error_code` dari daftar tertutup
(`ERROR_CODES` di `request-core.js`). Kosakata ini dikunci oleh fungsi `reply()`: jawaban di luar daftar tidak bisa dibuat
(tes `the vocabulary is closed`). Kegagalan tak terduga dan mode uji (`x-agent-test-fail`) memakai bentuk yang sama
(`result: failed`, `next_step: SEND_MESSAGE_THEN_HANDOVER`, `data: {}`), dan mode uji tidak menulis apa pun dan tidak
mengirim Telegram.

`customer_message` tidak kosong dan dijaga satu tes atas seluruh kalimat yang dihasilkan: tanpa "sistem", "error", "server",
"gagal", "saya", "Anda", "tunggu sebentar", tanda pisah panjang, emoji, nominal rupiah, "tiket #", alamat, nomor HP, email.

Perbedaan kecil dari brief: `request_id` berawalan `rq_` (sama dengan endpoint lain dan dengan pencarian log
`journalctl -u treelogy | grep rq_...`), bukan `req_`.

### `POST /api/order-change-request`

Parameter resmi (alias lama tetap diterima): `order_id`, `type`, `phone_last4`, `recipient_name`, `recipient_phone`,
`address1`, `district`, `city`, `province`, `zip`, `new_items`, `note`, `idempotency_key`.
Alias: `order_no`/`no_pesanan` (order_id), `phone`/`last4`/`no_hp` (phone_last4), `address`/`alamat` (address1),
`kota`, `provinsi`, `kode_pos`, `items` (new_items), `catatan`; objek `shipping_address` juga dibaca. Field lain
(termasuk `price`, `total`, `discount`) **diabaikan dan namanya dicatat** di log baris panggilan (`ignored_fields`).

| Guard | Yang diperiksa | Jawaban kalau gagal |
|---|---|---|
| G0 | `x-api-key` | HTTP 401 |
| G1 | `order_id`, `type` (sinonim: alamat; produk/product/item/varian/jumlah). Yang tak pernah diubah di sini (harga, diskon, voucher, ongkir, total, hadiah, bayar, kurir, batal, refund) | `needs_info`/`invalid_input`; yang tak boleh diubah: `rejected`/`field_not_changeable` + handover |
| rate | 5 permintaan per jam per order per endpoint | `rejected`/`too_many_requests` + handover |
| G2 | pesanan ada (pencarian yang sama dengan `order-status`) | `not_found`, `ASK_CUSTOMER` |
| G3 | `phone_last4` cocok dengan nomor di pesanan. Tiga salah dalam sejam mengunci pesanan 1 jam (alert Telegram sekali); panggilan berikutnya, walau benar, `verification_locked` + handover. Tanpa `phone_last4`: lanjut, `verified:false`, Telegram memperingatkan | `rejected`/`verification_failed`, `ASK_CUSTOMER` |
| G4 | channel: marketplace (Tokopedia, Shopee, TikTok) `channel_not_changeable`, jelaskan lewat aplikasinya; manual selain WhatsApp (DP) diteruskan ke tim | `SEND_MESSAGE_ONLY` / handover |
| G5 | tahap `to_ship` saja, lewat `isChangeable()` yang **sama** dengan `changeable` di `order-status` (tes 20) | `already_shipped` (kurir dan resi disebut, handover), `not_paid`, `order_closed` |
| G6 | isi valid dan berbeda. Alamat: jalan, kota, provinsi, kode pos 5 digit, wilayah dicek ke Shopify (fungsi ongkir yang sama; kalau Shopify tak terjangkau, lanjut dan tim diberi tahu "wilayah belum dicek"). Produk: `key` katalog atau nama biasa ("kapsul 180"), jumlah 1-20, stok | `address_rejected`, `item_unavailable`, `invalid_input` (`needs_info`, `ASK_CUSTOMER`); sama dengan sekarang: `no_change` |
| G7 | permintaan yang sama persis = `duplicate`, **tanpa Telegram baru** | `duplicate`, `ok:true` |
| G8 | satu permintaan `open` per order per type; isi berbeda **memperbarui** catatan itu (riwayat bertambah) dan Telegram berlabel `DIPERBARUI` | `accepted`, `updated_existing:true` |
| G9 | simpan dulu, Telegram kemudian. Simpan gagal: `failed`, `retryable:true`, handover. Telegram gagal: tetap `accepted`, pesan diantrekan dan dikirim ulang oleh sapuan | |

Perubahan produk: selisih harga dihitung server dengan fungsi `checkout-quote` (pesanan WhatsApp: seluruh quote termasuk
ongkir dan gratis ongkir dari catatan pembayarannya; pesanan lain: barang saja) dan disimpan di `price_diff` bersama
perubahan hadiah dan peringatan turun di bawah batas gratis ongkir. **Angkanya tidak pernah masuk `customer_message`.**

### `POST /api/support-ticket`

Parameter resmi: `category`, `description`, `order_id`, `customer_name`, `order_date`, `channel`, `phone_last4`,
`has_photo`, `product`, `usage_days`, `daily_dose`, `idempotency_key`. `category` menerima kata Indonesia
(rusak/penyok/segel, salah kirim, kurang, hilang, belum sampai/telat, efek samping/alergi/mual/gatal, refund) dan
**tidak dikenal jadi `other`, tidak ditolak**. `has_photo` hanya penanda (`"true"`, `"1"`, `"ya"`): bot tidak melihat foto,
tim melihatnya di chat Qontak.

| Guard | Yang diperiksa |
|---|---|
| T0 | `x-api-key` (401) |
| T1 | `description` minimal 5 karakter (dipotong 1000), kategori dipetakan, `order_id` atau nama |
| T2 | pesanan lewat `order_id`, atau nama + tanggal + channel (pencocokan `order-status`). Lebih dari satu cocok = `needs_info`. **Tidak ketemu = tiket tetap dibuat** dengan `order_matched:false` |
| T3 | `phone_last4` dicek bila ada (guard kunci yang sama). Refund wajib dan harus cocok. Keluhan `side_effect` tidak pernah ditolak karena nomor: hanya `verified:false` |
| T4 | rusak/salah kirim/kurang: pesanan harus sudah dikirim atau diterima (`not_delivered_yet`, `order_closed`). `late`/`lost`: di bawah ambang (7 hari kerja, `SUPPORT_LATE_DAYS`) `still_in_transit` dengan posisi paket, tanpa tiket; di atasnya tiket dibuat |
| T5 | rusak/salah kirim/kurang tanpa foto: tiket `waiting_photo`, `ASK_CUSTOMER`; foto menyusul memperbarui tiket yang sama jadi `open` |
| T6 | satu tiket aktif per order (atau per kontak) per kategori; panggilan berikutnya menambah riwayat. Isi sama = `duplicate`; tiket tanpa aktivitas 14 hari tidak ikut dipakai lagi |
| T7 | simpan, lalu Telegram (antrean ulang bila gagal) |

Refund: `within_guarantee` (60 hari sejak tanggal beli) dihitung server dan disimpan di tiket, **tidak dikirim ke bot**, dan
tidak pernah menolak; tim memutuskan. `side_effect`: `priority:"high"`, kalimat memuat hentikan konsumsi dan konsultasi ke
dokter atau tenaga kesehatan, label PRIORITAS. Nomor rekening, kartu, CVV, PIN, OTP, dan NIK dalam `description`/`note`
diganti `[disembunyikan]` sebelum disimpan dan sebelum ke Telegram (nomor HP dibiarkan). Perbedaan kecil dari brief:
refund tanpa pesanan yang cocok dijawab `not_found` (tidak bisa diverifikasi), bukan tiket.

### Konsistensi dan keamanan

- Satu sumber: `changeable`/tahap/kurir/resi dari `order-status`; harga dari `checkout-quote`; nama produk dari resolver
  katalog yang sama; normalisasi nomor HP satu fungsi; waktu simpan UTC dan tampil WITA.
- Jawaban dan `data` tidak pernah memuat alamat lama, nomor HP, nama penerima, atau email. Alamat lama hanya ada di Telegram tim.
- Log per panggilan: `request_id`, endpoint, `order_id`, `result`, `error_code`, `guard`, durasi, `ignored_fields`. Tanpa nomor HP dan alamat.
- Disimpan di `change-requests/<CR-...>` dan `support-tickets/<TKT-...>` dengan `history` (tidak ada penghapusan).

### Menutup permintaan (catatan terbuka di brief)

Tim bekerja dari Telegram dan belum punya layar untuk menandai selesai, jadi penutupan **otomatis**
(`src/agent/request-sweep.js`, paling sering tiap 10 menit, setelah jawaban terkirim): permintaan ubah alamat/produk
menjadi `done` saat pesanannya pindah dari `to_ship`; tiket menjadi `resolved` setelah 14 hari tanpa aktivitas.
Perintah `/done` di Telegram belum dibuat (butuh webhook masuk dari Telegram). Sapuan yang sama mengirim ulang pesan
Telegram yang tertolak.

### Daftar parameter untuk Qontak

**`change_order`** → `POST /api/order-change-request`: `order_id`, `type`, `phone_last4`, `recipient_name`,
`recipient_phone`, `address1`, `district`, `city`, `province`, `zip`, `new_items`, `note`.

**`create_support_ticket`** → `POST /api/support-ticket`: `category`, `description`, `order_id`, `customer_name`,
`order_date`, `channel`, `phone_last4`, `has_photo`, `product`, `usage_days`, `daily_dose`.

Header: `x-api-key` (Payment & order key) dan `Content-Type: application/json`. Semua parameter bertipe string.
Bot membaca `customer_message` apa adanya dan mengikuti `next_step`:
`SEND_MESSAGE_ONLY` kirim dan selesai; `SEND_MESSAGE_THEN_HANDOVER` kirim lalu panggil `human_handover`;
`ASK_CUSTOMER` kirim pertanyaannya, tunggu jawaban, panggil endpoint yang sama lagi.

## Pasang di Qontak

Dua action di atas, deskripsi singkat: "Panggil kalau pelanggan minta ganti alamat atau isi pesanan yang belum dikirim" dan
"Panggil untuk keluhan produk rusak, salah kirim, kurang, paket hilang atau terlambat, refund, atau keluhan setelah memakai
produk". `check_payment` boleh dipanggil dengan `?phone=` bila customer tidak punya kode TLG.

## Template WhatsApp setelah bayar

Server mengirim sendiri template "pembayaran berhasil" begitu Xendit mengonfirmasi lunas; bot tidak mengirimnya. Detail, env, aturan 15.00 WITA
dan hasil tes: `docs/paid-notify.md`. `check_payment` (PAID) sekarang membawa `customer_notified` dan `ship_promise`, dan `next_step`
`SEND_MESSAGE_ONLY` (atau `SEND_MESSAGE_THEN_HANDOVER` bila pesanan belum terbentuk).
