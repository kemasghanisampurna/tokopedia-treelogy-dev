import crypto from 'node:crypto';
import { withDeadline, DeadlineError } from './deadline.js';
import { checkApiKey } from './payments/api-key.js';
import { readRawBody } from './webhooks/verify.js';

/**
 * The one way every endpoint the WhatsApp bot calls answers.
 *
 * Whatever goes wrong, the bot gets the same shape (request_id, error_code, retryable, next_step,
 * customer_message) and a 200, so Qontak's action never reads a failure as "the tool broke" and
 * the bot is never left to improvise. `customer_message` is written here, once, and is safe to
 * say; `next_step` tells the model what to do. Only auth, method and server misconfiguration keep
 * their honest 401/405/503, because those are not something a buyer's chat can fix.
 *
 * Every call gets a budget under Qontak's own patience (src/deadline.js), a request id that is
 * also in the log line for the call, and a place in a small streak counter that raises one alert
 * when upstreams fail three times running.
 */

export const BUDGET_MS = 8_000;

const HANDOFF = 'Kalau tetap gagal, serahkan ke tim lewat human_handover dengan pesan netral. Jangan menyebut kendala teknis, jangan meminta bukti transfer, jangan menyuruh checkout di tempat lain.';
// The bot cannot message first, so nothing here promises to come back: the buyer is asked to say so if nothing has arrived.
const WAIT = 'Pesanannya masih kami bantu lanjutkan, Kak. Kalau belum ada kabar, boleh kabari kami lagi di chat ini ya.';

/** error_code -> what to tell the buyer and what the bot should do. */
export const FAILURES = {
  bad_request: { retryable: false, customer_message: 'Boleh dikonfirmasi lagi datanya, Kak?', next_step: 'Data yang dikirim kurang atau salah (lihat "error"). Lengkapi dari percakapan lalu panggil sekali lagi. Kalau datanya memang belum ada, tanyakan ke pelanggan.' },
  address_rejected: { retryable: false, customer_message: 'Boleh dicek lagi provinsi dan kode posnya, Kak?', next_step: 'Minta pelanggan memastikan kota, provinsi, dan kode pos, lalu hitung ulang. Jangan menebak ongkir.' },
  out_of_stock: { retryable: false, customer_message: 'Mohon maaf Kak, stok produk itu sedang tidak mencukupi. Mau dipilihkan varian atau jumlah lain?', next_step: 'Tawarkan jumlah atau varian lain. Jangan membuat link pembayaran untuk jumlah ini.' },
  product_unavailable: { retryable: false, customer_message: 'Mohon maaf Kak, produk itu sedang tidak bisa dipesan. Mau dipilihkan yang lain?', next_step: 'Tawarkan produk lain dari katalog. Jangan membuat link pembayaran untuk produk ini.' },
  order_rejected: { retryable: false, customer_message: 'Boleh kami cek ulang pesanannya sebentar ya, Kak?', next_step: `Baca "error" untuk alasannya dan perbaiki datanya bila bisa. Kalau tidak bisa, ${HANDOFF.charAt(0).toLowerCase()}${HANDOFF.slice(1)}` },
  not_found: { retryable: false, customer_message: 'Boleh dicek lagi kodenya, Kak?', next_step: 'Pastikan kode (ref) persis seperti yang diberikan saat link dibuat, lalu panggil lagi. Jangan mengarang status.' },
  payment_rejected: { retryable: false, customer_message: 'Boleh kami bantu lanjutkan pembayarannya lewat tim ya, Kak?', next_step: `Jangan mencoba lagi dengan data yang sama. ${HANDOFF}` },
  idempotency_conflict: { retryable: false, customer_message: 'Boleh kami pastikan dulu pesanannya ya, Kak?', next_step: 'idempotency_key itu sudah dipakai untuk pesanan yang isinya berbeda. Buat key baru hanya bila isi pesanannya memang berubah.' },
  needs_handover: { retryable: false, customer_message: 'Baik Kak, kami teruskan ke tim kami ya. Tim kami akan menghubungi Kakak lewat chat ini.', next_step: 'Panggil human_handover sekarang dengan pesan netral: apa yang diminta pelanggan, kode pesanan bila ada, dan request_id ini. Jangan mencoba lagi dan jangan menyebut kendala teknis.' },
  in_progress: { retryable: true, customer_message: WAIT, next_step: 'Permintaan yang sama masih diproses. Panggil lagi beberapa detik kemudian dengan idempotency_key yang sama; itu tidak akan membuat link ganda.' },
  upstream_unavailable: { retryable: true, customer_message: WAIT, next_step: `Coba panggil sekali lagi (pakai idempotency_key yang sama bila ada). ${HANDOFF}` },
  timeout: { retryable: true, customer_message: WAIT, next_step: `Coba panggil sekali lagi (pakai idempotency_key yang sama bila ada). ${HANDOFF}` },
  internal_error: { retryable: true, customer_message: WAIT, next_step: `Coba panggil sekali lagi. ${HANDOFF}` },
};

/** A failure a handler raises on purpose. */
export class AgentFailure extends Error {
  /** `override` may replace the stock `customer_message` / `next_step` when the situation has a better sentence. */
  constructor(code, detail = '', override = {}) {
    super(detail || code);
    this.name = 'AgentFailure';
    this.code = code;
    this.detail = detail;
    this.override = override;
  }
}

/**
 * The failure answer in the second shape (order-change-request, support-ticket): the same facts, spelled
 * with `result` and one of three closed `next_step` words, so the bot has nothing to interpret.
 */
function v2Failure(code, f, detail) {
  const asking = code === 'bad_request' || code === 'not_found';
  return {
    ok: false,
    result: code === 'bad_request' ? 'needs_info' : code === 'not_found' ? 'not_found' : 'failed',
    error_code: code === 'bad_request' ? 'invalid_input' : code,
    retryable: f.retryable,
    customer_message: f.customer_message,
    next_step: asking ? 'ASK_CUSTOMER' : 'SEND_MESSAGE_THEN_HANDOVER',
    data: {},
    error: detail || f.customer_message,
  };
}

/** Which failures say something is wrong upstream, as opposed to the buyer's own input. */
const UPSTREAM = new Set(['upstream_unavailable', 'timeout', 'internal_error']);

/** Failures whose next step is "hand the chat to a person": the team is told, with the request id to look up. */
const HANDOVER = new Set(['needs_handover', 'payment_rejected', 'order_rejected']);

/** Any error a handler can throw, as one of the codes above. @returns {{code: string, detail: string}} */
export function classify(error) {
  if (error instanceof AgentFailure) return { code: error.code, detail: error.detail };
  const message = String(error?.message ?? '');
  if (error?.name === 'BasketError') {
    if (error.status !== 422) return { code: 'bad_request', detail: message };
    if (/stok/i.test(message)) return { code: 'out_of_stock', detail: message };
    if (/alamat|ongkir|layanan pengiriman|rate_handle/i.test(message)) return { code: 'address_rejected', detail: message };
    if (/tidak ditemukan|tidak dijual|tidak punya harga/i.test(message)) return { code: 'product_unavailable', detail: message };
    return { code: 'order_rejected', detail: message };
  }
  if (error?.name === 'LookupError') return { code: 'bad_request', detail: message };
  if (error?.timeout || error instanceof DeadlineError) return { code: 'timeout', detail: '' };
  if (error?.name === 'XenditError') {
    const refused = error.status >= 400 && error.status < 500 && error.status !== 429;
    return { code: refused ? 'payment_rejected' : 'upstream_unavailable', detail: refused ? message : '' };
  }
  if (['ShopifyError', 'KlikResiError', 'TimeoutError'].includes(error?.name)) return { code: 'upstream_unavailable', detail: '' };
  return { code: 'internal_error', detail: '' };
}

// --- alert on a spell of upstream failures ------------------------------------------------------

const SPELL_MS = 10 * 60_000;
const ALERT_AFTER = 3;
const state = { recent: [], alertedAt: 0 };

export function resetOutcomes() { state.recent = []; state.alertedAt = 0; }
export const outcomeStreak = () => state.recent.length;

const testing = () => Boolean(process.env.NODE_TEST_CONTEXT);

async function sendAlert(text, key = 'agent-api-streak') {
  if (testing()) return;
  try {
    const { sendTelegram } = await import('./notify/telegram.js');
    await sendTelegram(text, { key });
  } catch (error) {
    console.warn(`agent-api: alert tidak terkirim - ${error.message}`);
  }
}

function recordOutcome({ ok, code, simulated, endpoint, request_id }, alert) {
  if (simulated) return;
  if (ok) { state.recent = []; return; }
  if (!UPSTREAM.has(code)) return;
  const now = Date.now();
  state.recent = [...state.recent.filter((t) => now - t < SPELL_MS), now];
  if (state.recent.length >= ALERT_AFTER && now - state.alertedAt > 30 * 60_000) {
    state.alertedAt = now;
    alert(`⚠️ Agent API: ${state.recent.length} kegagalan upstream berturut-turut (terakhir ${endpoint} · ${code} · ${request_id}). Cari di log: journalctl -u treelogy | grep ${request_id}`);
  }
}

// --- one request ----------------------------------------------------------------------------------

/** Keys and tokens that a vendor's error text might carry, kept out of the log. */
const scrub = (text) => String(text ?? '').replace(/(shp(?:at|ca|pa)_|xnd_(?:development|production)_|Bearer\s+)[A-Za-z0-9_-]+/g, '$1***');

const newRequestId = () => `rq_${crypto.randomBytes(4).toString('hex')}`;

/** For the failure test mode: raise whatever was asked for, from inside the request. */
async function simulate(what, budgetMs) {
  if (what === 'slow') { await new Promise((resolve) => setTimeout(resolve, budgetMs + 2_000)); return; }
  if (what === 'crash') throw new Error('simulated crash');
  if (Object.hasOwn(FAILURES, what)) throw Object.assign(new AgentFailure(what, 'simulated'), { simulated: true });
}

/**
 * @param {{
 *   req, res, endpoint: string, methods: string[], deps?: object, shape?: 'v1'|'v2', maxBody?: number, budgetMs?: number,
 *   log?: (line: object) => void, alert?: (text: string) => void,
 *   run: (ctx: {req, url: URL, deps: object, requestId: string, json: () => Promise<any>, note: (fields: object) => void}) => Promise<{status?: number, body: object}>
 * }} options
 */
export async function serveAgent({ req, res, endpoint, methods, deps = {}, shape = 'v1', maxBody = 64 * 1024, budgetMs = deps.budgetMs ?? BUDGET_MS, log = (line) => console.log(`agent-api ${JSON.stringify(line)}`), alert = sendAlert, run }) {
  const requestId = newRequestId();
  const started = Date.now();
  const logFields = {};
  let simulated = false;

  const send = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Request-Id', requestId);
    res.end(JSON.stringify({ ...body, request_id: requestId, ...(simulated ? { simulated: true } : {}) }));
  };
  const finish = (status, body, extra = {}) => {
    const line = { request_id: requestId, endpoint, method: req.method, http: status, ok: body.ok === true, ms: Date.now() - started, ...logFields, ...extra };
    log(line);
    recordOutcome({ ok: line.ok, code: line.error_code, simulated, endpoint, request_id: requestId }, alert);
  };
  const reject = (status, code, error) => { send(status, { ok: false, error_code: code, error }); finish(status, { ok: false }, { error_code: code }); };

  const denied = checkApiKey(req);
  if (denied) return reject(denied.status, denied.status === 401 ? 'unauthorized' : 'not_configured', denied.error);
  if (!methods.includes(req.method)) { res.setHeader('Allow', methods.join(', ')); return reject(405, 'method_not_allowed', 'method_not_allowed'); }

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const forced = String(req.headers['x-agent-test-fail'] ?? '').trim();
  if (forced && (forced === 'slow' || forced === 'crash' || Object.hasOwn(FAILURES, forced))) simulated = true;

  const ctx = {
    req, url, deps, requestId,
    json: async () => {
      const text = await readRawBody(req, maxBody).catch(() => { throw new AgentFailure('bad_request', 'body terlalu besar'); });
      if (!text.trim()) return {};
      try { return JSON.parse(text); } catch { throw new AgentFailure('bad_request', 'body harus JSON yang valid'); }
    },
    note: (fields) => Object.assign(logFields, fields),
  };

  let timer;
  try {
    const work = withDeadline(budgetMs, async () => {
      if (simulated) await simulate(forced, budgetMs);
      return run(ctx);
    });
    const guard = new Promise((_, reject2) => { timer = setTimeout(() => reject2(new DeadlineError()), budgetMs + 150); });
    const out = await Promise.race([work, guard]);
    const status = out.status ?? 200;
    send(status, out.body);
    finish(status, out.body, out.body?.ok === false ? { error_code: out.body.error_code } : {});
  } catch (error) {
    const { code, detail } = classify(error);
    const f = { ...FAILURES[code], ...(error instanceof AgentFailure ? error.override : {}) };
    if (HANDOVER.has(code) && !simulated) {
      alert(`🙋 Agent API: bot diminta serahkan chat ke tim (${code}) · ${endpoint} · ${requestId}${detail ? ` · ${scrub(detail).slice(0, 160).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}` : ''}\nCari di log: journalctl -u treelogy | grep ${requestId}`, `agent-handover-${requestId}`);
    }
    if (code === 'internal_error') console.error(`agent-api: ${endpoint} ${requestId} - ${scrub(error?.stack ?? error?.message)}`);
    else if (UPSTREAM.has(code)) console.warn(`agent-api: ${endpoint} ${requestId} - ${code}: ${scrub(error?.message)}`);
    send(200, shape === 'v2'
      ? v2Failure(code, f, detail)
      : { ok: false, error_code: code, retryable: f.retryable, next_step: f.next_step, customer_message: f.customer_message, error: detail || f.customer_message });
    finish(200, { ok: false }, { error_code: code });
  } finally {
    clearTimeout(timer);
  }
}
