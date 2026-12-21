import { readDoc, writeDoc, updateDoc } from '../store/index.js';
import { findOrderExact, describeOrder, isChangeable, CHANNEL_LABEL } from '../order-status.js';
import { findByName, quoteBasket, priceBasket, BasketError, getPayment } from '../payments/checkout.js';
import { paymentRefForOrder } from '../payments/shopify-order.js';
import { fetchShippingRates, ShippingError } from '../payments/shipping.js';
import { VARIANT_MAP, basketGifts, keyOfVariant } from './catalog.js';
import { loadAgentConfig } from './config-store.js';
import { fold } from '../fuzzy.js';
import { rp } from '../agent-text.js';
import { escapeHtml } from '../notify/telegram.js';
import {
  reply, pick, text, last4, phoneOf, orderKey, strangers, jsonValue, redact, sha, newId, digits,
  takeRate, isLocked, noteVerifyFailure, tellTeam, bold,
} from './request-core.js';

/**
 * POST /api/order-change-request: a buyer asks to change an order that has not left yet.
 *
 * Nothing is changed here. The request is written down, checked against the order the server
 * itself reads (never what the bot says about it), and the team is told what to change. The guards
 * run in a fixed order and stop at the first that fails (docs/agent-requests.md lists them G0-G9).
 */

export const CHANGE_PARAMS = [
  'order_id', 'type', 'phone_last4', 'recipient_name', 'recipient_phone', 'address1', 'district', 'city', 'province', 'zip', 'new_items', 'note', 'idempotency_key',
];
/** Aliases the bot or an older action may send: accepted, never the official name. */
const ALIASES = {
  order_id: ['order_id', 'order_no', 'no_pesanan', 'nomor_pesanan'],
  type: ['type', 'jenis', 'tipe'],
  phone_last4: ['phone_last4', 'phone_last_4', 'last4', 'phone', 'no_hp', 'hp'],
  recipient_name: ['recipient_name', 'nama_penerima', 'name'],
  recipient_phone: ['recipient_phone', 'telepon_penerima'],
  address1: ['address1', 'address', 'alamat'],
  district: ['district', 'kecamatan'],
  city: ['city', 'kota'],
  province: ['province', 'provinsi'],
  zip: ['zip', 'kode_pos', 'postal_code'],
  new_items: ['new_items', 'items', 'produk_baru'],
  note: ['note', 'catatan'],
  idempotency_key: ['idempotency_key'],
};
const ALL_ALIASES = Object.values(ALIASES).flat();
/** Things a stray field might be: ignored and logged, never applied. */
const FORBIDDEN_FIELDS = ['price', 'total', 'discount', 'voucher', 'voucher_code', 'shipping', 'shipping_cost', 'ongkir', 'gift', 'payment_method', 'status', 'courier'];

const MARKETPLACES = new Set(['shopee', 'tokopedia', 'tiktok_shop']);
const MARKETPLACE_APP = { shopee: 'Shopee', tokopedia: 'Tokopedia', tiktok_shop: 'TikTok Shop' };
const CLOSED = new Set(['delivered', 'completed', 'cancelled', 'returned', 'refunded']);

// --- the type -----------------------------------------------------------------------------------------------

/** 'address' | 'items' | 'forbidden' (something this endpoint never changes) | '' (not understood). */
export function typeOf(raw) {
  const t = fold(text(raw, 40));
  if (!t) return '';
  if (/(alamat|address)/.test(t)) return 'address';
  if (/(produk|product|item|varian|jumlah|qty|barang)/.test(t)) return 'items';
  if (/(harga|price|diskon|discount|voucher|ongkir|shipping|total|hadiah|gift|bayar|payment|kurir|courier|layanan|batal|cancel|refund)/.test(t)) return 'forbidden';
  return '';
}

// --- answers ------------------------------------------------------------------------------------------------

const ask = (customer_message, error_code = 'invalid_input') => reply({ result: 'needs_info', error_code, customer_message, next_step: 'ASK_CUSTOMER' });
const refuse = (error_code, customer_message, next_step = 'SEND_MESSAGE_ONLY', extra = {}) => reply({ result: 'rejected', error_code, customer_message, next_step, ...extra });

const needsText = {
  order: 'Boleh dikirim nomor pesanannya, kak? Nomornya ada di pesan atau email konfirmasi pesanan.',
  type: 'Boleh dijelaskan dulu, kak, yang ingin diubah itu alamat pengiriman atau produk pesanannya?',
  last4: 'Boleh dikirim 4 digit terakhir nomor HP yang dipakai saat memesan, kak?',
  address: 'Boleh dikirim alamat barunya dengan lengkap, kak? Mohon sertakan jalan dan nomor, kota, provinsi, dan kode posnya.',
  items: 'Boleh dikonfirmasi produk yang ingin dipesan beserta jumlahnya, kak?',
};

// --- reading the body ------------------------------------------------------------------------------------------

export function readChange(body) {
  const get = (name, max) => pick(body, ALIASES[name], max);
  const nested = body?.shipping_address && typeof body.shipping_address === 'object' ? body.shipping_address : {};
  const fromNested = (name, max) => text(nested[name], max);
  return {
    orderId: orderKey(get('order_id', 60)),
    type: typeOf(get('type', 40)),
    last4: last4(get('phone_last4', 40)),
    recipientName: get('recipient_name', 80),
    recipientPhone: pick(body, ALIASES.recipient_phone, 30),
    address1: get('address1', 200) || fromNested('address1', 200),
    district: get('district', 100) || fromNested('district', 100),
    city: get('city', 100) || fromNested('city', 100),
    province: get('province', 100) || fromNested('province', 100),
    zip: (get('zip', 10) || fromNested('zip', 10)).replace(/\D/g, ''),
    newItemsRaw: body?.new_items ?? body?.items ?? body?.produk_baru,
    note: redact(get('note', 500), 500),
    idempotencyKey: get('idempotency_key', 128),
    ignored: strangers(body, [...ALL_ALIASES, 'shipping_address']),
    forbidden: FORBIDDEN_FIELDS.filter((f) => text(body?.[f], 40)),
  };
}

// --- the content, checked -----------------------------------------------------------------------------------------

const addressLine = (a) => [a.address1, a.district, a.city, `${a.province} ${a.zip}`].filter(Boolean).join(', ');

/** The order's goods as catalog lines the shipping and price functions understand. */
function orderLines(order) {
  const lines = [];
  for (const l of order.lines ?? []) {
    const row = VARIANT_MAP.find((r) => r.sku === l.sku || r.key === l.sku);
    if (row) lines.push({ variantId: `gid://shopify/ProductVariant/${row.id}`, quantity: Math.max(1, Number(l.qty) || 1) });
  }
  return lines;
}

const withTimeout = (promise, ms) => Promise.race([promise, new Promise((resolve) => setTimeout(() => resolve('timeout'), ms))]);

/** Whether Shopify can ship to this place: the same check the quote makes. 'ok' | 'rejected' | 'unchecked' (Shopify could not be asked). */
async function checkRegion(address, order, deps) {
  const lines = orderLines(order);
  const basket = lines.length ? lines : [{ variantId: `gid://shopify/ProductVariant/${VARIANT_MAP[0].id}`, quantity: 1 }];
  try {
    const rates = await withTimeout((deps.shipping ?? fetchShippingRates)({ lines: basket, address }), 3_500);
    if (rates === 'timeout') return 'unchecked';
    return rates.length ? 'ok' : 'rejected';
  } catch (error) {
    return error instanceof ShippingError ? 'rejected' : 'unchecked';
  }
}

/** The new items as clean lines, or a problem to ask about. */
function readItems(raw) {
  let parsed;
  try { parsed = jsonValue(raw); } catch { return { problem: 'invalid_input' }; }
  if (parsed && !Array.isArray(parsed) && Array.isArray(parsed.items)) parsed = parsed.items;
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 10) return { problem: 'invalid_input' };
  const merged = new Map();
  for (const item of parsed) {
    const key = text(item?.key, 40);
    const name = text(item?.name ?? item?.produk, 80);
    const qty = Number(text(item?.quantity ?? item?.qty ?? item?.jumlah ?? '1', 6));
    let row = key ? VARIANT_MAP.find((r) => r.key === key) : null;
    if (!row && name) row = findByName(name).row;
    if (!row && key) row = findByName(key).row;
    if (!row) return { problem: key || name ? 'item_unavailable' : 'invalid_input' };
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) return { problem: 'invalid_input' };
    merged.set(row.key, (merged.get(row.key) ?? 0) + qty);
  }
  return { items: [...merged].map(([key, quantity]) => ({ key, quantity, variantId: `gid://shopify/ProductVariant/${VARIANT_MAP.find((r) => r.key === key).id}`, name: VARIANT_MAP.find((r) => r.key === key).name })) };
}

const skuMap = (lines) => {
  const m = new Map();
  for (const l of lines) m.set(l.sku, (m.get(l.sku) ?? 0) + l.qty);
  return m;
};

/** What the change costs, worked out here with the quote's own functions. Never shown to the bot. */
async function priceDiff(order, items, deps) {
  const cfg = await (deps.config ?? loadAgentConfig)().catch(() => null);
  const gifts = cfg?.config?.gifts ?? [];
  const oldLines = orderLines(order);
  const oldGifts = basketGifts(oldLines.map((l) => ({ variant_id: l.variantId })), gifts).map((g) => g.name);
  const newGifts = basketGifts(items.map((l) => ({ variant_id: l.variantId })), gifts).map((g) => g.name);
  const out = {
    old_total: Math.round(Number(order.total) || 0), new_total: null, diff: null, basis: 'unknown',
    gift_change: { removed: oldGifts.filter((g) => !newGifts.includes(g)), added: newGifts.filter((g) => !oldGifts.includes(g)) },
    warnings: [],
  };
  const lines = items.map((i) => ({ variantId: i.variantId, quantity: i.quantity }));
  const unsellable = (error) => error instanceof BasketError && /stok|tidak dijual|tidak ditemukan|tidak punya harga/i.test(error.message);
  try {
    // A WhatsApp order keeps its address and shipping on the payment it came from, so the whole quote can be redone.
    const id = String(order.id);
    const ref = id.startsWith('DP-') ? id.slice(3) : await paymentRefForOrder(id);
    const payment = ref ? await getPayment(ref) : null;
    if (payment?.shipping_address) {
      try {
        const quote = await withTimeout(quoteBasket({ lines, address: payment.shipping_address, choice: {}, discount: 0 }, { variants: deps.variants, ...(deps.shipping ? { shipping: deps.shipping } : {}) }), 4_000);
        if (quote !== 'timeout') {
          const paidBefore = payment.total + (Number(payment.discount) || 0);
          out.new_total = quote.total; out.diff = quote.total - paidBefore; out.old_total = paidBefore; out.basis = 'full_quote';
          if (Number(payment.discount) > 0) out.warnings.push('discount_not_reapplied');
          if (payment.shipping?.cost === 0 && quote.shipping.cost > 0) out.warnings.push('below_free_shipping');
          return out;
        }
      } catch (error) {
        if (unsellable(error)) throw error;
      }
    }
    const priced = await withTimeout(priceBasket(lines, { variants: deps.variants }), 3_000);
    if (priced !== 'timeout') {
      const before = oldLines.length ? await withTimeout(priceBasket(oldLines, { variants: deps.variants }), 3_000) : 'timeout';
      if (before !== 'timeout') {
        out.diff = priced.subtotal - before.subtotal; out.new_total = out.old_total + out.diff; out.basis = 'goods_only';
        const min = cfg?.config?.free_shipping?.min_amount;
        if (min && before.subtotal >= min && priced.subtotal < min) out.warnings.push('below_free_shipping');
      }
    }
  } catch (error) {
    if (unsellable(error)) throw error;
    out.warnings.push('price_unchecked');
  }
  return out;
}

// --- the endpoint -------------------------------------------------------------------------------------------------------

/**
 * @param {object} body  what Qontak sent
 * @param {{requestId: string, note: (f: object) => void}} ctx
 * @param {object} [deps]  injectable: now, orders, notify, shipping, variants, config
 */
export async function handleChangeRequest(body, ctx, deps = {}) {
  const now = deps.now?.() ?? Date.now();
  const stop = (guard, answer) => { ctx.note({ guard, result: answer.result }); return answer; };

  // G1: the question is understood
  const input = readChange(body);
  if (input.ignored.length || input.forbidden.length) ctx.note({ ignored_fields: [...input.ignored, ...input.forbidden].join(',') });
  if (!input.orderId) return stop('G1', ask(needsText.order));
  ctx.note({ order_id: input.orderId, type: input.type || undefined });
  if (input.type === 'forbidden') {
    return stop('G1', refuse('field_not_changeable', 'Mohon maaf kak, bagian itu tidak bisa kami ubah lewat chat. Kami teruskan ke tim kami supaya dibantu langsung ya.', 'SEND_MESSAGE_THEN_HANDOVER'));
  }
  if (!input.type) return stop('G1', ask(needsText.type));
  if (input.last4 === 'short') return stop('G1', ask(needsText.last4));

  if (await takeRate(input.orderId, 'order-change-request', now)) {
    return stop('rate', refuse('too_many_requests', 'Permintaan untuk pesanan ini sudah beberapa kali kami terima kak, jadi kami teruskan ke tim kami supaya dibantu langsung ya.', 'SEND_MESSAGE_THEN_HANDOVER'));
  }

  // G2: the order exists (the same lookup the status endpoint uses)
  const order = await findOrderExact(input.orderId, deps.orders);
  if (!order) return stop('G2', reply({ result: 'not_found', error_code: 'not_found', customer_message: 'Pesanan itu belum kami temukan kak. Boleh dicek lagi nomor pesanannya?', next_step: 'ASK_CUSTOMER' }));

  // G3: the person asking placed it (when they say who they are)
  let verified = false;
  if (input.last4) {
    if (await isLocked(input.orderId, now)) {
      return stop('G3', refuse('verification_locked', 'Verifikasi untuk pesanan ini sedang kami hentikan sementara kak, jadi kami teruskan ke tim kami supaya dibantu langsung ya.', 'SEND_MESSAGE_THEN_HANDOVER'));
    }
    const theirs = digits(order.buyerPhone);
    if (theirs.length >= 4 && theirs.endsWith(input.last4)) verified = true;
    else if (theirs.length >= 4) {
      const failure = await noteVerifyFailure(input.orderId, now);
      if (failure.justLocked) await tellTeam(`<b>PERCOBAAN VERIFIKASI GAGAL BERULANG</b> · ${escapeHtml(String(order.id))}\n3 kali salah dalam satu jam; verifikasi pesanan ini dikunci 1 jam. ${escapeHtml(ctx.requestId)}`, `verify-lock-${sha(order.id)}-${Math.floor(now / 3_600_000)}`, { notify: deps.notify, now });
      return stop('G3', refuse('verification_failed', needsText.last4.replace('Boleh dikirim', 'Nomornya belum cocok kak. Boleh dikirim ulang'), 'ASK_CUSTOMER'));
    }
  }

  // G4: a channel the team can touch
  if (MARKETPLACES.has(order.channel)) {
    const app = MARKETPLACE_APP[order.channel];
    return stop('G4', refuse('channel_not_changeable', `Pesanan ${order.id} dibuat lewat ${app} kak, jadi alamat dan isinya tidak bisa kami ubah dari sini. Perubahannya perlu diajukan lewat aplikasi ${app}.`));
  }
  if (order.channel === 'manual' && String(order.source ?? '').toUpperCase() !== 'DP') {
    return stop('G4', refuse('channel_not_changeable', `Pesanan ${order.id} dicatat langsung oleh tim kami kak, jadi kami teruskan ke tim supaya dibantu.`, 'SEND_MESSAGE_THEN_HANDOVER'));
  }

  // G5: still to ship (the same answer order-status gives)
  const d = await describeOrder(order, deps.describeDeps ?? { now: () => now, stored: async () => null, configured: () => false, track: async () => ({}) });
  const stage = d.status.stage;
  if (!isChangeable(stage)) {
    if (stage === 'shipping') {
      const courier = d.shipping.courier ? ` (${d.shipping.courier}${d.shipping.tracking_number ? `, resi ${d.shipping.tracking_number}` : ''})` : '';
      return stop('G5', refuse('already_shipped', `Mohon maaf kak, pesanan ${d.order_id} sudah diserahkan ke kurir${courier}, jadi ${input.type === 'address' ? 'alamatnya' : 'isinya'} tidak bisa kami ubah langsung. Kami teruskan ke tim supaya dibantu koordinasi dengan kurirnya ya.`, 'SEND_MESSAGE_THEN_HANDOVER'));
    }
    if (stage === 'unpaid') return stop('G5', refuse('not_paid', `Pesanan ${d.order_id} masih menunggu pembayaran kak, jadi belum diproses. Kalau ada yang ingin diubah, kami bantu buatkan rincian dan link pembayaran yang baru.`));
    return stop('G5', refuse('order_closed', `Pesanan ${d.order_id} sudah ${CLOSED.has(stage) ? d.status.text.toLowerCase() : 'tidak aktif'} kak, jadi sudah tidak bisa diubah.`));
  }

  // G6: the change is valid, and a change at all
  let after;
  let diff = null;
  let regionChecked = true;
  if (input.type === 'address') {
    const missing = [];
    if (input.address1.length < 5) missing.push('jalan dan nomor');
    if (!input.city) missing.push('kota');
    if (!input.province) missing.push('provinsi');
    if (!/^\d{5}$/.test(input.zip)) missing.push('kode pos 5 digit');
    if (missing.length) return stop('G6', ask(`Alamatnya belum lengkap kak. Boleh dilengkapi ${missing.join(', ')}-nya?`));
    const recipientPhone = input.recipientPhone ? phoneOf(input.recipientPhone) : '';
    if (recipientPhone === null) return stop('G6', ask('Nomor HP penerimanya belum terbaca kak. Boleh dikirim ulang, contohnya 08123456789?'));
    after = { name: input.recipientName.length >= 2 ? input.recipientName : '', phone: recipientPhone, address1: input.address1, district: input.district, city: input.city, province: input.province, zip: input.zip, country: 'ID', address2: '' };
    const place = fold(order.shipTo ?? '');
    if (place && place.includes(fold(input.address1)) && place.includes(input.zip)) return stop('G6', refuse('no_change', `Alamat itu sama dengan alamat yang tercatat di pesanan ${d.order_id} kak, jadi tidak ada yang perlu kami ubah.`));
    const region = await checkRegion(after, order, deps);
    if (region === 'rejected') return stop('G6', ask('Kota, provinsi, dan kode posnya belum bisa kami kenali kak. Boleh dicek lagi?', 'address_rejected'));
    regionChecked = region === 'ok';
  } else {
    const read = readItems(input.newItemsRaw);
    if (read.problem === 'invalid_input') return stop('G6', ask(needsText.items));
    if (read.problem === 'item_unavailable') return stop('G6', ask('Produk itu belum kami temukan di katalog kak. Boleh dikonfirmasi lagi nama produk dan jumlahnya?', 'item_unavailable'));
    const before = skuMap((order.lines ?? []).map((l) => ({ sku: l.sku, qty: Number(l.qty) || 0 })));
    const wanted = skuMap(read.items.map((i) => ({ sku: VARIANT_MAP.find((r) => r.key === i.key).sku, qty: i.quantity })));
    const equal = before.size === wanted.size && [...wanted].every(([sku, qty]) => before.get(sku) === qty);
    if (equal) return stop('G6', refuse('no_change', `Isi pesanan ${d.order_id} sudah sama dengan yang kakak sebutkan, jadi tidak ada yang perlu kami ubah.`));
    try {
      diff = await priceDiff(order, read.items, deps);
    } catch (error) {
      if (error instanceof BasketError) return stop('G6', ask('Mohon maaf kak, produk atau jumlah itu sedang tidak tersedia. Mau dipilihkan produk atau jumlah lain?', 'item_unavailable'));
      throw error;
    }
    after = { items: read.items.map(({ key, quantity, name }) => ({ key, quantity, name })) };
  }

  // G7 / G8: the same request is one record; a different one for the same order updates it
  const hash = sha(JSON.stringify([orderKey(order.id).toLowerCase(), input.type, after]));
  const openDoc = `change-requests-open/${sha(`${String(order.id).toLowerCase()}|${input.type}`)}`;
  const proposedId = newId('CR', now);
  let id = proposedId;
  let existing = false;
  try {
    await updateDoc(openDoc, (cur) => {
      if (cur?.id && cur.open !== false) { id = cur.id; existing = true; return cur; }
      id = proposedId; existing = false;
      return { id, open: true };
    }, null);

    const before = type => (type === 'address' ? order.shipTo ?? '' : (order.lines ?? []).map((l) => ({ sku: l.sku, name: l.name, quantity: Number(l.qty) || 0 })));
    let duplicate = false;
    let record = null;
    await updateDoc(`change-requests/${id}`, (r) => {
      duplicate = false;
      if (existing && r && r.status === 'open') {
        if (r.after_hash === hash || (input.idempotencyKey && r.idempotency_keys?.includes(input.idempotencyKey))) {
          duplicate = true;
          record = r;
          return r;
        }
        record = {
          ...r, after, after_hash: hash, price_diff: diff, note: input.note || r.note, verified, region_checked: regionChecked, updated_at: new Date(now).toISOString(),
          idempotency_keys: [...new Set([...(r.idempotency_keys ?? []), ...(input.idempotencyKey ? [input.idempotencyKey] : [])])],
          history: [...(r.history ?? []), { at: new Date(now).toISOString(), by: 'bot', change: 'updated', after }],
        };
        return record;
      }
      record = {
        id, request_id: ctx.requestId, created_at: new Date(now).toISOString(), updated_at: new Date(now).toISOString(),
        order_id: String(order.id), channel: order.channel, type: input.type, status: 'open', verified, region_checked: regionChecked,
        before: before(input.type), after, after_hash: hash, price_diff: diff, note: input.note,
        idempotency_keys: input.idempotencyKey ? [input.idempotencyKey] : [],
        history: [{ at: new Date(now).toISOString(), by: 'bot', change: 'created' }],
      };
      return record;
    }, null);

    const what = input.type === 'address' ? 'ubah alamat' : 'ubah produk';
    const message = input.type === 'address'
      ? `Permintaan ${what} untuk pesanan ${d.order_id} sudah kami catat ya kak, dan sedang dicek tim kami sebelum paketnya dikirim. Hasilnya kami kabari di chat ini.`
      : `Permintaan ${what} untuk pesanan ${d.order_id} sudah kami catat ya kak, dan sedang dicek tim kami sebelum paketnya dikirim. Selisih harga, kalau ada, akan dikonfirmasi tim kami. Hasilnya kami kabari di chat ini.`;
    const data = { change_request_id: id, verified, updated_existing: existing && !duplicate };
    if (duplicate) return stop('G7', reply({ result: 'duplicate', customer_message: message, next_step: 'SEND_MESSAGE_ONLY', data: { ...data, updated_existing: false } }));

    // G9: written; now the team hears (a failure to tell them is queued, never a failure of the request)
    const label = input.type === 'address' ? 'UBAH ALAMAT' : 'UBAH PRODUK';
    const lines = [
      `${bold(`${existing ? 'DIPERBARUI · ' : ''}[${label}]`)} ${escapeHtml(String(order.id))} · ${escapeHtml(CHANNEL_LABEL[order.channel] ?? order.channel)} · ${stage}`,
      verified ? 'Verifikasi: OK (4 digit cocok)' : 'Verifikasi: BELUM. PEMESAN BELUM DIVERIFIKASI, konfirmasi dulu sebelum mengubah.',
      input.type === 'address'
        ? `Lama : ${escapeHtml(order.shipTo || '(tidak tercatat)')}\nBaru : ${escapeHtml([after.name, after.phone, addressLine(after)].filter(Boolean).join(' · '))}${regionChecked ? '' : '\nWilayah: belum bisa dicek ke Shopify, periksa sendiri.'}`
        : `Lama : ${escapeHtml((order.lines ?? []).map((l) => `${l.qty}x ${l.name || l.sku}`).join(', '))}\nBaru : ${escapeHtml(after.items.map((i) => `${i.quantity}x ${i.name}`).join(', '))}\n${diff ? `Selisih: ${diff.diff === null ? 'belum terhitung' : rp(diff.diff)} (${diff.basis === 'full_quote' ? 'termasuk ongkir' : diff.basis === 'goods_only' ? 'barang saja, ongkir belum dihitung' : 'tidak dapat dihitung'}), total lama ${rp(diff.old_total)}${diff.new_total === null ? '' : `, baru ${rp(diff.new_total)}`}` : ''}${diff?.gift_change.removed.length || diff?.gift_change.added.length ? `\nHadiah: ${diff.gift_change.removed.length ? `hilang ${escapeHtml(diff.gift_change.removed.join(', '))} ` : ''}${diff.gift_change.added.length ? `bertambah ${escapeHtml(diff.gift_change.added.join(', '))}` : ''}` : ''}${diff?.warnings.includes('below_free_shipping') ? '\nPERHATIAN: total turun di bawah batas gratis ongkir.' : ''}`,
      input.note ? `Catatan: ${escapeHtml(input.note)}` : '',
      `${escapeHtml(id)} · ${escapeHtml(ctx.requestId)}`,
      'Ditutup otomatis saat pesanan pindah dari "to ship".',
    ].filter(Boolean);
    await tellTeam(lines.join('\n'), `change-${id}-${hash.slice(0, 8)}`, { notify: deps.notify, now });
    return stop('G9', reply({ result: 'accepted', customer_message: message, next_step: 'SEND_MESSAGE_ONLY', data }));
  } catch (error) {
    console.error(`order-change-request: ${ctx.requestId} gagal menyimpan - ${error.message}`);
    return stop('G9', reply({ result: 'failed', error_code: 'save_failed', retryable: true, customer_message: 'Permintaan kakak belum berhasil kami catat. Kami teruskan ke tim kami supaya dibantu langsung ya.', next_step: 'SEND_MESSAGE_THEN_HANDOVER' }));
  }
}
