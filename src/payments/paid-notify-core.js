import { rp } from '../agent-text.js';

/**
 * The pure half of "tell the buyer their payment arrived": which of the two approved WhatsApp
 * templates to use, and the four words that fill it. No network, no store, no clock of its own,
 * so every rule in docs/paid-notify.md is a plain test.
 */

export const TEMPLATE_TODAY = 'pembayaran_berhasil_kirim_hari_ini';
export const TEMPLATE_NEXT = 'pembayaran_berhasil_kirim_berikutnya';
export const SHIP_TODAY = 'today';
export const SHIP_NEXT = 'next_business_day';

/** Qontak's own label for each variable, in order; it only shows in their log. */
export const VARIABLE_NAMES = ['nama', 'pesanan', 'total', 'isi'];

const WITA_MS = 8 * 3_600_000;
const DAY_MS = 24 * 3_600_000;
const DEFAULT_DAYS = [1, 2, 3, 4, 5];

/** SHIP_CUTOFF_WITA, SHIP_DAYS and SHIP_HOLIDAYS read from the environment; anything unreadable falls back to the default. */
export function shipSettings(env = process.env) {
  const cut = /^(\d{1,2}):(\d{2})$/.exec(String(env.SHIP_CUTOFF_WITA ?? '').trim());
  const hour = cut ? Number(cut[1]) : 15;
  const minute = cut ? Number(cut[2]) : 0;
  const valid = hour <= 23 && minute <= 59;
  const days = String(env.SHIP_DAYS ?? '').split(',').map((d) => d.trim()).filter(Boolean).map(Number);
  const okDays = days.length && days.every((d) => Number.isInteger(d) && d >= 0 && d <= 7);
  return {
    cutoffMs: valid ? (hour * 60 + minute) * 60_000 : 15 * 3_600_000,
    // 0 and 7 both mean Sunday.
    days: new Set((okDays ? days : DEFAULT_DAYS).map((d) => d % 7)),
    holidays: new Set(String(env.SHIP_HOLIDAYS ?? '').split(',').map((d) => d.trim()).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))),
  };
}

/**
 * The template for a payment settled at `paidAt` (an ISO time or epoch ms): "today" when it came in on a
 * shipping day before the cutoff in WITA, otherwise "next business day". Exactly at the cutoff is already late.
 */
export function pickTemplate(paidAt, env = process.env) {
  const ms = typeof paidAt === 'number' ? paidAt : Date.parse(paidAt ?? '');
  if (!Number.isFinite(ms)) throw new Error('waktu lunas tidak terbaca');
  const { cutoffMs, days, holidays } = shipSettings(env);
  const local = new Date(ms + WITA_MS);
  const date = local.toISOString().slice(0, 10);
  const sinceMidnight = (ms + WITA_MS) % DAY_MS;
  const today = days.has(local.getUTCDay()) && !holidays.has(date) && sinceMidnight < cutoffMs;
  return today ? { template: TEMPLATE_TODAY, ship_promise: SHIP_TODAY } : { template: TEMPLATE_NEXT, ship_promise: SHIP_NEXT };
}

// WhatsApp refuses a variable that is empty, holds a line break or tab, or has more than four spaces in a row.
const flat = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "dewi lestari" -> "Dewi". A name with no letters at all becomes "Treelogy", and says so (`fallback`). */
export function firstName(raw) {
  const word = flat(raw).split(' ')[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!/\p{L}/u.test(word)) return { value: 'Treelogy', fallback: true };
  return { value: (word.charAt(0).toUpperCase() + word.slice(1)).slice(0, 30), fallback: false };
}

/** "1x Moringa Powder 45 gr, 2x ..., bonus Moringa Seed Oil 3 ml" on one line, 200 characters at most. */
export function itemsLine(record) {
  const parts = [
    ...(record.items ?? []).map((i) => `${Number(i.quantity) || 1}x ${flat(i.name)}`),
    ...(record.gifts ?? []).map((g) => `bonus ${flat(g.name)}`),
  ].filter((p) => p.length > 3);
  const whole = parts.join(', ');
  if (whole.length <= 200) return whole || 'pesanan Treelogy';
  for (let keep = parts.length - 1; keep >= 1; keep -= 1) {
    const text = `${parts.slice(0, keep).join(', ')}, dan lainnya`;
    if (text.length <= 200) return text;
  }
  return `${parts[0].slice(0, 187).trimEnd()}, dan lainnya`;
}

/**
 * The four variables of both templates: name, order number, total, what was ordered.
 * `orderId` is the Shopify order name (#17271); when the order could not be made it is the payment reference.
 */
export function buildVariables(record, orderId) {
  const name = firstName(record.customer?.name);
  return {
    values: [name.value, flat(orderId || record.ref), rp(record.total), itemsLine(record)],
    warnings: name.fallback ? ['nama pembeli kosong atau tanpa huruf; dipakai "Treelogy"'] : [],
  };
}

/** "...6789": enough to tell numbers apart in a log without keeping the number. */
export const lastFour = (number) => `…${String(number ?? '').replace(/\D/g, '').slice(-4)}`;
