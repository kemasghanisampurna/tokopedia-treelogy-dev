import { updateDoc } from '../store/index.js';
import { findOrderExact, describeOrder, matchByName, cleanLookup, LookupError, defaults as orderDefaults, CHANNEL_LABEL } from '../order-status.js';
import { fold } from '../fuzzy.js';
import { witaText } from '../agent-text.js';
import { escapeHtml } from '../notify/telegram.js';
import {
  reply, pick, text, last4, flag, orderKey, strangers, redact, sha, newId, digits, DAY,
  takeRate, isLocked, noteVerifyFailure, tellTeam, bold,
} from './request-core.js';

/**
 * POST /api/support-ticket: a complaint the bot cannot settle, written down so the team starts with the facts.
 *
 * A complaint is never lost for want of a match: an order that cannot be found still becomes a ticket
 * (marked order_matched:false). What this endpoint does decide is only what the facts already settle:
 * a parcel still on its way is not a lost parcel, goods not yet shipped are not damaged. Guards T0-T7.
 */

export const CATEGORIES = ['damaged', 'wrong_item', 'missing_item', 'lost', 'late', 'refund', 'side_effect', 'other'];
export const TICKET_PARAMS = ['category', 'description', 'order_id', 'customer_name', 'order_date', 'channel', 'phone_last4', 'has_photo', 'product', 'usage_days', 'daily_dose', 'idempotency_key'];
const ALIASES = {
  category: ['category', 'kategori', 'type'],
  description: ['description', 'deskripsi', 'keluhan', 'detail'],
  order_id: ['order_id', 'order_no', 'no_pesanan', 'nomor_pesanan'],
  customer_name: ['customer_name', 'nama', 'name', 'nama_pemesan'],
  order_date: ['order_date', 'tanggal', 'date', 'tanggal_pesanan'],
  channel: ['channel', 'kanal', 'marketplace'],
  phone_last4: ['phone_last4', 'phone_last_4', 'last4', 'phone', 'no_hp', 'hp'],
  has_photo: ['has_photo', 'foto', 'photo'],
  product: ['product', 'produk'],
  usage_days: ['usage_days', 'lama_pakai'],
  daily_dose: ['daily_dose', 'dosis'],
  idempotency_key: ['idempotency_key'],
};
const ALL_ALIASES = Object.values(ALIASES).flat();

/** Late and lost are not raised before this many working days with the courier. `SUPPORT_LATE_DAYS` overrides it. */
export const LATE_AFTER_WORKING_DAYS = () => Number(process.env.SUPPORT_LATE_DAYS) || 7;
export const GUARANTEE_DAYS = 60;
const STALE_AFTER_MS = 14 * DAY;
const NEEDS_PHOTO = new Set(['damaged', 'wrong_item', 'missing_item']);
const ACTIVE = new Set(['waiting_photo', 'open', 'in_progress']);

const LABEL = {
  damaged: 'KOMPLAIN: RUSAK', wrong_item: 'KOMPLAIN: SALAH KIRIM', missing_item: 'KOMPLAIN: KURANG', lost: 'KOMPLAIN: PAKET HILANG',
  late: 'KOMPLAIN: TERLAMBAT', refund: 'REFUND', side_effect: 'PRIORITAS: EFEK SAMPING', other: 'KOMPLAIN: LAINNYA',
};

/** A category from what the bot wrote: the official word, or an Indonesian one; anything else is `other`. */
export function categoryOf(raw) {
  const t = fold(text(raw, 60)).replace(/ /g, '_');
  if (CATEGORIES.includes(t)) return t;
  const spaced = fold(text(raw, 60));
  if (/(efek samping|alergi|mual|gatal|pusing|ruam|diare|sakit perut|muntah|bentol)/.test(spaced)) return 'side_effect';
  if (/(refund|uang kembali|pengembalian dana|kembalikan uang|minta kembali)/.test(spaced)) return 'refund';
  if (/(belum sampai|telat|terlambat|lama sekali|belum diterima)/.test(spaced)) return 'late';
  if (/(hilang)/.test(spaced)) return 'lost';
  if (/(salah kirim|salah produk|salah barang|keliru|beda produk)/.test(spaced)) return 'wrong_item';
  if (/(kurang|tidak lengkap|tidak komplit|missing)/.test(spaced)) return 'missing_item';
  if (/(rusak|penyok|segel|bocor|pecah|cacat|tumpah|damaged)/.test(spaced)) return 'damaged';
  return 'other';
}

// --- answers --------------------------------------------------------------------------------------------------

const ask = (customer_message, error_code = 'invalid_input') => reply({ result: 'needs_info', error_code, customer_message, next_step: 'ASK_CUSTOMER' });
const refuse = (error_code, customer_message, next_step = 'SEND_MESSAGE_ONLY') => reply({ result: 'rejected', error_code, customer_message, next_step });

/** Weekdays between two moments (a courier's "working days"), counting the days after the first. */
export function workingDays(fromMs, toMs) {
  let n = 0;
  for (let t = fromMs + DAY; t <= toMs + DAY - 1; t += DAY) { const dow = new Date(t + 8 * 3_600_000).getUTCDay(); if (dow !== 0 && dow !== 6) n += 1; }
  return n;
}

function positionSentence(d) {
  const t = d.shipping.tracker;
  const last = t?.history?.[0];
  if (!last) return 'Paketnya sudah diserahkan ke kurir dan belum ada pembaruan baru dari kurir.';
  return `Posisi terakhir: ${last.message.replace(/\.$/, '')}${t.last_update_text ? ` (${t.last_update_text})` : ''}.`;
}

function ticketMessage({ category, hasPhoto, d, matched }) {
  const apology = 'Mohon maaf atas ketidaknyamanannya ya kak.';
  const closing = 'Hasilnya kami kabari di chat ini.';
  switch (category) {
    case 'damaged': case 'wrong_item': case 'missing_item': {
      const what = { damaged: 'produk yang rusak', wrong_item: 'produk yang salah kirim', missing_item: 'barang yang kurang' }[category];
      return hasPhoto
        ? `${apology} Keluhan ${what} sudah kami catat, dan foto dari kakak sudah kami terima. Sedang dicek tim kami. ${closing}`
        : `${apology} Keluhan ${what} sudah kami catat. Boleh dikirimkan foto produk dan kemasannya di chat ini, kak, supaya tim kami bisa membantu mengecek?`;
    }
    case 'lost': case 'late':
      return [apology, 'Laporan paket yang belum sampai sudah kami catat.', matched && d ? positionSentence(d) : '', 'Tim kami cek bersama pihak kurir.', closing].filter(Boolean).join(' ');
    case 'refund':
      return 'Permintaan refund kakak sudah kami catat dan kami teruskan ke tim yang menanganinya. Tim kami akan menghubungi kakak di chat ini.';
    case 'side_effect':
      return 'Terima kasih sudah memberi tahu kami kak, keluhan kakak sudah kami catat sebagai prioritas. Untuk sementara mohon hentikan dulu konsumsinya dan konsultasikan ke dokter atau tenaga kesehatan. Tim kami akan menghubungi kakak di chat ini.';
    default:
      return 'Terima kasih kak, pesan kakak sudah kami catat dan kami teruskan ke tim kami agar dibantu langsung. Tim kami akan menghubungi kakak di chat ini.';
  }
}

const nextFor = (category, hasPhoto) => {
  if (NEEDS_PHOTO.has(category)) return hasPhoto ? 'SEND_MESSAGE_ONLY' : 'ASK_CUSTOMER';
  if (category === 'lost' || category === 'late') return 'SEND_MESSAGE_ONLY';
  return 'SEND_MESSAGE_THEN_HANDOVER';
};

// --- the endpoint -------------------------------------------------------------------------------------------------

export async function handleSupportTicket(body, ctx, deps = {}) {
  const now = deps.now?.() ?? Date.now();
  const stop = (guard, answer) => { ctx.note({ guard, result: answer.result }); return answer; };
  const get = (name, max) => pick(body, ALIASES[name], max);

  // T1: the question is understood
  const unknown = strangers(body, ALL_ALIASES);
  if (unknown.length) ctx.note({ ignored_fields: unknown.join(',') });
  const rawDescription = get('description', 2000);
  const description = redact(rawDescription, 1000);
  if (description !== rawDescription.slice(0, 1000)) ctx.note({ redacted: true });
  const category = categoryOf(get('category', 60));
  const orderId = orderKey(get('order_id', 60));
  const name = get('customer_name', 120);
  const date = get('order_date', 20);
  const channel = get('channel', 30);
  const digitsGiven = last4(get('phone_last4', 40));
  ctx.note({ category, ...(orderId ? { order_id: orderId } : {}) });
  if (description.length < 5) return stop('T1', ask('Boleh diceritakan dulu kendalanya dengan lebih jelas, kak? Misalnya apa yang terjadi pada pesanannya.'));
  if (!orderId && !name) return stop('T1', ask('Boleh dikirim nomor pesanannya, kak? Kalau tidak ada, mohon sebutkan nama pemesan, tanggal belanja, dan belanja di mana.'));
  if (digitsGiven === 'short') return stop('T1', ask('Boleh dikirim 4 digit terakhir nomor HP yang dipakai saat memesan, kak?'));

  const contactKey = orderId || `contact:${sha(`${fold(name)}|${date}|${fold(channel)}`)}`;
  if (await takeRate(contactKey, 'support-ticket', now)) {
    return stop('rate', refuse('too_many_requests', 'Keluhan untuk pesanan ini sudah beberapa kali kami terima kak, jadi kami teruskan ke tim kami supaya dibantu langsung ya.', 'SEND_MESSAGE_THEN_HANDOVER'));
  }

  // T2: which order (a complaint is kept even when none is found)
  let order = null;
  let matchNote = 'exact';
  if (orderId) {
    order = await findOrderExact(orderId, deps.orders);
  } else {
    let q;
    try { q = cleanLookup({ name, date, channel, phone: digitsGiven && digitsGiven !== 'short' ? digitsGiven : '' }, { now }); } catch (error) {
      if (error instanceof LookupError) return stop('T2', ask('Boleh dikirim nomor pesanannya, kak? Atau nama lengkap pemesan, tanggal belanja, dan belanja di mana.'));
      throw error;
    }
    const found = await matchByName(q, deps.orders);
    if (found.mode === 'ambiguous' || (found.orders.length > 1 && found.mode !== 'ok')) {
      return stop('T2', ask('Ada beberapa pesanan yang cocok kak. Boleh dikirim nomor pesanannya, atau 4 digit terakhir nomor HP yang dipakai memesan?'));
    }
    if (found.mode !== 'none') {
      if (found.orders.length > 1) return stop('T2', ask('Ada beberapa pesanan yang cocok kak. Boleh dikirim nomor pesanannya?'));
      order = found.orders[0];
      matchNote = found.mode === 'ok' ? 'name' : 'name_low_confidence';
    }
  }
  const matched = Boolean(order);

  // T3: the asker placed it; for a refund this is required
  let verified = false;
  const gatesPeople = category !== 'side_effect'; // a health complaint is never turned away over a number
  if (matched && digitsGiven) {
    if (await isLocked(contactKey, now) && gatesPeople) {
      return stop('T3', refuse('verification_locked', 'Verifikasi untuk pesanan ini sedang kami hentikan sementara kak, jadi kami teruskan ke tim kami supaya dibantu langsung ya.', 'SEND_MESSAGE_THEN_HANDOVER'));
    }
    const theirs = digits(order.buyerPhone);
    if (theirs.length >= 4 && theirs.endsWith(digitsGiven)) verified = true;
    else if (theirs.length >= 4 && gatesPeople) {
      const failure = await noteVerifyFailure(contactKey, now);
      if (failure.justLocked) await tellTeam(`<b>PERCOBAAN VERIFIKASI GAGAL BERULANG</b> · ${escapeHtml(String(order.id))}\n3 kali salah dalam satu jam; verifikasi dikunci 1 jam. ${escapeHtml(ctx.requestId)}`, `verify-lock-${sha(order.id)}-${Math.floor(now / 3_600_000)}`, { notify: deps.notify, now });
      return stop('T3', refuse('verification_failed', 'Nomornya belum cocok kak. Boleh dikirim ulang 4 digit terakhir nomor HP yang dipakai saat memesan?', 'ASK_CUSTOMER'));
    }
  }
  if (category === 'refund') {
    if (!matched) return stop('T3', reply({ result: 'not_found', error_code: 'not_found', customer_message: 'Untuk permintaan refund, kami perlu mencocokkan pesanannya dulu kak. Boleh dikirim nomor pesanannya?', next_step: 'ASK_CUSTOMER' }));
    if (!digitsGiven) return stop('T3', ask('Untuk keamanan, boleh dikirim 4 digit terakhir nomor HP yang dipakai saat memesan, kak?'));
  }

  // T4: what the facts already settle
  let d = null;
  if (matched) {
    d = await describeOrder(order, deps.describeDeps ?? { ...orderDefaults(), now: () => now });
    const stage = d.status.stage;
    const id = d.order_id;
    const closed = ['cancelled', 'returned', 'refunded'].includes(stage);
    if ((NEEDS_PHOTO.has(category) || category === 'late' || category === 'lost') && closed) {
      return stop('T4', refuse('order_closed', `Pesanan ${id} sudah ${d.status.text.toLowerCase()} kak, jadi belum ada paket yang diterima.`));
    }
    if ((NEEDS_PHOTO.has(category) || category === 'late' || category === 'lost') && (stage === 'to_ship' || stage === 'unpaid')) {
      return stop('T4', refuse('not_delivered_yet', stage === 'unpaid'
        ? `Pesanan ${id} masih menunggu pembayaran kak, jadi belum ada paket yang dikirim.`
        : `Pesanan ${id} masih kami siapkan kak dan belum diserahkan ke kurir, jadi belum ada paket yang diterima.`));
    }
    if ((category === 'late' || category === 'lost') && stage === 'shipping') {
      const sentAt = Date.parse(d.shipping.tracker?.history?.at(-1)?.at ?? '') || (Number(order.shippedAt) > 0 ? Number(order.shippedAt) * 1000 : (Number(order.createdAt) || 0) * 1000);
      const days = workingDays(sentAt, now);
      if (days < LATE_AFTER_WORKING_DAYS()) {
        const courier = d.shipping.courier ? ` dengan ${d.shipping.courier}${d.shipping.tracking_number ? `, resi ${d.shipping.tracking_number}` : ''}` : '';
        return stop('T4', refuse('still_in_transit', `Pesanan ${id} masih dalam perjalanan${courier} kak. ${positionSentence(d)} Biasanya paket tiba dalam beberapa hari kerja, jadi kami pantau dulu ya. Kalau sudah lebih dari ${LATE_AFTER_WORKING_DAYS()} hari kerja paketnya belum sampai, kabari kami lagi.`));
      }
    }
  }

  const hasPhoto = flag(get('has_photo', 10));
  const priority = category === 'side_effect' ? 'high' : 'normal';
  const snapshot = d ? { stage: d.status.stage, items: d.items.map((i) => ({ name: i.name, quantity: i.quantity })), courier: d.shipping.courier, tracking: d.shipping.tracking_number, purchased_at: d.ordered_at } : null;
  const guarantee = category === 'refund' && order ? { usage_days: get('usage_days', 6), daily_dose: get('daily_dose', 30), within_guarantee: (now - (Number(order.createdAt) || 0) * 1000) / DAY <= GUARANTEE_DAYS } : {};

  // T5 / T6: one active ticket per order and category; the next call adds to it
  const descHash = sha(fold(description));
  const openDoc = `support-tickets-open/${sha(`${String(contactKey).toLowerCase()}|${category}`)}`;
  const proposed = newId('TKT', now);
  let id = proposed;
  let existing = false;
  try {
    await updateDoc(openDoc, (cur) => {
      if (cur?.id && cur.open !== false) { id = cur.id; existing = true; return cur; }
      id = proposed; existing = false;
      return { id, open: true };
    }, null);

    let outcome = 'created';
    let record = null;
    const iso = new Date(now).toISOString();
    await updateDoc(`support-tickets/${id}`, (t) => {
      outcome = 'created';
      if (existing && t && ACTIVE.has(t.status) && now - Date.parse(t.updated_at) <= STALE_AFTER_MS) {
        const photoNow = hasPhoto && !t.has_photo;
        const keyHit = get('idempotency_key', 128) && t.idempotency_keys?.includes(get('idempotency_key', 128));
        if ((t.desc_hashes?.includes(descHash) && !photoNow) || keyHit) { outcome = 'duplicate'; record = t; return t; }
        outcome = photoNow ? 'photo' : 'updated';
        record = {
          ...t, updated_at: iso, has_photo: t.has_photo || hasPhoto, verified: t.verified || verified,
          status: t.status === 'waiting_photo' && (t.has_photo || hasPhoto) ? 'open' : t.status,
          descriptions: t.desc_hashes?.includes(descHash) ? t.descriptions : [...(t.descriptions ?? []), description].slice(-6),
          desc_hashes: [...new Set([...(t.desc_hashes ?? []), descHash])].slice(-6),
          product: get('product', 80) || t.product,
          idempotency_keys: [...new Set([...(t.idempotency_keys ?? []), ...(get('idempotency_key', 128) ? [get('idempotency_key', 128)] : [])])],
          history: [...(t.history ?? []), { at: iso, by: 'bot', change: photoNow ? 'photo arrived' : 'updated' }],
        };
        return record;
      }
      record = {
        id, request_id: ctx.requestId, created_at: iso, updated_at: iso, category, priority,
        status: NEEDS_PHOTO.has(category) && !hasPhoto ? 'waiting_photo' : 'open',
        order_id: order ? String(order.id) : orderId, channel: order?.channel ?? (channel ? fold(channel) : ''), order_matched: matched, match: matched ? matchNote : 'none', verified,
        order_snapshot: snapshot,
        contact: matched ? null : { name, order_date: date, channel, phone_last4: digitsGiven === 'short' ? '' : digitsGiven },
        descriptions: [description], desc_hashes: [descHash], product: get('product', 80), has_photo: hasPhoto, ...guarantee,
        idempotency_keys: get('idempotency_key', 128) ? [get('idempotency_key', 128)] : [],
        history: [{ at: iso, by: 'bot', change: 'created' }],
      };
      return record;
    }, null);

    const photoNow = outcome === 'photo' || (outcome === 'created' && hasPhoto);
    const data = { ticket_id: id, status: record.status, priority: record.priority, order_matched: record.order_matched, verified: record.verified, updated_existing: outcome === 'updated' || outcome === 'photo' };
    const message = ticketMessage({ category, hasPhoto: record.has_photo, d, matched });
    const next = nextFor(category, record.has_photo);
    if (outcome === 'duplicate') return stop('T6', reply({ result: 'duplicate', customer_message: message, next_step: next, data: { ...data, updated_existing: false } }));

    // T7: written; now the team hears
    const lines = [
      `${bold(`${outcome === 'created' ? '' : 'DIPERBARUI · '}[${LABEL[category]}]`)}${priority === 'high' ? ' <b>PRIORITAS</b>' : ''} ${escapeHtml(record.order_id || '(tanpa nomor pesanan)')}${record.channel ? ` · ${escapeHtml(CHANNEL_LABEL[record.channel] ?? record.channel)}` : ''}${snapshot ? ` · ${snapshot.stage}` : ''}`,
      matched ? `Verifikasi: ${verified ? 'OK (4 digit cocok)' : 'BELUM diverifikasi'}${matchNote === 'name_low_confidence' ? ' · pesanan dicocokkan dari nama, keyakinan rendah' : ''}` : `PESANAN TIDAK DITEMUKAN: ${escapeHtml([name, date, channel].filter(Boolean).join(' · ') || orderId)}`,
      `Keluhan: ${escapeHtml(description)}`,
      record.product ? `Produk: ${escapeHtml(record.product)}` : '',
      category === 'refund' ? `Refund: ${record.within_guarantee ? 'dalam' : 'LUAR'} garansi 60 hari${record.usage_days ? ` · pakai ${escapeHtml(record.usage_days)} hari` : ''}${record.daily_dose ? ` · dosis ${escapeHtml(record.daily_dose)}` : ''}` : '',
      NEEDS_PHOTO.has(category) ? (record.has_photo ? 'Foto: sudah dikirim pelanggan di chat Qontak.' : 'Foto: BELUM ada, bot sudah memintanya.') : '',
      `${escapeHtml(id)} · ${escapeHtml(ctx.requestId)}`,
      'Buka chat pelanggan di Qontak untuk menindaklanjuti. Ditutup otomatis setelah 14 hari tanpa aktivitas.',
    ].filter(Boolean);
    await tellTeam(lines.join('\n'), `ticket-${id}-${outcome}-${descHash.slice(0, 6)}`, { notify: deps.notify, now });
    return stop('T7', reply({ result: 'accepted', customer_message: message, next_step: next, data }));
  } catch (error) {
    console.error(`support-ticket: ${ctx.requestId} gagal menyimpan - ${error.message}`);
    return stop('T7', reply({ result: 'failed', error_code: 'save_failed', retryable: true, customer_message: 'Keluhan kakak belum berhasil kami catat. Kami teruskan ke tim kami supaya dibantu langsung ya.', next_step: 'SEND_MESSAGE_THEN_HANDOVER' }));
  }
}

