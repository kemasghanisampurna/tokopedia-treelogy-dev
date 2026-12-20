import { fold, phoneDigits, searchOrders } from './fuzzy.js';
import { maskName } from './mcp/format.js';
import { courierFor } from './shipments/couriers.js';
import { displayName, tidyText } from './agent/product-names.js';
import { AGENT_ZONE } from './agent/catalog.js';
import { trackWaybill, isKlikResiConfigured, KlikResiError } from './shipments/klikresi.js';

/**
 * "Where is my order?" - for the WhatsApp bot.
 *
 * The orders are ours (the omnichannel database: Shopify, Shopee, Tokopedia, TikTok Shop and
 * typed-in WhatsApp sales), which replaces the Jubelio lookup the old no-invoice-qontak
 * service did. Where a parcel is comes from Klik Resi, the same account the daily shipment
 * sync uses (KLIK_RESI_API / KLIKRESI_API_KEY), and it is a paid question (Rp15 a success),
 * so it is asked only when the answer is not already known:
 *
 *   - only for an order that is on its way (stage shipping) and has a waybill whose courier
 *     we can place; every other stage already says all there is to say;
 *   - a journey the daily sync stored in the last six hours is used as it is;
 *   - what was asked in the last half hour is remembered, so a buyer who asks three times in
 *     a row costs one question;
 *   - a daily ceiling per process, so a loop somewhere cannot spend the balance.
 *
 * Privacy: a buyer is a first name and an initial. Phone, email and address never leave,
 * for anybody. A name is only a way to find orders, so it opens one buyer's orders only when
 * it fits exactly one buyer; two buyers, or a spelling that merely sounds right, get a short
 * list of candidates and no detail until the person confirms with something only they know
 * (the order number, or the last digits of the phone).
 */

export class LookupError extends Error {
  constructor(message) { super(message); this.name = 'LookupError'; }
}

/** Every time the buyer reads is written in WITA, the shop's and the bot's own clock, and says so. */
const ZONE = AGENT_ZONE;
const ZONE_LABEL = 'WITA';
const ZONE_HOURS = 8;
const DAY_MS = 86_400_000;
const TRACKER_CACHE_MS = 30 * 60_000;
const STORED_FRESH_MS = 6 * 3_600_000;
export const DAILY_TRACK_LIMIT = 300;
const NAME_WINDOW_DAYS = 90;
const MAX_DETAILED = 5;

export const CHANNEL_LABEL = { shopify: 'Shopify', shopee: 'Shopee', tokopedia: 'Tokopedia', tiktok_shop: 'TikTok Shop', manual: 'WhatsApp' };

/** What each stage means to the person who bought. */
const STAGE_TEXT = {
  unpaid: 'Menunggu pembayaran',
  to_ship: 'Sudah dibayar, pesanan sedang disiapkan dan belum diserahkan ke kurir',
  shipping: 'Dalam pengiriman',
  delivered: 'Sudah sampai di tujuan',
  completed: 'Selesai',
  cancelled: 'Dibatalkan',
  returned: 'Dikembalikan (retur)',
  refunded: 'Dana sudah dikembalikan',
};
/** Whether an order may still be changed: paid and not yet with a courier. The one definition, shared with the change-request endpoint. */
export const isChangeable = (stage) => stage === 'to_ship';

export const statusText = (stage) => STAGE_TEXT[stage] ?? 'Status belum diketahui';

/** Klik Resi's normalised statuses, in the buyer's words. */
const TRACKER_TEXT = {
  InfoReceived: 'Data pengiriman sudah diterima kurir',
  InTransit: 'Paket dalam perjalanan',
  OutForDelivery: 'Paket sedang diantar kurir ke alamat tujuan',
  FailedAttempt: 'Pengantaran belum berhasil, kurir akan mencoba lagi',
  Delivered: 'Paket sudah diterima',
  ReturnToSender: 'Paket dikembalikan ke pengirim',
  Exception: 'Ada kendala pada pengiriman paket',
  Expired: 'Data pelacakan sudah kedaluwarsa',
  Pending: 'Menunggu update dari kurir',
  NotFound: 'Belum ada update dari kurir. Resi biasanya baru terbaca beberapa jam setelah paket diserahkan ke kurir.',
  Unavailable: 'Info pelacakan terbaru belum bisa diambil, coba lagi nanti.',
};
export const trackerText = (status) => TRACKER_TEXT[status] ?? 'Status pelacakan belum diketahui';

// --- the question -------------------------------------------------------------------------

const pick = (body, keys) => {
  for (const key of keys) {
    const value = body?.[key];
    if (value !== undefined && value !== null && String(value).trim() !== '') return String(value).trim();
  }
  return '';
};

const CHANNELS = [
  [/^(shopify|web|website|web resmi|treelogy\.?com)$/, 'shopify'],
  [/^(shopee|shope|shoppe)$/, 'shopee'],
  [/^(tokopedia|tokped|toped|tokpedia)$/, 'tokopedia'],
  [/^(tiktok|tik tok|tiktok shop|tt)$/, 'tiktok_shop'],
  [/^(manual|wa|whatsapp|chat|wholesale|grosir|dp|telepon)$/, 'manual'],
];

function cleanChannel(value) {
  const text = fold(value);
  if (!text) return '';
  for (const [pattern, id] of CHANNELS) if (pattern.test(text)) return id;
  throw new LookupError(`channel "${value}" tidak dikenal; pakai shopify, shopee, tokopedia, tiktok, atau whatsapp (atau kosongkan)`);
}

const localDate = (ms) => new Date(ms + ZONE_HOURS * 3_600_000).toISOString().slice(0, 10);

function cleanDate(value, now) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return '';
  if (text === 'hari ini') return localDate(now);
  if (text === 'kemarin') return localDate(now - DAY_MS);
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  let y; let mo; let d;
  if (m) [, y, mo, d] = m;
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(text))) { [, d, mo, y] = m; if (y.length === 2) y = `20${y}`; }
  else throw new LookupError('tanggal tidak terbaca; pakai format 18/12/2026 atau 2026-12-18');
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) || localDate(Date.parse(`${iso}T00:00:00Z`)) !== iso) throw new LookupError('tanggal tidak terbaca; pakai format 18/12/2026 atau 2026-12-18');
  return iso;
}

/** @returns {{orderId: string, resi: string, name: string, phone: string, channel: string, date: string}} */
export function cleanLookup(body, { now = Date.now() } = {}) {
  const orderId = pick(body, ['order_id', 'order_no', 'no_pesanan', 'kode_pesanan', 'salesorder_no']);
  const resi = pick(body, ['resi', 'no_resi', 'awb', 'tracking_number']).replace(/\s+/g, '');
  const name = pick(body, ['name', 'nama', 'customer_name', 'shipping_name']);
  if (!orderId && !resi && !name) throw new LookupError('kirim order_id (nomor pesanan), resi (nomor resi), atau name (nama pemesan)');
  if (!orderId && resi && resi.replace(/[^A-Za-z0-9]/g, '').length < 6) throw new LookupError('resi minimal 6 karakter');
  if (orderId && orderId.replace(/[^A-Za-z0-9]/g, '').length < 4) throw new LookupError('order_id minimal 4 karakter');
  if (!orderId && !resi && fold(name).replace(/ /g, '').length < 3) throw new LookupError('name minimal 3 huruf');
  const phoneRaw = pick(body, ['phone', 'no_hp', 'telepon']);
  const phone = phoneRaw ? phoneDigits(phoneRaw) : '';
  if (phoneRaw && phone.length < 4) throw new LookupError('phone minimal 4 digit terakhir');
  return {
    orderId, resi, name, phone,
    channel: cleanChannel(pick(body, ['channel', 'kanal', 'marketplace'])),
    date: cleanDate(pick(body, ['date', 'tanggal', 'payment_date']), now),
  };
}

// --- the parcel -----------------------------------------------------------------------------

const track = { cache: new Map(), spent: 0, day: '' };

/** For tests: forget what was asked; `keepBudget` leaves today's spending in place. */
export function resetTrackerState({ keepBudget = false } = {}) {
  track.cache.clear();
  if (!keepBudget) { track.spent = 0; track.day = ''; }
}

const HUBS = {
  JKT: 'Jakarta', CGK: 'Jakarta', BKS: 'Bekasi', TNG: 'Tangerang', DPK: 'Depok', BDO: 'Bandung', SRG: 'Semarang', SUB: 'Surabaya',
  JOG: 'Yogyakarta', SOC: 'Solo', MLG: 'Malang', DPS: 'Denpasar', LOP: 'Lombok', UPG: 'Makassar', BPN: 'Balikpapan',
  MES: 'Medan', PLM: 'Palembang', PDG: 'Padang', PNK: 'Pontianak', BTJ: 'Banda Aceh', MDC: 'Manado', BJM: 'Banjarmasin',
};

/**
 * The courier's own prose, made fit for a buyer: its internal hub codes ("JKT_GATEWAY") become
 * "hub Jakarta" and a closing word for the vehicle ("Mobil.") is dropped.
 */
export function cleanTrackerMessage(text) {
  return tidyText(text)
    // "Paketmu telah diterima Kranjang (LAN)": the courier's own voice and a code the buyer never saw.
    .replace(/\bPaketmu(?= telah diterima)/g, 'Paket')
    .replace(/\b(diterima)(?:\s+oleh)?\s+([^.()]+?)\s*\([A-Za-z]{2,10}\)/i, '$1 oleh $2')
    .replace(/\b(telah diterima)\s+(?!oleh\b|di\b|pada\b|dengan\b|dalam\b)([A-Z][^.()]*)/, '$1 oleh $2')
    .replace(/\b([A-Z]{3})_(?:GATEWAY|HUB|DC|TRANSIT|WH)\b/g, (_, code) => `hub ${HUBS[code] ?? code}`)
    .replace(/\.\s*(?:Mobil|Motor|Pesawat|Kereta|Kapal|Truk|Darat|Udara|Laut)\.?\s*$/i, '.');
}

const shapeJourney = (status, histories, deliveredAt) => ({
  source: 'klikresi',
  status,
  status_text: trackerText(status),
  last_update: histories[0]?.date ?? null,
  delivered_at: deliveredAt ?? null,
  history: histories.slice(0, 5).map((h) => ({ at: h.date ?? null, status: h.status, message: cleanTrackerMessage(h.message) })),
});
const withoutJourney = (status) => ({ source: 'klikresi', status, status_text: trackerText(status), last_update: null, delivered_at: null, history: [] });

async function trackerFor(order, deps) {
  if (order.stage !== 'shipping' || !order.tracking) return null;
  const courier = courierFor(order.carrier, order.tracking);
  if (!courier) return null;
  const awb = String(order.tracking).trim();
  const now = deps.now();

  const row = await deps.stored(order.channel, order.id, awb).catch(() => null);
  if (row?.status && row.checked_at && now - Date.parse(row.checked_at) <= STORED_FRESH_MS) {
    const histories = (Array.isArray(row.histories) ? row.histories : []).map((h) => ({ status: h.status ?? '', message: h.message ?? '', date: h.date ?? null }));
    return shapeJourney(row.status, histories, row.delivered_at);
  }

  const key = `${courier}:${awb}`;
  const hit = track.cache.get(key);
  if (hit && now - hit.at <= TRACKER_CACHE_MS) return hit.value;

  if (!deps.configured()) return withoutJourney('Unavailable');
  const today = localDate(now);
  if (track.day !== today) { track.day = today; track.spent = 0; }
  if (track.spent >= (deps.dailyLimit ?? DAILY_TRACK_LIMIT)) return withoutJourney('Unavailable');

  let value;
  try {
    track.spent += 1;
    const journey = await deps.track(awb, courier);
    value = shapeJourney(journey.status || 'Pending', journey.histories ?? [], journey.deliveredAt);
  } catch (error) {
    if (error instanceof KlikResiError && error.notFound) value = withoutJourney('NotFound');
    else {
      // The vendor's message (a balance, an HTTP code) is nothing a buyer should read.
      console.warn(`order-status: klik resi ${courier} gagal - ${error.message}`);
      return withoutJourney('Unavailable');
    }
  }
  track.cache.set(key, { at: now, value });
  return value;
}

// --- time, the way a person says it ------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** "hari ini, 10:00 WITA" / "kemarin, 16:00 WIB" / "18 Des, 16:00 WIB" */
export function humanWhen(ms, now) {
  if (!Number.isFinite(ms) || ms <= 0) return '';
  const hm = new Date(ms + ZONE_HOURS * 3_600_000).toISOString().slice(11, 16);
  const day = localDate(ms);
  if (day === localDate(now)) return `hari ini, ${hm} ${ZONE_LABEL}`;
  if (day === localDate(now - DAY_MS)) return `kemarin, ${hm} ${ZONE_LABEL}`;
  const [, m, d] = day.split('-');
  return `${Number(d)} ${MONTHS[Number(m) - 1]}, ${hm} ${ZONE_LABEL}`;
}

/** "10 menit lalu" / "5 jam lalu" / "2 hari lalu" */
export function ago(ms, now) {
  const mins = Math.max(0, Math.round((now - ms) / 60_000));
  if (mins < 60) return `${Math.max(1, mins)} menit lalu`;
  if (mins < 1440) return `${Math.floor(mins / 60)} jam lalu`;
  return `${Math.floor(mins / 1440)} hari lalu`;
}

/** The journey with its times written out; done at the moment of answering so "today" is today. */
function decorate(tracker, now) {
  if (!tracker) return tracker;
  const text = (iso) => (iso ? humanWhen(Date.parse(iso), now) : '');
  return {
    ...tracker,
    last_update_text: text(tracker.last_update),
    delivered_at_text: text(tracker.delivered_at),
    history: tracker.history.map((h) => ({ ...h, at_text: text(h.at) })),
  };
}

// --- what the bot should do next -------------------------------------------------------------------

const HANDOFF = new Set(['FailedAttempt', 'Exception', 'ReturnToSender', 'Expired']);

/**
 * The tool's last word to the model: what to say, what not to, and when a person should step in.
 * A model given data alone improvises the rest; given this it does the sensible thing every time.
 */
export function nextStepFor(o) {
  const t = o.shipping?.tracker;
  switch (o.status.stage) {
    case 'unpaid': return 'Sampaikan bahwa pesanan masih menunggu pembayaran, dan tawarkan bantuan kalau pelanggan butuh link pembayaran.';
    case 'to_ship': return 'Sampaikan bahwa pembayaran sudah diterima dan pesanan sedang disiapkan, belum diserahkan ke kurir. Nomor resi baru ada setelah paket dikirim; jangan menjanjikan jam atau tanggal.';
    case 'delivered': return 'Sampaikan bahwa pesanan tercatat sudah diterima. Tanyakan apakah paketnya sudah sampai dengan baik; kalau pelanggan merasa belum menerima, hubungkan ke tim CS.';
    case 'completed': return 'Sampaikan bahwa pesanan sudah selesai, lalu tanyakan apakah ada yang bisa dibantu lagi.';
    case 'cancelled': case 'returned': case 'refunded':
      return 'Sampaikan statusnya apa adanya. Untuk pertanyaan soal dana atau alasan pembatalan/retur, hubungkan ke tim CS.';
    case 'shipping':
      if (!t) return `Sampaikan bahwa pesanan sudah dikirim${o.shipping.courier ? ` dengan ${o.shipping.courier}` : ''}${o.shipping.tracking_number ? ` (resi ${o.shipping.tracking_number})` : ''}, dan sarankan melacak lewat aplikasi atau situs kurirnya. Jangan menjanjikan tanggal tiba.`;
      if (t.status === 'Delivered') return 'Sampaikan bahwa paket tercatat sudah diterima. Tanyakan apakah sudah sampai dengan baik; kalau pelanggan merasa belum menerima, hubungkan ke tim CS.';
      if (HANDOFF.has(t.status)) return 'Sampaikan kendala pengirimannya dengan empati, lalu hubungkan ke tim CS agar ditindaklanjuti.';
      if (t.status === 'NotFound') return 'Sampaikan bahwa update dari kurir belum muncul; biasanya resi baru terbaca beberapa jam setelah paket diserahkan ke kurir. Minta pelanggan menunggu dan menanyakan lagi nanti.';
      if (t.status === 'Unavailable') return 'Sampaikan bahwa info terbaru dari kurir belum bisa dilihat sekarang dan minta pelanggan coba lagi sebentar lagi. Jangan menyebut kendala teknis.';
      return 'Sampaikan posisi terakhir paket apa adanya, dengan waktunya. Jangan menjanjikan tanggal tiba, karena perkiraan dari kurir tidak ada di data.';
    default: return 'Sampaikan statusnya apa adanya.';
  }
}

/** The sentence for one order, ready to send. */
export function messageFor(d) {
  const t = d.shipping.tracker;
  const last = t?.history?.[0];
  const id = d.order_id;
  switch (d.status.stage) {
    case 'unpaid': return `Pesanan ${id} masih menunggu pembayaran, Kak.`;
    case 'to_ship': return `Pembayaran pesanan ${id} sudah kami terima, Kak, dan pesanannya sedang kami siapkan. Nomor resi tersedia setelah paket diserahkan ke kurir.`;
    case 'shipping': {
      const head = `Pesanan ${id} sedang dalam pengiriman${d.shipping.courier ? ` dengan ${d.shipping.courier}` : ''}${d.shipping.tracking_number ? `, resi ${d.shipping.tracking_number}` : ''}.`;
      if (!t) return `${head} Kakak bisa melacaknya lewat situs atau aplikasi ${d.shipping.courier || 'kurirnya'}.`;
      if (HANDOFF.has(t.status)) return `Mohon maaf, Kak, ada hambatan pada pengiriman pesanan ${id}. ${t.status_text}. Kami teruskan ke tim agar segera ditindaklanjuti.`;
      if (t.status === 'NotFound') return `${head} Update dari kurir belum muncul; biasanya resi baru terbaca beberapa jam setelah paket diserahkan ke kurir. Boleh dicek lagi nanti ya, Kak.`;
      if (t.status === 'Unavailable') return `${head} Info terbaru dari kurir belum bisa kami lihat sekarang; boleh dicek lagi sebentar lagi ya, Kak.`;
      return `${head} Posisi terakhir: ${last ? last.message.replace(/\.$/, '') : t.status_text}${t.last_update_text ? ` (${t.last_update_text})` : ''}.`;
    }
    case 'delivered': return `Pesanan ${id} tercatat sudah sampai${d.delivered_at_text ? ` ${d.delivered_at_text}` : ''}${d.received_by_text ? ` (${d.received_by_text})` : ''}. Apakah paketnya sudah diterima dengan baik, Kak?`;
    case 'completed': return `Pesanan ${id} sudah selesai, Kak. Ada yang bisa kami bantu lagi?`;
    case 'cancelled': return `Pesanan ${id} tercatat dibatalkan, Kak.`;
    case 'returned': return `Pesanan ${id} tercatat dikembalikan (retur), Kak.`;
    case 'refunded': return `Dana pesanan ${id} sudah dikembalikan, Kak.`;
    default: return `Pesanan ${id}: ${d.status.text}.`;
  }
}

const NOT_FOUND_MESSAGE = 'Mohon maaf, Kak, pesanannya belum kami temukan. Boleh dikirim nomor pesanannya (ada di pesan atau email konfirmasi)?';
const CONFIRM_MESSAGE = 'Supaya aman, boleh dikirim nomor pesanannya, atau 4 digit terakhir nomor HP yang dipakai memesan, Kak?';

const NOT_FOUND_STEP = 'Minta pelanggan memastikan nomor pesanannya (ada di pesan atau email konfirmasi). Kalau belum punya, tanyakan nama pemesan dan tanggal belanja lalu cari lagi. Kalau tetap tidak ketemu, hubungkan ke tim CS.';
const CONFIRM_STEP = 'Jangan menyebut detail pesanan apa pun dulu. Minta nomor pesanan, atau 4 digit terakhir nomor HP yang dipakai memesan, lalu cari lagi.';

// --- one order, as the buyer may see it -----------------------------------------------------

const when = (epochSeconds) => (Number(epochSeconds) > 0
  ? `${new Intl.DateTimeFormat('id-ID', { timeZone: ZONE, day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(epochSeconds * 1000)).replace(/\./g, ':').replace(' pukul ', ', ')} ${ZONE_LABEL}`
  : '');
const whenIso = (epochSeconds) => (Number(epochSeconds) > 0 ? new Date(epochSeconds * 1000).toISOString() : null);

/** Who and when only - enough to tell candidates apart, nothing that opens the order. */
const candidate = (o) => ({
  channel: o.channel, channel_label: CHANNEL_LABEL[o.channel] ?? o.channel, buyer: maskName(o.buyer),
  ordered_at_text: when(o.createdAt).replace(/, \d{2}:\d{2} WITA$/, ''), items_count: (o.lines ?? []).reduce((n, l) => n + (Number(l?.qty) || 0), 0),
});

/** Who took the parcel, from the courier's own delivery note ("Paket telah diterima oleh Kranjang."). */
export function receivedByText(tracker) {
  for (const h of tracker?.history ?? []) {
    const m = /\bditerima oleh\s+(.+?)\.?\s*$/i.exec(h.message ?? '');
    if (m) return `diterima oleh ${m[1].trim()}`;
  }
  return '';
}

async function detail(o, deps) {
  const now = deps.now();
  const tracker = decorate(await trackerFor(o, deps), now);
  // The courier is the better witness: Shopify can read "Tracking added" for days after the
  // parcel was handed over (#17104), and one answer must not say both "in transit" and "received".
  const stage = o.stage === 'shipping' && tracker?.status === 'Delivered' ? 'delivered' : o.stage;
  return {
    order_id: String(o.id),
    channel: o.channel,
    channel_label: CHANNEL_LABEL[o.channel] ?? o.channel,
    ordered_at: whenIso(o.createdAt),
    ordered_at_text: when(o.createdAt),
    ordered_ago: ago(Number(o.createdAt) * 1000, now),
    buyer: maskName(o.buyer),
    status: { stage, text: statusText(stage) },
    // Whether the buyer may still ask for a change: only while the parcel is paid for and not yet with a courier.
    changeable: isChangeable(stage),
    ...(stage === 'delivered' ? {
      delivered_at_text: tracker?.delivered_at_text || (Number(o.deliveredAt) > 0 ? humanWhen(Number(o.deliveredAt) * 1000, now) : ''),
      received_by_text: receivedByText(tracker),
    } : {}),
    total: Math.round(Number(o.total) || 0),
    // The catalog's name, variant included (src/agent/product-names.js); `key` when the SKU is one of ours.
    items: (o.lines ?? []).map((l) => {
      const { key, name } = displayName({ sku: l?.sku, name: l?.name || l?.sku, variant: l?.variant });
      return { ...(key ? { key } : {}), name, quantity: Number(l?.qty) || 0 };
    }),
    shipping: { courier: o.carrier || '', tracking_number: o.tracking || '', tracker },
  };
}

const rp = (n) => `Rp ${Math.round(n).toLocaleString('id-ID')}`;

function describe(d) {
  const parts = [`Pesanan ${d.order_id} (${d.channel_label}, ${d.ordered_at_text}): ${d.status.text}.`, `Total ${rp(d.total)}.`];
  if (d.items.length) parts.push(`Barang: ${d.items.map((i) => `${i.quantity}x ${i.name}`).join(', ')}.`);
  if (d.shipping.tracking_number) parts.push(`Kurir ${d.shipping.courier || '-'}, resi ${d.shipping.tracking_number}.`);
  const t = d.shipping.tracker;
  if (t) {
    const last = t.history[0];
    parts.push(`Status kurir: ${t.status_text}${last ? ` (update terakhir ${t.last_update_text || 'belum tercatat'}: ${last.message})` : ''}.`);
  }
  return parts.join(' ');
}

// --- the lookup ------------------------------------------------------------------------------

export const defaults = () => ({
  now: () => Date.now(),
  byTracking: async (awb) => (await import('./db/orders.js')).ordersByTracking(awb),
  byId: async (fragment) => (await import('./db/orders.js')).ordersMatchingId(fragment, { limit: 50 }),
  recent: async () => {
    const { loadOrders } = await import('./orders-source.js');
    const { resolveRange } = await import('./range.js');
    const now = Date.now();
    const { orders } = await loadOrders({ range: resolveRange({ from: localDate(now - (NAME_WINDOW_DAYS - 1) * DAY_MS), to: localDate(now), now }) });
    return orders ?? [];
  },
  stored: async (channel, id, awb) => (await import('./shipments/store.js')).readTrackingFor(channel, id, awb),
  configured: isKlikResiConfigured,
  track: trackWaybill,
});

const newestFirst = (a, b) => (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
const idKey = (id) => String(id ?? '').replace(/^#/, '').toLowerCase();

/** The answer, with what to say and do first: a model reads from the top. */
function answer({ summary = '', next_step = '', customer_message = '', ...extra }, orders, message = '') {
  return { ok: true, summary, next_step, customer_message, found: orders.length > 0, count: orders.length, is_ambiguous: false, needs_confirmation: false, confidence: 'exact', orders, message, ...extra };
}

async function confirmed(list, deps, extra = {}) {
  const shown = list.sort(newestFirst).slice(0, MAX_DETAILED);
  const orders = [];
  for (const o of shown) orders.push(await detail(o, deps));
  const summary = orders.map(describe).join('\n');
  const lead = orders.length > 1 ? `Ada ${orders.length} pesanan atas nama ini. Mulai dari yang terbaru dan tanyakan apakah itu yang dimaksud. ` : '';
  const first = messageFor(orders[0]);
  const customer_message = orders.length > 1 ? `Ada ${orders.length} pesanan atas nama ini. Yang terbaru:\n${first}\n\nApakah itu yang Kakak maksud?` : first;
  return answer({ summary, next_step: `${lead}${nextStepFor(orders[0])} Kirim customer_message apa adanya; jangan menambah arahan lain seperti memantau di aplikasi marketplace.`, customer_message, ...extra }, orders);
}

function needMore(list, { fuzzy, partial = false }) {
  const shown = list.sort(newestFirst).slice(0, MAX_DETAILED).map(candidate);
  const message = partial
    ? 'Nama itu saja belum cukup untuk memastikan pesanan siapa. Minta nomor pesanan, atau 4 digit terakhir nomor HP yang dipakai memesan, sebelum menyebut detail pesanan.'
    : fuzzy
    ? 'Ada nama yang mirip tapi belum pasti. Konfirmasi dulu ke pelanggan (nomor pesanan, atau 4 digit terakhir nomor HP) sebelum menyebut detail pesanan.'
    : 'Ada lebih dari satu pesanan yang cocok. Minta nomor pesanan, atau 4 digit terakhir nomor HP pelanggan, untuk memastikan yang mana.';
  return answer({ is_ambiguous: !fuzzy && !partial, needs_confirmation: true, confidence: partial ? 'partial' : fuzzy ? 'probable' : 'exact', summary: message, next_step: CONFIRM_STEP, customer_message: CONFIRM_MESSAGE }, shown, message);
}

/**
 * @param {ReturnType<typeof cleanLookup>} q
 */
export async function lookupOrders(q, injected = {}) {
  const deps = { ...defaults(), ...injected };

  if (!q.orderId && q.resi) {
    const hits = await deps.byTracking(q.resi);
    if (!hits.length) return answer({ summary: 'Nomor resi itu tidak ditemukan di pesanan kami.', next_step: NOT_FOUND_STEP, customer_message: 'Nomor resi itu belum kami temukan, Kak. Boleh dicek lagi, atau kirim nomor pesanannya?' }, [], 'Tidak ada pesanan dengan resi itu.');
    return confirmed(hits, deps);
  }

  if (q.orderId) {
    const needle = q.orderId.replace(/[^A-Za-z0-9-]/g, '');
    const hits = await deps.byId(needle);
    const exact = hits.filter((o) => idKey(o.id) === idKey(q.orderId.replace(/^#/, '')));
    const chosen = exact.length ? exact : hits;
    if (!chosen.length) {
      return answer({ summary: 'Pesanan tidak ditemukan.', next_step: NOT_FOUND_STEP, customer_message: NOT_FOUND_MESSAGE }, [], 'Pesanan dengan nomor itu tidak ditemukan.');
    }
    // A fragment that fits several orders is not an identity.
    if (!exact.length && chosen.length > 1) return needMore(chosen, { fuzzy: false });
    return confirmed(chosen, deps);
  }

  const found = await matchByName(q, deps);
  if (found.mode === 'none') {
    return answer({ summary: 'Pesanan atas nama itu tidak ditemukan.', next_step: NOT_FOUND_STEP, customer_message: NOT_FOUND_MESSAGE }, [], 'Tidak ada pesanan yang cocok dengan nama itu.');
  }
  if (found.mode === 'fuzzy') return needMore(found.orders, { fuzzy: true });
  if (found.mode === 'partial') return needMore(found.orders, { fuzzy: false, partial: true });
  if (found.mode === 'ambiguous') return needMore(found.orders, { fuzzy: false });
  return confirmed(found.orders, deps);
}

/**
 * Orders by the buyer's name (plus a date, a channel, the phone's last digits), as one of:
 * none, fuzzy (a spelling that merely sounds right), partial (a first name alone), ambiguous
 * (two buyers), or ok (exactly one buyer, believed). Shared by the status lookup and the ticket endpoint.
 */
export async function matchByName(q, injected = {}) {
  const deps = { ...defaults(), ...injected };
  let orders = await deps.recent();
  if (q.channel) orders = orders.filter((o) => o.channel === q.channel);
  if (q.date) {
    const lo = Date.parse(`${q.date}T00:00:00Z`) - DAY_MS;
    const hi = Date.parse(`${q.date}T00:00:00Z`) + DAY_MS;
    orders = orders.filter((o) => { const day = Date.parse(`${localDate((Number(o.createdAt) || 0) * 1000)}T00:00:00Z`); return day >= lo && day <= hi; });
  }
  const { orders: hits, fuzzy } = searchOrders(orders, q.name);
  let matched = hits;
  if (q.phone) matched = matched.filter((o) => phoneDigits(o.buyerPhone).endsWith(q.phone) || (q.phone.length >= 9 && phoneDigits(o.buyerPhone) === q.phone));
  if (!matched.length) return { mode: 'none', orders: [] };
  if (fuzzy) return { mode: 'fuzzy', orders: matched };
  // A first name and a rough date open nobody's order. Without the phone's last digits, the
  // name has to be the buyer's whole name - and two words at least - to be believed.
  if (!q.phone) {
    const asked = fold(q.name);
    const whole = matched.filter((o) => asked.includes(' ') && fold(o.buyer) === asked);
    if (!whole.length) return { mode: 'partial', orders: matched };
    matched = whole;
  }
  // The same name with another phone is another person.
  const buyers = new Set(matched.map((o) => `${fold(o.buyer)}|${phoneDigits(o.buyerPhone)}`));
  if (buyers.size > 1) return { mode: 'ambiguous', orders: matched };
  return { mode: 'ok', orders: matched };
}

/** One order by its exact number, as stored (for the endpoints that act on an order rather than describe it). Null when there is none. */
export async function findOrderExact(orderId, injected = {}) {
  const deps = { ...defaults(), ...injected };
  const wanted = String(orderId ?? '').trim().replace(/^#/, '');
  if (wanted.replace(/[^A-Za-z0-9]/g, '').length < 4) return null;
  const hits = await deps.byId(wanted.replace(/[^A-Za-z0-9-]/g, ''));
  return hits.find((o) => idKey(o.id) === idKey(wanted)) ?? null;
}

export { detail as describeOrder };
