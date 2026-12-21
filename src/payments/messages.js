import { rp, witaText } from '../agent-text.js';
import { pickTemplate, SHIP_TODAY } from './paid-notify-core.js';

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

/** True once the WhatsApp "payment received" template is known to have gone out (an unconfirmed send does not count). */
export const customerNotified = (p) => p.notify_status === 'sent';

/** Today or the next business day: the promise fixed when the money landed, worked out from the paid time only for older payments. */
export function shipPromiseOf(p) {
  if (p.ship_promise) return p.ship_promise;
  try { return pickTemplate(p.paid_at ?? Date.now()).ship_promise; } catch { return null; }
}

/** The message for asking "has it been paid?", by what the payment says now. */
export function statusMessage(p) {
  const until = witaText(p.expires_at);
  if (p.status === 'PAID') {
    const promise = shipPromiseOf(p);
    const when = promise === SHIP_TODAY ? 'hari ini' : 'di hari kerja berikutnya';
    if (!p.order_id) {
      return {
        customer_message: `Terima kasih, Kak, pembayarannya sudah kami terima. Pesanan Kakak sedang kami proses dan kami kirim ${when}.`,
        next_step: 'SEND_MESSAGE_THEN_HANDOVER',
        hint: 'Pembayaran sudah diterima tapi nomor pesanan belum terbentuk; tim sudah diberi tahu. Kirim customer_message lalu serahkan ke tim, dan jangan meminta bukti transfer.',
      };
    }
    // The buyer was already sent the template with everything in it, so a short answer is enough; if it was not sent, the answer carries it all.
    return {
      customer_message: customerNotified(p)
        ? `Iya Kak, pembayarannya sudah kami terima dan pesanan ${p.order_id} sedang kami siapkan. Pesanannya kami kirim ${when} ya.`
        : `Terima kasih, Kak, pembayarannya sudah kami terima. Pesanan Kakak ${p.order_id} sedang kami siapkan dan kami kirim ${when}. Nomor resinya kami kirim di chat ini begitu paket diserahkan ke kurir.`,
      next_step: 'SEND_MESSAGE_ONLY',
      hint: 'Pembayaran sudah diterima dan pesanan tercatat. Kirim customer_message. Kalau pelanggan menanyakan posisi paket, panggil get_order_status dengan order_id ini.',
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
