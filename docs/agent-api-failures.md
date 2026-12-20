# Kegagalan di endpoint AI agent: kontrak, kode, dan cara menguji

Berlaku untuk `POST /api/checkout-quote`, `GET|POST /api/payment-link`, dan `POST /api/order-status`
(kode: `src/agent-api.js`). Panduan yang sama ada di menu **AI Agent** > kartu "When an action fails".

Prinsip: customer tidak pernah melihat kegagalan teknis. Kegagalan ditangani berlapis, sedekat
mungkin dengan sumbernya. Agent hanya lapis terakhir.

## Bentuk jawaban

Setiap jawaban, sukses atau gagal, membawa `request_id` (juga di header `X-Request-Id`).
Kegagalan yang bisa ditindaklanjuti bot adalah **HTTP 200** dengan:

```json
{ "ok": false,
  "request_id": "rq_3f9a1c2e",
  "error_code": "upstream_unavailable",
  "retryable": true,
  "next_step": "Coba panggil sekali lagi (pakai idempotency_key yang sama bila ada). Kalau tetap gagal, serahkan ke tim lewat human_handover ...",
  "customer_message": "Mohon ditunggu sebentar ya, Kak, pesanannya kami bantu lanjutkan.",
  "error": "rincian untuk bot dan log, bukan untuk customer" }
```

Alasannya: Qontak membaca status non-2xx sebagai "tool rusak", lalu bot menjelaskannya ke customer
sebagai "kendala teknis". Bot membaca isi body, bukan kode status. Hanya tiga hal yang tetap memakai
kode HTTP asli, karena bukan sesuatu yang bisa diselesaikan dalam chat: `401` (kunci salah),
`405` (metode salah), `503` (server belum dikonfigurasi: `PAYMENT_API_KEY` / `XENDIT_SECRET_KEY`).

`customer_message` ditulis di server dan aman diucapkan apa adanya (tes memastikan tidak ada kata
error / kendala / gangguan / sistem / gagal / teknis). `next_step` memberi tahu model apa yang harus
dilakukan.

## Kode

| `error_code` | retryable | Arti | Pesan ke customer |
|---|---|---|---|
| `bad_request` | tidak | data kurang/salah (lihat `error`) | "Boleh dikonfirmasi lagi datanya, Kak?" |
| `address_rejected` | tidak | Shopify tidak bisa mengirim ke kota/provinsi/kode pos itu | "Boleh dicek lagi provinsi dan kode posnya, Kak?" |
| `out_of_stock` | tidak | stok kurang | tawarkan varian/jumlah lain |
| `product_unavailable` | tidak | produk tidak dijual / tidak ada | tawarkan produk lain |
| `order_rejected` | tidak | pesanan ditolak, alasan lain | cek ulang / serahkan ke tim |
| `not_found` | tidak | ref pembayaran tidak ada | "Boleh dicek lagi kodenya, Kak?" |
| `payment_rejected` | tidak | Xendit menolak invoice (4xx) | serahkan ke tim |
| `upstream_unavailable` | ya | Shopify / Xendit / Klik Resi gagal (5xx, 429, tidak terjangkau) | "Mohon ditunggu sebentar ya, Kak ..." |
| `timeout` | ya | melewati anggaran 8 detik | sama |
| `internal_error` | ya | kesalahan tak terduga di server | sama |
| `in_progress` | ya | permintaan dengan `idempotency_key` sama masih berjalan | sama |
| `idempotency_conflict` | tidak | key sama dipakai untuk pesanan berbeda | "Boleh kami pastikan dulu pesanannya ya, Kak?" |

## Apa yang dilakukan server

1. **Anggaran waktu 8 detik per permintaan** (`src/deadline.js`). Klien Shopify, Xendit, dan Klik Resi
   memotong timeout dan berhenti mencoba ulang bila percobaan berikutnya tidak akan sempat selesai.
   Sebelumnya Shopify bisa mencoba lima kali dengan timeout 30 detik per percobaan: satu panggilan
   bisa menggantung lebih lama dari kesabaran Qontak. Ini kandidat kuat penyebab B1 kejadian 1.
2. **Retry di server.** Shopify (5xx, 429, THROTTLED, jaringan) dan Klik Resi sudah mencoba ulang
   dengan jeda naik, kini di dalam anggaran. Pembuatan invoice Xendit **tidak** dicoba ulang otomatis
   (request bisa sudah sampai); pengamannya adalah idempotensi di bawah.
3. **Idempotensi `POST /api/payment-link`.** Kirim `idempotency_key` di body atau header
   `Idempotency-Key` (8-128 karakter; saran: id chat + hash keranjang). Key yang sama dengan pesanan
   yang sama mengembalikan link yang sama (`replayed: true`, HTTP 200), tidak pernah invoice kedua.
   Key sama untuk pesanan berbeda: `idempotency_conflict`. Panggilan serentak: yang kedua mendapat
   `in_progress`. Percobaan yang gagal membebaskan key sehingga retry bot berjalan.
4. **Cache ongkir** per (keranjang, kota, provinsi, kode pos) 5 menit, dan jawaban yang agak lama tetap
   dilayani sampai 30 menit bila Shopify lambat. Katalog sudah memakai salinan terakhir yang berhasil.
5. **Log satu baris per panggilan**: `agent-api {"request_id":"rq_...","endpoint":"checkout-quote",
   "method":"POST","http":200,"ok":false,"ms":812,"error_code":"address_rejected","city":"Bandung",...}`.
   Tanpa nama, telepon, atau alamat lengkap. Cari satu kejadian:
   `journalctl -u treelogy | grep rq_3f9a1c2e`; lihat semua kegagalan:
   `journalctl -u treelogy --since "2026-12-20 16:25" | grep 'agent-api' | grep '"ok":false'`.
6. **Alert Telegram** bila endpoint agent gagal di sisi upstream 3 kali berturut-turut (maks. satu alert
   per 30 menit; sukses mereset hitungan; kesalahan input customer dan kegagalan uji tidak dihitung).
7. **Parameter toleran.** `ref` dibaca dari query, atau dari body (`ref`, `payment_ref`, `reference`).

## Menguji jalur gagal dengan sengaja

Tambahkan header ke action mana pun (hanya bekerja dengan `x-api-key` yang valid, tidak mengubah data):

```
x-agent-test-fail: upstream_unavailable
```

Nilai: semua `error_code` di atas, `slow` (menggantung melewati anggaran, jawabannya `timeout`), dan
`crash` (kesalahan tak terduga, jawabannya `internal_error`). Jawabannya membawa `"simulated": true`
dan tidak ikut hitungan alert. Jalankan dari Bot Preview untuk melihat apakah bot mengikuti
`customer_message` dan memanggil `human_handover`, lalu hapus header.

## Aturan untuk bot (tempel ke instruksi agent)

1. `ok: false` dan `retryable: true`: panggil sekali lagi tanpa memberi tahu customer (pakai
   `idempotency_key` yang sama untuk `create_payment_link`).
2. Tetap gagal, atau `retryable: false` dan `next_step` menyuruh: ucapkan `customer_message` dan panggil
   `human_handover` di balasan yang sama. Jangan menulis "diteruskan ke tim" tanpa memanggilnya.
3. Jangan menyebut error, kendala teknis, gangguan, sistem. Jangan mengarang hasil, meminta bukti
   transfer, atau menyuruh checkout di tempat lain.
4. `ref` untuk `check_payment` ditaruh di URL: `/api/payment-link?ref={{ref}}`.

## Putaran 3 (20 Des 2026)

- Kode baru `needs_handover` (bisa dipaksa lewat `x-agent-test-fail: needs_handover`): jalur "serahkan ke tim"
  teruji tanpa memaksa timeout. Jawabannya menyuruh bot memanggil `human_handover` dengan `request_id`.
- Tidak ada `customer_message` yang menjanjikan "tunggu sebentar": bot tidak bisa mengirim pesan duluan, jadi
  kalimatnya meminta customer mengabari lagi. Tes `no customer sentence admits to a technical problem...` menjaganya.
- Alert Telegram juga dikirim saat server menjawab `needs_handover`, `payment_rejected`, atau `order_rejected`
  (jawaban yang menyuruh bot handover), memuat `request_id` dan kode. Server tidak bisa melihat handover yang
  dilakukan bot di Qontak; alert ini berdasarkan jawaban yang kita kirim.
- Ringkasan durasi harian per endpoint belum dibuat; log per panggilan (`ms`) sudah ada.

## Belum termasuk

- "Goodbye" 60 detik: pengaturan Qontak; cek di kanal WhatsApp asli.
- Uji bayar sungguhan (PAID, lalu EXPIRED): butuh satu pembayaran nyata.
- Waktu balas model; yang dikerjakan di sini hanya menjaga server di bawah 8 detik.
