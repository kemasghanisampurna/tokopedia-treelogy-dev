import { readEnv } from '../env-file.js';
import { wibDate } from '../range.js';
import { fetchWithTimeout } from '../http.js';
import { ENV_PATH, ENV_LOCAL_PATH, publicBaseUrl } from '../config.js';

/**
 * Telling a person when something broke.
 *
 * Every other safety net here is silent: retries, the dashboard shows a red chip if
 * somebody happens to open it. None of that reaches anyone at 11pm when a platform starts
 * refusing requests. This does. It is deliberately narrow - failures and stock risk only,
 * never good news - because an alert channel that carries good news is one people mute.
 *
 * Nothing here may ever break the thing it is reporting on: every call swallows its own
 * errors, and an unconfigured bot is simply silence.
 */

export function loadTelegramConfig() {
  const file = readEnv(ENV_PATH);
  const local = readEnv(ENV_LOCAL_PATH);
  const get = (key) => process.env[key] ?? local[key] ?? file[key] ?? '';
  return {
    token: get('TELEGRAM_BOT') || get('TELEGRAM_BOT_TOKEN'),
    chatId: get('TELEGRAM_CHAT_ID'),
  };
}

export const isTelegramConfigured = (config = loadTelegramConfig()) => Boolean(config.token && config.chatId);

/** Telegram's HTML mode needs these three escaped and nothing else. */
export const escapeHtml = (text) => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const MAX_LENGTH = 3800; // Telegram caps a message at 4096; leave room for the footer.

/**
 * Same failure, same hour, one message.
 *
 * An outage makes every order in a run fail the same way, and a run repeats several
 * times an hour. Without this the phone buzzes eighty times about one problem. Keyed on
 * the message's own fingerprint so two different failures still both get through.
 */
const recentlySent = new Map();
const DEDUPE_MS = 60 * 60 * 1000;

function alreadySent(key, now = Date.now()) {
  for (const [k, at] of recentlySent) if (now - at > DEDUPE_MS) recentlySent.delete(k);
  if (recentlySent.has(key)) return true;
  recentlySent.set(key, now);
  return false;
}

export function resetDedupe() {
  recentlySent.clear();
}

/**
 * @param {string} html  message body, already escaped where it carries user data
 * The default sender carries a deadline, and it has to.
 *
 * This call sits at the very end of every job - after the summary is printed, after the
 * work is done - which made it the worst possible place for a request that can wait
 * forever. api.telegram.org accepting the connection and then answering nothing held a
 * timer job for 45 minutes at 0% CPU, every run, until systemd killed it: the work had
 * already finished, but the unit reported failure and the timer would not schedule the
 * next run.
 *
 * @param {{key?: string, fetchImpl?: typeof fetch}} options
 * @returns {Promise<{sent: boolean, reason?: string}>}
 */
export async function sendTelegram(html, { key = html, fetchImpl = fetchWithTimeout, config = loadTelegramConfig() } = {}) {
  // A test that did not inject its own sender is not asking to message a real chat.
  if (process.env.NODE_TEST_CONTEXT && fetchImpl === fetchWithTimeout) return { sent: false, reason: 'test' };
  if (!isTelegramConfigured(config)) return { sent: false, reason: 'belum dikonfigurasi' };
  if (alreadySent(key)) return { sent: false, reason: 'sudah dikirim dalam satu jam terakhir' };

  const text = html.length > MAX_LENGTH ? `${html.slice(0, MAX_LENGTH)}\n…(dipotong)` : html;
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: config.chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.ok) {
      console.warn(`telegram: gagal kirim - ${payload.description ?? response.status}`);
      // Never delivered, so it has not been said: the next run must be free to say it.
      recentlySent.delete(key);
      return { sent: false, reason: payload.description ?? `HTTP ${response.status}` };
    }
    return { sent: true };
  } catch (error) {
    console.warn(`telegram: tidak terjangkau - ${error.message}`);
    recentlySent.delete(key);
    return { sent: false, reason: error.message };
  }
}

/** Something broke before anything was even attempted - the run itself died. */
export async function notifyCrash({ source, error }, options = {}) {
  const html = [
    `<b>🛑 Proses berhenti</b> — ${escapeHtml(source)}`,
    `<code>${escapeHtml(String(error?.message ?? error).slice(0, 600))}</code>`,
  ].join('\n');
  return sendTelegram(html, { ...options, key: `crash|${source}|${String(error?.message ?? error).slice(0, 80)}` });
}

/**
 * The one thing worth a message about stock: what will run out before a reorder lands.
 *
 * Sent once a day after the forecast rebuilds, and only when there is something to say.
 * A SKU whose model never beat the seasonal naive is still listed - it is still running
 * out - but flagged, because "order 325" resting on an unreliable model deserves a
 * second look rather than a purchase order.
 */
export async function notifyStockRisk(forecast, options = {}) {
  const rows = (forecast?.rows ?? []).filter((r) => r.urgency === 'stockout' || r.urgency === 'critical');
  if (rows.length === 0) return { sent: false, reason: 'tidak ada yang kritis' };

  const lines = [`<b>📦 Stok akan habis sebelum pesanan tiba</b> — lead time ${forecast.policy.leadTimeDays} hari`];
  for (const r of rows.slice(0, 12)) {
    const s = r.stock ?? {};
    const a = r.accuracy?.[s.horizonUsed] ?? r.accuracy?.[30] ?? {};
    const shaky = a.beatsNaive === false ? ' ⚠︎ model tak lebih baik dari pola minggu lalu' : '';
    lines.push(
      `• <b>${escapeHtml(r.name)}</b> <code>${escapeHtml(r.sku)}</code>\n` +
      `  sisa ${r.onHand ?? '?'} — habis ${escapeHtml(s.stockoutDate ?? '?')} (${s.daysOfCover ?? '?'} hari)\n` +
      `  pesan <b>${s.reorderQty ?? '?'}</b>${shaky}`,
    );
  }
  if (rows.length > 12) lines.push(`…dan ${rows.length - 12} SKU lagi`);
  lines.push(`\n<a href="${publicBaseUrl()}/api/dashboard?view=forecast">Buka tab Prakiraan</a>`);

  // Keyed on the day and the SKUs, so the same set is not repeated within a day but a
  // newly critical product still gets through.
  // Keyed on the Jakarta day, not the UTC one: a "once a day" alert keyed on UTC resets
  // at 07:00 local, which is the middle of the working morning rather than the boundary
  // anybody thinks in.
  const key = `stock|${wibDate(Math.floor(Date.now() / 1000))}|${rows.map((r) => r.sku).sort().join(',')}`;
  return sendTelegram(lines.join('\n'), { ...options, key });
}

/** Nothing to close here today, but shell one-shots call it so the process can exit. */
export async function closeQuietly() {}
