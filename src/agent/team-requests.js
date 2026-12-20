import crypto from 'node:crypto';
import { readDoc, writeDoc, updateDoc } from '../store/index.js';
import { AgentFailure } from '../agent-api.js';
import { cleanAddress, cleanBasket } from '../payments/checkout.js';
import { findOrderExact } from '../order-status.js';
import { VARIANT_MAP } from './catalog.js';
import { phoneDigits } from '../fuzzy.js';
import { escapeHtml, sendTelegram } from '../notify/telegram.js';

/**
 * What the bot can hand to the team without handing over the chat.
 *
 * Before, anything that was not "read an order" ended in a handover: a new address, a different
 * product, a damaged jar. These two requests are written down (so nothing lives only in a chat),
 * the team is told on Telegram with everything needed to act, and the buyer gets a sentence that
 * says what happens next. Refunds are the owner's call and always go to the team, but as a ticket
 * whose data is already tidy when somebody opens the chat.
 *
 * Both are idempotent for the same content: a bot that retries gets the same id, not a second
 * notification.
 */

const clean = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const stamp = (now) => new Date(now).toISOString().slice(2, 10).replace(/-/g, '');
const sha = (value) => crypto.createHash('sha256').update(value).digest('hex').slice(0, 40);
const rid = (prefix, now) => `${prefix}-${stamp(now)}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

const defaultNotify = (html, key) => sendTelegram(html, { key });
const tell = (notify, html, key) => Promise.resolve(notify(html, key)).catch((error) => console.warn(`team-requests: notifikasi gagal - ${error.message}`));

const addressText = (a) => [a.name, a.phone, [a.address1, a.address2, a.district, a.city, `${a.province} ${a.zip}`].filter(Boolean).join(', ')].filter(Boolean).join(' · ');

const lastDigits = (phone, n = 4) => phoneDigits(phone).slice(-n);

// --- A2: change an order ------------------------------------------------------------------------

export const CHANGE_TYPES = ['address', 'items'];

/** Why a change cannot be taken, by where the order is. */
function refusal(stage, d) {
  const id = d.order_id;
  switch (stage) {
    case 'unpaid': return { reason: 'unpaid', customer_message: `Pesanan ${id} belum dibayar, Kak, jadi belum diproses. Kalau ada yang ingin diubah, kami buatkan rincian dan link pembayaran yang baru.`, next_step: 'Pesanan belum dibayar: tidak ada yang perlu diubah di pesanan. Hitung ulang dengan check_shipping memakai data yang benar dan buat link pembayaran baru bila pelanggan setuju.' };
    case 'shipping': return { reason: 'already_shipped', customer_message: `Pesanan ${id} sudah diserahkan ke kurir${d.shipping.courier ? ` (${d.shipping.courier}${d.shipping.tracking_number ? `, resi ${d.shipping.tracking_number}` : ''})` : ''}, Kak, jadi perubahannya perlu dikoordinasikan langsung dengan kurir. Kakak bisa menghubungi kurirnya dengan nomor resi tersebut.`, next_step: 'Jangan menjanjikan perubahan. Kirim customer_message. Kalau pelanggan meminta bantuan lebih lanjut, baru hubungkan ke tim lewat human_handover.' };
    case 'delivered': case 'completed': return { reason: 'already_delivered', customer_message: `Pesanan ${id} sudah sampai, Kak, jadi alamat atau isinya tidak bisa diubah lagi. Kalau ada keluhan soal pesanannya, kabari kami ya.`, next_step: 'Pesanan sudah selesai: tidak bisa diubah. Kalau ada keluhan (rusak, kurang, salah kirim), pakai create_support_ticket.' };
    default: return { reason: 'not_changeable', customer_message: `Pesanan ${id} sudah tidak bisa diubah, Kak (${d.status.text.toLowerCase()}).`, next_step: 'Sampaikan apa adanya; jangan menjanjikan perubahan.' };
  }
}

/** @returns {{order_id: string, type: string, address?: object, items?: Array, note: string, phone: string}} */
export function cleanChange(body) {
  const order_id = clean(body?.order_id, 60);
  if (!order_id) throw new AgentFailure('bad_request', 'order_id wajib diisi');
  const type = clean(body?.type, 20);
  if (!CHANGE_TYPES.includes(type)) throw new AgentFailure('bad_request', `type harus salah satu: ${CHANGE_TYPES.join(', ')}`);
  const out = { order_id, type, note: clean(body?.note, 300), phone: clean(body?.phone, 30) };
  try {
    if (type === 'address') out.address = cleanAddress(body?.shipping_address ?? body?.address, {}, { street: true });
    else out.items = cleanBasket(body?.items).map((l) => ({ ...l, label: VARIANT_MAP.find((r) => `gid://shopify/ProductVariant/${r.id}` === l.variantId)?.name ?? l.variantId.split('/').pop() }));
  } catch (error) {
    throw new AgentFailure('bad_request', error.message);
  }
  return out;
}

export async function requestOrderChange(body, deps = {}) {
  const input = cleanChange(body);
  const now = deps.now?.() ?? Date.now();
  const order = await findOrderExact(input.order_id, deps.orders);
  if (!order) {
    throw new AgentFailure('not_found', 'pesanan tidak ditemukan', {
      customer_message: 'Pesanan itu belum kami temukan, Kak. Boleh dicek lagi nomor pesanannya?',
      next_step: 'Minta pelanggan memastikan nomor pesanan (ada di pesan atau email konfirmasi), lalu kirim lagi. Jangan mengarang nomor.',
    });
  }
  // Only whoever placed the order may ask. A phone that is given and does not match stops it; one not given is flagged to the team.
  let verified = false;
  if (input.phone) {
    const given = phoneDigits(input.phone);
    const theirs = phoneDigits(order.buyerPhone);
    if (given.length < 4 || !theirs || !theirs.endsWith(given.slice(-4))) {
      return { ok: true, accepted: false, reason: 'phone_mismatch', order_id: String(order.id),
        customer_message: 'Supaya aman, boleh dikonfirmasi 4 digit terakhir nomor HP yang dipakai saat memesan, Kak?',
        next_step: 'Minta 4 digit terakhir nomor HP yang dipakai memesan, lalu kirim lagi dengan phone itu. Jangan menyebut detail pesanan sebelum cocok.' };
    }
    verified = true;
  }

  const d = await (deps.describe ?? (async (o) => (await import('../order-status.js')).describeOrder(o, { now: () => now, stored: async () => null, configured: () => false, track: async () => ({}) })))(order);
  if (d.status.stage !== 'to_ship') return { ok: true, accepted: false, order_id: d.order_id, ...refusal(d.status.stage, d) };

  const payload = input.type === 'address' ? input.address : input.items.map(({ variantId, quantity, label }) => ({ variant_id: variantId, quantity, label }));
  const idem = `change-requests-idem/${sha(`${d.order_id}|${input.type}|${JSON.stringify(payload)}`)}`;
  let id = null;
  let replayed = false;
  await updateDoc(idem, (current) => {
    if (current?.id) { id = current.id; replayed = true; return current; }
    id = rid('CR', now); replayed = false;
    return { id, at: now };
  }, null);

  const what = input.type === 'address' ? 'alamat' : 'produk';
  if (!replayed) {
    await writeDoc(`change-requests/${id}`, {
      id, status: 'open', type: input.type, order_id: d.order_id, channel: d.channel, verified, data: payload, note: input.note, created_at: new Date(now).toISOString(),
    });
    const lines = [
      `<b>✏️ Permintaan ganti ${what}</b> · ${escapeHtml(d.order_id)} (${escapeHtml(id)})`,
      input.type === 'address' ? `Alamat baru: ${escapeHtml(addressText(input.address))}` : `Isi baru: ${escapeHtml(input.items.map((l) => `${l.quantity}x ${l.label}`).join(', '))}`,
      input.note ? `Catatan: ${escapeHtml(input.note)}` : '',
      verified ? 'Nomor HP pemesan cocok.' : '⚠️ Nomor HP pemesan BELUM dicek: pastikan ini memang pemesannya sebelum mengubah.',
      'Pesanan masih "to ship": ubah sebelum diserahkan ke kurir, lalu kabari pelanggan di chat.',
    ].filter(Boolean);
    void tell(deps.notify ?? defaultNotify, lines.join('\n'), `change-${id}`);
  }
  return {
    ok: true, accepted: true, change_id: id, order_id: d.order_id, type: input.type, ...(replayed ? { replayed: true } : {}),
    customer_message: `Permintaan ganti ${what} untuk pesanan ${d.order_id} sudah kami catat ya, Kak. Kami kabari di chat ini setelah diperbarui.`,
    next_step: 'Kirim customer_message apa adanya. Perubahan dikerjakan tim dari notifikasi; jangan menjanjikan jam selesai dan jangan handover untuk ini.',
  };
}

// --- A3: a complaint ticket ------------------------------------------------------------------------

export const CATEGORIES = {
  damaged: { label: 'Produk rusak', photo: true, emoji: '📦' },
  wrong_item: { label: 'Salah kirim', photo: true, emoji: '🔀' },
  missing_item: { label: 'Barang kurang', photo: true, emoji: '➖' },
  lost: { label: 'Paket hilang', photo: false, emoji: '🔎' },
  refund: { label: 'Permintaan refund', photo: false, emoji: '💸' },
  side_effect: { label: 'Efek samping / keluhan kesehatan', photo: false, emoji: '🩺', urgent: true },
};

const TICKET_CLOSING = 'Tim kami akan menindaklanjutinya lewat chat ini.';

function ticketMessage(category, id, hasPhoto) {
  const c = CATEGORIES[category];
  const photo = c.photo ? (hasPhoto ? ' Foto yang Kakak kirim sudah kami terima.' : ' Boleh dikirimkan foto produk dan kemasannya di chat ini, Kak?') : '';
  switch (category) {
    case 'refund': return `Permintaan refund Kakak sudah kami catat dengan nomor tiket ${id}. Permintaan refund kami proses lewat tim, dan ${TICKET_CLOSING.charAt(0).toLowerCase()}${TICKET_CLOSING.slice(1)}`;
    case 'side_effect': return `Terima kasih sudah memberi tahu kami, Kak. Keluhan Kakak sudah kami catat dengan nomor tiket ${id}. Kalau keluhannya terasa berat, sebaiknya berhenti dulu dan konsultasikan ke tenaga kesehatan. ${TICKET_CLOSING}`;
    case 'lost': return `Mohon maaf atas ketidaknyamanannya, Kak. Laporan paket yang belum sampai sudah kami catat dengan nomor tiket ${id}. ${TICKET_CLOSING}`;
    default: return `Mohon maaf atas ketidaknyamanannya, Kak. Keluhan "${c.label.toLowerCase()}" sudah kami catat dengan nomor tiket ${id}.${photo} ${TICKET_CLOSING}`;
  }
}

export function cleanTicket(body) {
  const category = clean(body?.category, 20);
  if (!Object.hasOwn(CATEGORIES, category)) throw new AgentFailure('bad_request', `category harus salah satu: ${Object.keys(CATEGORIES).join(', ')}`);
  const description = clean(body?.description, 1000);
  if (!description) throw new AgentFailure('bad_request', 'description wajib diisi (apa yang dialami pelanggan, dengan kata-kata pelanggan)');
  const order_id = clean(body?.order_id, 60);
  const name = clean(body?.customer?.name ?? body?.name, 120);
  const phone = clean(body?.customer?.phone ?? body?.phone, 30);
  if (!order_id && !phone) throw new AgentFailure('bad_request', 'kirim order_id, atau phone pelanggan, supaya tim tahu pesanan yang mana');
  return { category, description, order_id, name, phone, has_photo: body?.has_photo === true || body?.has_photo === 'true' };
}

export async function createSupportTicket(body, deps = {}) {
  const input = cleanTicket(body);
  const now = deps.now?.() ?? Date.now();
  const c = CATEGORIES[input.category];
  const day = new Date(now).toISOString().slice(0, 10);
  const idem = `support-tickets-idem/${sha(`${input.category}|${input.order_id}|${phoneDigits(input.phone)}|${day}`)}`;
  let id = null;
  let replayed = false;
  await updateDoc(idem, (current) => {
    if (current?.id) { id = current.id; replayed = true; return current; }
    id = rid('TKT', now); replayed = false;
    return { id, at: now };
  }, null);

  const key = `support-tickets/${id}`;
  let photoArrived = false;
  const ticket = await updateDoc(key, (t) => {
    photoArrived = false;
    if (!t) return { id, status: 'open', category: input.category, order_id: input.order_id, name: input.name, phone: input.phone, descriptions: [input.description], has_photo: input.has_photo, created_at: new Date(now).toISOString() };
    if (input.has_photo && !t.has_photo) photoArrived = true;
    return { ...t, has_photo: t.has_photo || input.has_photo, descriptions: t.descriptions.includes(input.description) ? t.descriptions : [...t.descriptions, input.description].slice(-5) };
  }, null);

  if (!replayed || photoArrived) {
    const lines = [
      `<b>${c.emoji} Tiket ${escapeHtml(c.label)}</b>${c.urgent ? ' · <b>PRIORITAS</b>' : ''} · ${escapeHtml(id)}${replayed ? ' (pembaruan)' : ''}`,
      input.order_id ? `Pesanan: ${escapeHtml(input.order_id)}` : '',
      [input.name, input.phone].filter(Boolean).length ? `Pelanggan: ${escapeHtml([input.name, input.phone].filter(Boolean).join(' · '))}` : '',
      `Keluhan: ${escapeHtml(input.description)}`,
      c.photo ? (ticket.has_photo ? 'Foto: sudah dikirim pelanggan di chat.' : 'Foto: BELUM ada, bot sudah memintanya.') : '',
      'Buka chat pelanggan di Qontak untuk menindaklanjuti.',
    ].filter(Boolean);
    void tell(deps.notify ?? defaultNotify, lines.join('\n'), `ticket-${id}-${photoArrived ? 'photo' : 'new'}`);
  }

  const needsPhoto = c.photo && !ticket.has_photo;
  return {
    ok: true, ticket_id: id, category: input.category, ...(replayed ? { replayed: true } : {}),
    customer_message: ticketMessage(input.category, id, ticket.has_photo),
    next_step: needsPhoto
      ? 'Kirim customer_message. Pelanggan diminta foto produk dan kemasan: setelah foto masuk di chat, panggil endpoint ini lagi dengan data yang sama dan has_photo true (tiket yang sama diperbarui, tidak dobel).'
      : 'Kirim customer_message apa adanya. Tim menindaklanjuti dari notifikasi; jangan menjanjikan hasil atau waktu penyelesaian, dan jangan handover untuk ini kecuali pelanggan meminta berbicara dengan orang.',
  };
}
