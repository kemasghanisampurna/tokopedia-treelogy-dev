import crypto from 'node:crypto';

/**
 * Qontak (Mekari) WhatsApp, for messages the system sends by itself.
 *
 * Reached through the Mekari gateway, signed per request with HMAC (the same scheme the
 * old Jurnal client used): the Client ID names the app, the Client Secret signs
 * "date: <Date header>\n<METHOD> <path> HTTP/1.1". There is no access token to hold.
 *
 * WhatsApp only lets a business open a conversation with an approved TEMPLATE, so every
 * message here is a template id plus its numbered variables.
 */

const HOST = 'https://api.mekari.com';

export const qontakConfigured = (env = process.env) => Boolean(env.QONTAK_CLIENT_ID && env.QONTAK_CLIENT_SECRET && env.QONTAK_CHANNEL_INTEGRATION_ID);

export function signRequest({ method, path, date, clientId, clientSecret }) {
  const payload = `date: ${date}\n${method.toUpperCase()} ${path} HTTP/1.1`;
  const signature = crypto.createHmac('sha256', clientSecret).update(payload, 'utf8').digest('base64');
  return `hmac username="${clientId}", algorithm="hmac-sha256", headers="date request-line", signature="${signature}"`;
}

/** "0852-1786-2489", "+62 852..." or "62852..." -> "62852...". null when it is not a phone number. */
export function waNumber(raw) {
  const digits = String(raw ?? '').replace(/\D/g, '');
  const local = digits.startsWith('62') ? digits.slice(2) : digits.startsWith('0') ? digits.slice(1) : digits;
  return /^8\d{7,12}$/.test(local) ? `62${local}` : null;
}

/**
 * Sends one approved template. `params` fill {{1}}, {{2}}... in order.
 * Resolves {ok, status, id} and never throws, so a failed message cannot break the caller.
 */
// The direct-send endpoint wants the short code ("en", "id"), although the template itself is listed as en_US.
// `names` label the variables in Qontak's log (v1, v2... when not given); `timeoutMs` ends a call that never answers, and the
// answer then says so (`timeout: true`) because a message that timed out may still have been delivered.
export async function sendTemplate({ to, name, templateId, params = [], names = [], language = 'en', timeoutMs = 0 }, { env = process.env, fetchImpl = fetch, now = () => new Date() } = {}) {
  const number = waNumber(to);
  if (!number) return { ok: false, error: 'not a phone number' };
  if (!qontakConfigured(env)) return { ok: false, error: 'Qontak is not configured' };
  const path = '/qontak/chat/v1/broadcasts/whatsapp/direct';
  const date = now().toUTCString();
  try {
    const response = await fetchImpl(HOST + path, {
      method: 'POST',
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      headers: {
        Authorization: signRequest({ method: 'POST', path, date, clientId: env.QONTAK_CLIENT_ID, clientSecret: env.QONTAK_CLIENT_SECRET }),
        Date: date, Accept: 'application/json', 'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        to_name: name || number,
        to_number: number,
        message_template_id: templateId,
        channel_integration_id: env.QONTAK_CHANNEL_INTEGRATION_ID,
        language: { code: language },
        // An empty body list is required even for a template without variables.
        parameters: { body: params.map((value, i) => ({ key: String(i + 1), value: names[i] || `v${i + 1}`, value_text: String(value) })) },
      }),
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) return { ok: false, status: response.status, error: json?.error?.messages?.join('; ') ?? `HTTP ${response.status}` };
    return { ok: true, status: response.status, id: json?.data?.id ?? null };
  } catch (error) {
    return { ok: false, error: error.message, ...(error?.name === 'TimeoutError' || error?.name === 'AbortError' ? { timeout: true } : {}) };
  }
}
