import crypto from 'node:crypto';
import { readDoc, updateDoc } from '../store/index.js';
import { phoneForCourier } from '../phone.js';
import { escapeHtml, sendTelegram } from '../notify/telegram.js';
import { fold } from '../fuzzy.js';

/**
 * What the two bot-to-team endpoints (order-change-request, support-ticket) share.
 *
 * The caller is a language model behind a form that only knows flat strings, so every value may be
 * empty, a literal "null", an unfilled {{placeholder}}, or about somebody else's order. Nothing
 * here believes a value that the server can check for itself.
 */

// --- the closed vocabulary -----------------------------------------------------------------------------

export const RESULTS = ['accepted', 'duplicate', 'rejected', 'needs_info', 'not_found', 'failed'];
export const NEXT_STEPS = ['SEND_MESSAGE_ONLY', 'SEND_MESSAGE_THEN_HANDOVER', 'ASK_CUSTOMER'];
export const ERROR_CODES = [
  'invalid_input', 'not_found', 'verification_failed', 'verification_locked', 'too_many_requests', 'field_not_changeable',
  'channel_not_changeable', 'already_shipped', 'order_closed', 'not_paid', 'address_rejected', 'item_unavailable', 'no_change',
  'not_delivered_yet', 'still_in_transit', 'save_failed',
];
export const CHANGE_STATUSES = ['open', 'done', 'declined', 'cancelled'];
export const TICKET_STATUSES = ['waiting_photo', 'open', 'in_progress', 'resolved', 'closed'];

/** The one way an answer is built, so an answer outside the vocabulary cannot leave the server. */
export function reply({ result, error_code = null, retryable = false, customer_message, next_step, data = {} }) {
  if (!RESULTS.includes(result)) throw new Error(`result "${result}" is not in the contract`);
  if (!NEXT_STEPS.includes(next_step)) throw new Error(`next_step "${next_step}" is not in the contract`);
  if (error_code !== null && !ERROR_CODES.includes(error_code)) throw new Error(`error_code "${error_code}" is not in the contract`);
  if (!customer_message) throw new Error('customer_message is required');
  return { ok: result === 'accepted' || result === 'duplicate', result, error_code, retryable, customer_message, next_step, data };
}

// --- reading what Qontak sends -----------------------------------------------------------------------------

/** An unfilled parameter: "", "null", "-", "n/a", or an unreplaced {{variable}}. */
const EMPTY = /^(null|undefined|nil|none|n\/a|na|-+|–|—)$/i;

/** A flat string value, tidied; '' when it is not really filled in. */
export function text(value, max = 200) {
  if (value === null || value === undefined || typeof value === 'object') return '';
  const s = String(value).replace(/\s+/g, ' ').trim();
  if (!s || EMPTY.test(s) || /\{\{[^}]*\}\}/.test(s)) return '';
  return s.slice(0, max);
}

/** The first filled value among a parameter's official name and its aliases. */
export function pick(body, names, max = 200) {
  for (const name of names) {
    const value = text(body?.[name], max);
    if (value) return value;
  }
  return '';
}

export const flag = (value) => /^(true|1|ya|yes|y|ada|sudah)$/i.test(text(value, 10));

/** "+62 812-3456-7890" -> "6281234567890" digits only, for comparing. */
export const digits = (value) => String(value ?? '').replace(/\D/g, '');

/** The last four digits of whatever number was sent; 'short' when there are fewer than four, '' when none. */
export function last4(value) {
  const d = digits(text(value, 40));
  if (!d) return '';
  return d.length < 4 ? 'short' : d.slice(-4);
}

/** A phone as 08..., or '' when there is none, or null when it is not a phone number. */
export function phoneOf(value) {
  const t = text(value, 30);
  return t ? phoneForCourier(t) : '';
}

/** The order number the way an order is keyed: no hash, no spaces. */
export const orderKey = (value) => text(value, 60).replace(/^#/, '').replace(/\s+/g, '');

/** Names in a body that the contract does not know: ignored, and named in the log (never their values). */
export function strangers(body, known) {
  if (!body || typeof body !== 'object') return [];
  return Object.keys(body).filter((k) => !known.includes(k)).slice(0, 20);
}

/** JSON the caller sent as a string (Qontak cannot send arrays), or the array/object itself. Throws on anything unreadable. */
export function jsonValue(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'object') return value;
  const t = String(value).trim();
  if (!t || EMPTY.test(t) || /\{\{[^}]*\}\}/.test(t)) return undefined;
  return JSON.parse(t);
}

// --- nothing secret is kept ------------------------------------------------------------------------------

const SECRET_WORD = /(rek(?:ening)?|norek|no\.?\s*rek|kartu|card|cvv|cvc|pin|otp|nik|ktp)\W{0,3}(?:[A-Za-z]{2,12}\W{0,3}){0,2}$/i;
const PHONE_SHAPE = /^(?:62|0)8\d{8,11}$/;

/**
 * Digits that look like a bank account, a card, an ID number, or an OTP/PIN are replaced before
 * anything is stored or sent to Telegram. Phone numbers are left: a complaint may need one.
 */
export function redact(input, max = 1000) {
  let out = String(input ?? '').slice(0, max);
  out = out.replace(/\b(cvv|cvc|pin|otp|kode otp)(\s*[:=]?\s*)\d{3,8}\b/gi, '$1$2[disembunyikan]');
  out = out.replace(/\+?\d[\d .-]{7,}\d/g, (match, offset) => {
    const d = digits(match);
    if (PHONE_SHAPE.test(d)) return match;
    const before = out.slice(Math.max(0, offset - 24), offset);
    if (d.length >= 13 || (d.length >= 9 && SECRET_WORD.test(before))) return '[disembunyikan]';
    return match;
  });
  return out;
}

// --- ids, hashes, time ---------------------------------------------------------------------------------------

export const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 40);
const stamp = (now) => new Date(now).toISOString().slice(2, 10).replace(/-/g, '');
export const newId = (prefix, now) => `${prefix}-${stamp(now)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

// --- abuse guards ---------------------------------------------------------------------------------------------

export const RATE_LIMIT = 5;
export const VERIFY_LIMIT = 3;
const guardDoc = (orderId) => `agent-guard/${sha(String(orderId).toLowerCase())}`;

/** Five requests an hour per order per endpoint; the sixth is turned away without being counted. */
export async function takeRate(orderId, endpoint, now) {
  let limited = false;
  await updateDoc(guardDoc(orderId), (doc) => {
    const d = doc ?? { calls: {}, fails: [], lockedUntil: 0 };
    const recent = (d.calls?.[endpoint] ?? []).filter((t) => now - t < HOUR);
    limited = recent.length >= RATE_LIMIT;
    return { ...d, calls: { ...d.calls, [endpoint]: limited ? recent : [...recent, now] } };
  }, null);
  return limited;
}

export async function isLocked(orderId, now) {
  const d = await readDoc(guardDoc(orderId));
  return Boolean(d && d.lockedUntil > now);
}

/** A wrong last-four. The third inside an hour locks the order for an hour. @returns {Promise<{locked: boolean, justLocked: boolean}>} */
export async function noteVerifyFailure(orderId, now) {
  let justLocked = false;
  const doc = await updateDoc(guardDoc(orderId), (cur) => {
    const d = cur ?? { calls: {}, fails: [], lockedUntil: 0 };
    const fails = [...(d.fails ?? []).filter((t) => now - t < HOUR), now];
    justLocked = fails.length >= VERIFY_LIMIT && !(d.lockedUntil > now);
    return { ...d, fails, lockedUntil: fails.length >= VERIFY_LIMIT ? now + HOUR : d.lockedUntil };
  }, null);
  return { locked: doc.lockedUntil > now, justLocked };
}

// --- telling the team ---------------------------------------------------------------------------------------------

const OUTBOX = 'agent-outbox/queue';
export const bold = (label) => `<b>${escapeHtml(label)}</b>`;

/**
 * Send to the team's Telegram; a message that could not be sent is kept and tried again (see sweepRequests).
 * The record was written before this is called, so a failure here never costs the request.
 */
export async function tellTeam(html, key, { notify, now = Date.now() } = {}) {
  const send = notify ?? ((text, k) => sendTelegram(text, { key: k }));
  let outcome;
  try {
    outcome = await Promise.race([Promise.resolve(send(html, key)), new Promise((resolve) => setTimeout(() => resolve({ sent: false, reason: 'timeout' }), 3_000))]);
  } catch (error) {
    outcome = { sent: false, reason: error.message };
  }
  const settled = outcome === undefined || outcome?.sent || /sudah dikirim|belum dikonfigurasi|test/.test(outcome?.reason ?? '');
  if (settled) return true;
  console.warn(`team-requests: telegram ${key} belum terkirim (${outcome.reason}); diantrekan`);
  await updateDoc(OUTBOX, (q) => ({ items: [...(q?.items ?? []).filter((i) => i.key !== key), { key, html, at: now, tries: 1 }].slice(-50) }), null).catch(() => {});
  return false;
}

/** Retry what is waiting in the outbox. */
export async function flushOutbox({ notify, now = Date.now() } = {}) {
  const queue = await readDoc(OUTBOX);
  if (!queue?.items?.length) return 0;
  const send = notify ?? ((text, k) => sendTelegram(text, { key: k }));
  let sent = 0;
  const left = [];
  for (const item of queue.items) {
    let outcome;
    try { outcome = await send(item.html, item.key); } catch (error) { outcome = { sent: false, reason: error.message }; }
    const done = outcome === undefined || outcome?.sent || /sudah dikirim/.test(outcome?.reason ?? '');
    if (done) sent += 1;
    else if (item.tries < 20 && now - item.at < 2 * DAY) left.push({ ...item, tries: item.tries + 1 });
  }
  await updateDoc(OUTBOX, () => ({ items: left }), null);
  return sent;
}

/** Words for two texts compared as the same: accents, case and spacing ignored. */
export const same = (a, b) => fold(a) === fold(b);
