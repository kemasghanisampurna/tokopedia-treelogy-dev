# Bot tanpa handover: ubah pesanan, tiket komplain, pesanan otomatis saat lunas

Brief putaran 3 (20 Des 2026): selama bot hanya bisa membaca, setiap perubahan dan komplain berakhir di handover. Tiga hal ini
menutup celah itu. Semua memakai `x-api-key` yang sama dan bentuk jawaban `src/agent-api.js` (selalu 200 untuk kegagalan yang
bisa ditindaklanjuti, `request_id`, `customer_message`, `next_step`).

## A1. Lunas menjadi pesanan

`src/payments/order.js`. Saat Xendit mengonfirmasi PAID (webhook, atau pengecekan `GET /api/payment-link`), server menulis
pesanan di dashboard: sumber **DP** (WhatsApp / direct sales), kode `DP-<ref>` (mis. `DP-TLG-MXVR1Y85-545C83`), tahap `to_ship`.
Isinya: barang (SKU dari katalog), alamat dan penerima, ongkir, diskon, hadiah (di catatan: `HADIAH: ...`), dan ref pembayaran.
Gudang dan pengikut stok diberi tahu seperti pesanan lain.

- Idempotent: kodenya turunan ref, jadi webhook dobel atau pengecekan ulang hanya menghasilkan satu pesanan.
- Gagal menulis? Pembayaran tetap PAID, `order_error` tercatat, tim dapat alert Telegram ("sudah LUNAS tapi pesanan belum
  terbuat, buat manual dengan kode ..."), dan pengecekan berikutnya mencoba lagi.
- `GET /api/payment-link?ref=` mengembalikan `order_id` setelah ada; `get_order_status` dengan kode itu langsung bisa dipakai.
- Diskon dibagi ke baris per unit dalam rupiah utuh; sisa pembulatan (kurang dari jumlah unit, rupiah) tidak dibukukan. Catatan
  pesanan memuat ref sehingga selisih bisa ditelusuri.

## `GET /api/payment-link`

- `?ref=TLG-...` atau `?phone=0812...` (customer di chat baru yang bilang "sudah transfer" tanpa kode). Pencarian lewat nomor
  mengembalikan link terbaru dengan nomor itu, tanpa alamat dan nama (nomor bukan bukti siapa yang bertanya).
- Status `PENDING` dibaca ulang ke Xendit sebelum menjawab, supaya callback yang terlewat tidak membuat yang sudah bayar
  dijawab "belum masuk". Jika Xendit tidak terjangkau, jawaban memakai catatan terakhir.
- `customer_message` dan `next_step` per status (PAID, PENDING, EXPIRED), `expires_at_text` dalam WITA.

## A2. `POST /api/order-change-request`

```json
{ "order_id": "DP-TLG-...", "type": "address", "shipping_address": { "address1": "...", "city": "...", "province": "...", "zip": "60111" }, "phone": "7890", "note": "..." }
{ "order_id": "DP-TLG-...", "type": "items", "items": [{ "key": "powder_45", "quantity": 1 }] }
```

- Hanya pesanan `to_ship` (sudah dibayar, belum ke kurir). `unpaid`, `shipping`, dan `delivered` dijawab `accepted: false`
  dengan `reason` dan kalimat yang sesuai (paket di kurir: perubahan dikoordinasikan dengan kurir, resinya disebut).
- `phone` (4 digit terakhir nomor pesanan) opsional: kalau diisi dan tidak cocok, ditolak (`phone_mismatch`); kalau tidak
  diisi, tim diberi tahu di notifikasi bahwa pemesan belum diverifikasi. Permintaan baru hanya dicatat, tim yang mengubah.
- Disimpan di `change-requests/<CR-id>`; Telegram ke tim. Permintaan yang sama dua kali memberi `change_id` yang sama dan
  tidak mengirim notifikasi kedua.
- Pesanan tidak ketemu: `not_found` dengan kalimat meminta nomor pesanan.

## A3. `POST /api/support-ticket`

`category`: `damaged | wrong_item | missing_item | lost | refund | side_effect`; `order_id` atau `customer.phone` wajib;
`description` wajib; `has_photo` opsional.

- Balasan: `ticket_id` (`TKT-yymmdd-xxxx`), `customer_message` per kategori, `next_step`. Rusak/salah kirim/kurang meminta foto
  bila `has_photo` belum true; setelah foto masuk bot memanggil lagi dengan `has_photo: true` dan tiket yang sama diperbarui
  (tim diberi tahu foto sudah ada). `side_effect` ditandai PRIORITAS dan memuat anjuran konsultasi ke tenaga kesehatan.
  `refund` tetap diputuskan tim, tapi datanya sudah rapi.
- Keluhan yang sama (kategori + pesanan + nomor) di hari yang sama adalah tiket yang sama.
- Disimpan di `support-tickets/<id>`; Telegram ke tim. Belum ada daftar tiket di dashboard: tim bekerja dari notifikasi.

## Pasang di Qontak

Dua action baru, header `x-api-key` = Payment & order key (lihat menu AI Agent):

- `change_order`: `POST /api/order-change-request`. Deskripsi: "Panggil kalau pelanggan minta ganti alamat atau isi pesanan
  yang belum dikirim. Kirim order_id, type, dan data barunya. Kirim customer_message apa adanya."
- `create_support_ticket`: `POST /api/support-ticket`. Deskripsi: "Panggil untuk keluhan produk rusak, salah kirim, kurang,
  paket hilang, permintaan refund, atau keluhan setelah memakai produk. Kirim customer_message apa adanya."
- `check_payment` boleh dipanggil dengan `?phone=` bila customer tidak punya kode TLG.
