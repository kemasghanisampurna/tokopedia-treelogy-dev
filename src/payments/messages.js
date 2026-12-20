import { rp, witaText } from '../agent-text.js';

/**
 * What the buyer is told about a payment, written once per situation so the bot repeats it
 * instead of composing it. (The QA rounds: twice the bot forgot the total and the validity.)
 */

const giftLine = (gifts) => (gifts?.length ? `Bonus: ${gifts.map((g) => g.name).join(', ')}\n` : '');

/** The message that goes with a freshly created link. */
export function linkMessage(p) {
  const until = witaText(p.expires_at);
  return {
    customer_message: [
      'Berikut link pembayarannya, Kak:',
      p.payment_url,
      '',
      `Total yang dibayar ${rp(p.total)} (sudah termasuk ongkir).`,
      `${giftLine(p.gifts)}Link berlaku 24 jam${until ? `, sampai ${until}` : ''}.`.trim(),
      'Setelah membayar, kabari kami di chat ini ya, Kak.',
    ].join('\n'),
    next_step: 'Kirim customer_message apa adanya (link di baris sendiri, total, dan masa berlaku sudah ada di dalamnya). Setelah pelanggan bilang sudah membayar, panggil check_payment dengan ref ini; jangan meminta bukti transfer.',
  };
}

/** The message for asking "has it been paid?", by what the payment says now. */
export function statusMessage(p) {
  const until = witaText(p.expires_at);
  if (p.status === 'PAID') {
    return p.order_id ? {
      customer_message: `Terima kasih, Kak, pembayarannya sudah kami terima. Pesanan Kakak ${p.order_id} sedang kami proses, dan nomor resinya menyusul setelah paket dikirim.`,
      next_step: 'Pembayaran sudah diterima dan pesanan sudah tercatat; jangan handover. Kirim customer_message. Kalau pelanggan menanyakan posisi paket, panggil get_order_status dengan order_id ini.',
    } : {
      customer_message: 'Terima kasih, Kak, pembayarannya sudah kami terima dan pesanan Kakak sedang kami proses.',
      next_step: 'Pembayaran sudah diterima; jangan meminta bukti transfer dan jangan handover. Nomor pesanan akan muncul sebentar lagi: kalau pelanggan menanyakannya, panggil check_payment lagi.',
    };
  }
  if (p.status === 'EXPIRED') {
    return {
      customer_message: 'Link pembayaran yang tadi sudah kedaluwarsa, Kak. Mau kami buatkan link yang baru?',
      next_step: 'Tawarkan link baru. Kalau pelanggan setuju, hitung ulang dengan check_shipping bila alamat atau isi pesanan berubah, lalu buat link baru dengan idempotency_key yang baru.',
    };
  }
  return {
    customer_message: [
      'Pembayarannya belum tercatat masuk ya, Kak. Kalau baru saja membayar, biasanya butuh beberapa menit.',
      p.payment_url ? `Link pembayarannya masih yang sama:\n${p.payment_url}` : '',
      until ? `Berlaku sampai ${until}.` : '',
    ].filter(Boolean).join('\n'),
    next_step: 'Jangan meminta bukti transfer dan jangan menuduh belum bayar. Kirim customer_message. Kalau pelanggan menegaskan sudah membayar, minta mereka mengabari lagi beberapa menit kemudian lalu panggil check_payment sekali lagi.',
  };
}
