import crypto from 'node:crypto';
import { readDoc, updateDoc } from '../store/index.js';
import { sendTemplate, qontakConfigured, waNumber } from '../qontak.js';
import { tellTeam } from '../agent/request-core.js';
import { escapeHtml } from '../notify/telegram.js';
import { pickTemplate, buildVariables, shipSettings, VARIABLE_NAMES, TEMPLATE_TODAY, TEMPLATE_NEXT, lastFour } from './paid-notify-core.js';

/**
 * Tell the buyer, on WhatsApp, that their payment arrived.
 *
 * When Xendit confirms a chat payment the server sends ONE approved template (which of the two is chosen
 * from the time it was paid, see paid-notify-core.js). The AI agent never sends this; it only reads the
 * outcome from GET /api/payment-link (`customer_notified`, `ship_promise`) when the buyer replies.
 *
 * The rules that keep it from misbehaving:
 *  - one message per payment, ever: the right to send is taken with one atomic write before Qontak is called;
 *  - a message that may already have been delivered (a timeout) is never sent twice - it ends as
 *    `sent_unconfirmed` and the team is told;
 *  - it never holds up Xendit's callback and never undoes the order: the caller does not wait for it;
 *  - off until PAID_NOTIFY_ENABLED=true; while off, only PAID_NOTIFY_TEST_NUMBERS are messaged.
 */

export const STATUSES = ['disabled', 'sending', 'retrying', 'sent', 'sent_unconfirmed', 'failed', 'failed_config', 'skipped_invalid_phone'];
const TERMINAL_ALERTING = new Set(['failed', 'failed_config', 'skipped_invalid_phone', 'sent_unconfirmed']);
export const CALL_TIMEOUT_MS = 8_000;
const RETRY_DELAYS = [30_000, 120_000, 600_000];
const STUCK_MS = 10 * 60_000;
const key = (ref) => `payments/${ref}`;
const ACTIVE = 'paid-notify/active';
const inFlight = new Set();

const newId = () => `rq_${crypto.randomBytes(4).toString('hex')}`;
const TEMPLATE_ENV = { [TEMPLATE_TODAY]: 'QONTAK_TPL_PAID_TODAY_ID', [TEMPLATE_NEXT]: 'QONTAK_TPL_PAID_NEXT_ID' };

export function notifyConfig(env = process.env) {
  return {
    enabled: /^(true|1|yes)$/i.test(String(env.PAID_NOTIFY_ENABLED ?? '').trim()),
    testNumbers: new Set(String(env.PAID_NOTIFY_TEST_NUMBERS ?? '').split(',').map((n) => waNumber(n.trim())).filter(Boolean)),
  };
}

/** What stops a send for config reasons: the credentials, the channel, or the id of the chosen template. */
function configGap(template, env) {
  if (!qontakConfigured(env)) return 'Qontak belum lengkap di server (QONTAK_CLIENT_ID, QONTAK_CLIENT_SECRET, QONTAK_CHANNEL_INTEGRATION_ID)';
  if (!String(env[TEMPLATE_ENV[template]] ?? '').trim()) return `${TEMPLATE_ENV[template]} belum diisi (template ${template})`;
  return null;
}

const shortReason = (text) => String(text ?? '').replace(/\d{8,}/g, '***').replace(/\s+/g, ' ').slice(0, 200);
const wita = (ms) => new Date(ms + 8 * 3_600_000).toISOString().slice(0, 10);

const defaults = () => ({
  env: process.env,
  send: sendTemplate,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now: () => Date.now(),
  notify: undefined, // the Telegram sender; the real one when not given
  retryDelays: RETRY_DELAYS,
  read: readDoc,
  update: updateDoc,
});

async function bump(d, field) {
  await d.update(`paid-notify-stats/${wita(d.now())}`, (doc) => ({ ...(doc ?? {}), [field]: ((doc ?? {})[field] ?? 0) + 1 }), null).catch(() => {});
}

async function track(d, ref, on) {
  await d.update(ACTIVE, (doc) => {
    const refs = (doc?.refs ?? []).filter((r) => r !== ref);
    return { refs: on ? [...refs, ref].slice(-200) : refs };
  }, null).catch(() => {});
}

/** Take the right to send, atomically: only the writer that finds no outcome yet wins. */
async function claim(d, ref, status, patch = {}) {
  let won = false;
  await d.update(key(ref), (doc) => {
    won = false; // the function can run again after a lost race: the last run decides
    if (!doc || doc.status !== 'PAID' || doc.notify_status) return doc;
    won = true;
    return { ...doc, notify_status: status, notify_updated_at: d.now(), notify_attempts: 0, ...patch };
  }, null);
  return won;
}

async function patchWhile(d, ref, allowed, patch) {
  let done = false;
  await d.update(key(ref), (doc) => {
    done = false;
    if (!doc || !allowed.includes(doc.notify_status)) return doc;
    done = true;
    return { ...doc, ...patch, notify_updated_at: d.now() };
  }, null);
  return done;
}

async function tell(d, html, alertKey) {
  await tellTeam(html, alertKey, { notify: d.notify }).catch(() => {});
}

function alertText(status, ref, orderId, reason) {
  const head = {
    failed: 'Template WhatsApp "pembayaran berhasil" GAGAL terkirim',
    failed_config: 'Template WhatsApp "pembayaran berhasil" tidak bisa dikirim: pengaturan belum lengkap',
    skipped_invalid_phone: 'Template WhatsApp "pembayaran berhasil" dilewati: nomor HP pembeli tidak valid',
    sent_unconfirmed: 'Template WhatsApp "pembayaran berhasil" mungkin terkirim, tapi Qontak tidak menjawab',
  }[status];
  return `🚨 ${head}\nPembayaran ${escapeHtml(ref)}${orderId ? ` · pesanan ${escapeHtml(orderId)}` : ''}\n${escapeHtml(shortReason(reason))}\nKabari pembeli lewat chat bila perlu.`;
}

async function finish(d, ctx, status, patch = {}) {
  const ms = d.now() - ctx.t0;
  await patchWhile(d, ctx.ref, ['sending', 'retrying'], { notify_status: status, notify_error: null, ...patch });
  await track(d, ctx.ref, false);
  await bump(d, status === 'sent' ? 'sent' : status === 'sent_unconfirmed' ? 'unconfirmed' : status === 'skipped_invalid_phone' || status === 'disabled' ? 'skipped' : 'failed');
  console.log(`paid-notify: rid=${ctx.rid} ref=${ctx.ref} order=${ctx.orderId} template=${ctx.template} result=${status} attempts=${patch.notify_attempts ?? ctx.attempts} ms=${ms} to=${ctx.mask}`);
  if (TERMINAL_ALERTING.has(status)) await tell(d, alertText(status, ctx.ref, ctx.orderId, patch.notify_error), `paid-notify-${ctx.ref}-${status}`);
  return status;
}

/** Send, retry what is safe to retry, and end in exactly one outcome. */
async function deliver(d, ctx) {
  const { number, record, template } = ctx;
  const vars = buildVariables(record, ctx.orderId);
  for (const warning of vars.warnings) console.warn(`paid-notify: rid=${ctx.rid} ref=${ctx.ref} ${warning}`);
  let retries = 0;
  let timeouts = 0;
  let reauthed = false;
  for (;;) {
    ctx.attempts += 1;
    const result = await d.send({
      to: number, name: record.customer?.name || number, templateId: String(d.env[TEMPLATE_ENV[template]]).trim(),
      params: vars.values, names: VARIABLE_NAMES, language: 'id', timeoutMs: CALL_TIMEOUT_MS,
    }, { env: d.env });
    const stamp = { notify_attempts: ctx.attempts };
    if (result.ok) return finish(d, ctx, 'sent', { ...stamp, notify_message_id: result.id ?? null, notify_sent_at: new Date(d.now()).toISOString() });

    let wait;
    if (result.timeout) {
      // The message may have gone out. One more try, and after that it is left as unconfirmed rather than risk a second copy.
      timeouts += 1;
      if (timeouts >= 2) return finish(d, ctx, 'sent_unconfirmed', { ...stamp, notify_error: 'Qontak tidak menjawab dalam 8 detik, dua kali' });
      wait = d.retryDelays[0] ?? 0;
    } else if (result.status === 401 && !reauthed) {
      reauthed = true; // every call is signed afresh, so a second try covers a clock that was a moment off
      wait = 0;
    } else if (!result.status || result.status >= 500 || result.status === 429) {
      if (retries >= d.retryDelays.length) return finish(d, ctx, 'failed', { ...stamp, notify_error: `masih gagal setelah ${retries} kali coba ulang: ${shortReason(result.error)}` });
      wait = d.retryDelays[retries];
      retries += 1;
    } else {
      return finish(d, ctx, 'failed', { ...stamp, notify_error: `HTTP ${result.status}: ${shortReason(result.error)}` });
    }
    if (wait) {
      await patchWhile(d, ctx.ref, ['sending'], { notify_status: 'retrying', notify_next_at: d.now() + wait, notify_attempts: ctx.attempts });
      await d.sleep(wait);
      await patchWhile(d, ctx.ref, ['retrying'], { notify_status: 'sending', notify_next_at: null });
    }
  }
}

/**
 * Send the payment-received template for `ref`, once. Never throws; resolves the outcome.
 * @returns {Promise<{status: string|null, skipped?: string}>}
 */
export async function notifyPaid(ref, options = {}) {
  const d = { ...defaults(), ...options };
  const ctx = { ref, rid: newId(), t0: d.now(), attempts: 0, template: null, orderId: null, mask: '…' };
  try {
    const record = await d.read(key(ref));
    if (!record || record.status !== 'PAID') return { status: null, skipped: 'not_paid' };                    // N2, N4
    if (record.notify_status) return { status: record.notify_status, skipped: 'already' };                    // N3 (fast path)
    const cfg = notifyConfig(d.env);
    const number = waNumber(record.customer?.phone);
    ctx.mask = lastFour(number ?? record.customer?.phone);
    ctx.orderId = record.order_id || ref;
    const picked = pickTemplate(record.paid_at ?? d.now(), d.env);
    ctx.template = picked.template;
    const base = { notify_template: picked.template, ship_promise: record.ship_promise ?? picked.ship_promise };

    if (!cfg.enabled && !(number && cfg.testNumbers.has(number))) {                                           // N1
      if (await claim(d, ref, 'disabled', base)) await bump(d, 'skipped');
      return { status: 'disabled' };
    }
    if (!number) {                                                                                            // N5
      if (!(await claim(d, ref, 'skipped_invalid_phone', { ...base, notify_error: 'nomor HP tidak valid' }))) return { status: null, skipped: 'already' };
      await bump(d, 'skipped');
      console.log(`paid-notify: rid=${ctx.rid} ref=${ref} order=${ctx.orderId} template=${picked.template} result=skipped_invalid_phone to=${ctx.mask}`);
      await tell(d, alertText('skipped_invalid_phone', ref, ctx.orderId, 'nomor HP tidak valid'), `paid-notify-${ref}-skipped_invalid_phone`);
      return { status: 'skipped_invalid_phone' };
    }
    const gap = configGap(picked.template, d.env);                                                            // N7
    if (gap) {
      if (!(await claim(d, ref, 'failed_config', { ...base, notify_error: gap }))) return { status: null, skipped: 'already' };
      await bump(d, 'failed');
      console.log(`paid-notify: rid=${ctx.rid} ref=${ref} order=${ctx.orderId} template=${picked.template} result=failed_config`);
      await tell(d, alertText('failed_config', ref, ctx.orderId, gap), `paid-notify-${ref}-failed_config`);
      return { status: 'failed_config' };
    }
    if (!(await claim(d, ref, 'sending', base))) return { status: null, skipped: 'already' };                 // N3
    await track(d, ref, true);
    inFlight.add(ref);
    try {
      const status = await deliver(d, { ...ctx, number, record: { ...record, ship_promise: base.ship_promise }, template: picked.template });
      return { status };
    } finally { inFlight.delete(ref); }
  } catch (error) {
    console.error(`paid-notify: rid=${ctx.rid} ref=${ref} - ${error.message}`);
    return { status: null, skipped: 'error' };
  }
}

/**
 * Housekeeping for the sweeper: a send that has said "sending" for ten minutes was cut off mid-way (a restart),
 * so it may or may not have gone out and is closed as unconfirmed; a retry whose time has come and whose process
 * is gone is picked up again.
 */
export async function resumeNotifications(options = {}) {
  const d = { ...defaults(), ...options };
  const active = await d.read(ACTIVE);
  const out = { unconfirmed: 0, resumed: 0 };
  for (const ref of active?.refs ?? []) {
    const record = await d.read(key(ref)).catch(() => null);
    if (!record || inFlight.has(ref)) continue;
    const idle = d.now() - (record.notify_updated_at ?? 0);
    if (record.notify_status === 'sending' && idle > STUCK_MS) {
      const ctx = { ref, rid: newId(), t0: d.now(), attempts: record.notify_attempts ?? 0, template: record.notify_template, orderId: record.order_id || ref, mask: lastFour(record.customer?.phone) };
      await finish(d, ctx, 'sent_unconfirmed', { notify_error: 'proses terputus saat mengirim; tidak diketahui apakah pesan sampai' });
      out.unconfirmed += 1;
    } else if (record.notify_status === 'retrying' && (record.notify_next_at ?? 0) <= d.now()) {
      if (!(await patchWhile(d, ref, ['retrying'], { notify_status: 'sending', notify_next_at: null }))) continue;
      const number = waNumber(record.customer?.phone);
      const ctx = { ref, rid: newId(), t0: d.now(), attempts: record.notify_attempts ?? 0, template: record.notify_template, orderId: record.order_id || ref, mask: lastFour(number), number, record };
      inFlight.add(ref);
      try { await deliver(d, ctx); out.resumed += 1; } finally { inFlight.delete(ref); }
    } else if (!['sending', 'retrying'].includes(record.notify_status)) {
      await track(d, ref, false);
    }
  }
  return out;
}

/** One line to the team each evening: sent, failed, skipped. Sent once a day, only when something happened. */
export async function dailySummary(options = {}) {
  const d = { ...defaults(), ...options };
  const local = new Date(d.now() + 8 * 3_600_000);
  if (local.getUTCHours() < 20) return false;
  const day = wita(d.now());
  const stats = await d.read(`paid-notify-stats/${day}`);
  const total = (stats?.sent ?? 0) + (stats?.failed ?? 0) + (stats?.skipped ?? 0) + (stats?.unconfirmed ?? 0);
  if (!stats || stats.summary_sent || !total) return false;
  await d.update(`paid-notify-stats/${day}`, (doc) => ({ ...doc, summary_sent: true }), null);
  await tell(d, `📨 Template pembayaran hari ini (${day}): terkirim ${stats.sent ?? 0}, gagal ${stats.failed ?? 0}, dilewati ${stats.skipped ?? 0}, tidak terkonfirmasi ${stats.unconfirmed ?? 0}.`, `paid-notify-summary-${day}`);
  return true;
}

/**
 * What would be sent for a payment, without sending anything: the template, the masked number, the four
 * values and what (if anything) would stop it. For the internal preview endpoint.
 */
export async function previewNotify(ref, options = {}) {
  const d = { ...defaults(), ...options };
  const record = await d.read(key(ref));
  if (!record) return { found: false };
  const cfg = notifyConfig(d.env);
  const number = waNumber(record.customer?.phone);
  const picked = pickTemplate(record.paid_at ?? d.now(), d.env);
  const vars = buildVariables(record, record.order_id || record.ref);
  const blockers = [];
  if (record.status !== 'PAID') blockers.push(`pembayaran belum PAID (${record.status})`);
  if (record.notify_status) blockers.push(`sudah ada hasil kirim: ${record.notify_status}`);
  if (!cfg.enabled && !(number && cfg.testNumbers.has(number))) blockers.push('PAID_NOTIFY_ENABLED belum true dan nomor ini bukan nomor uji');
  if (!number) blockers.push('nomor HP tidak valid');
  const gap = configGap(picked.template, d.env);
  if (gap) blockers.push(gap);
  const s = shipSettings(d.env);
  return {
    found: true, ref: record.ref, status: record.status, order_id: record.order_id ?? null,
    template: picked.template, ship_promise: record.ship_promise ?? picked.ship_promise,
    paid_at_used: record.paid_at ?? 'sekarang (belum lunas; hanya contoh)',
    to_number: number ? `${number.slice(0, 3)}…${number.slice(-4)}` : null,
    variables: Object.fromEntries(vars.values.map((v, i) => [String(i + 1), v])), warnings: vars.warnings,
    notify_status: record.notify_status ?? null, would_send: blockers.length === 0, blockers,
    settings: { enabled: cfg.enabled, cutoff_minutes_wita: s.cutoffMs / 60_000, ship_days: [...s.days].sort(), holidays: [...s.holidays].sort() },
  };
}
