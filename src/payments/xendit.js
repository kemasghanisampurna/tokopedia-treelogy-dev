import { fetchWithTimeout, TIMEOUTS } from '../http.js';
import { timeoutFor } from '../deadline.js';

/**
 * Xendit Invoice API, the one door to Xendit.
 *
 * The secret key lives in the server environment and nowhere else: it is never taken from
 * a request and never echoed in a response or a log. Xendit authenticates with HTTP Basic,
 * the secret key as the user and an empty password.
 */

const BASE = 'https://api.xendit.co';

export const xenditConfig = () => ({
  secretKey: process.env.XENDIT_SECRET_KEY ?? '',
  callbackToken: process.env.XENDIT_CALLBACK_TOKEN ?? '',
});

export class XenditError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.name = 'XenditError';
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = 'GET', body, secretKey, fetchImpl = fetchWithTimeout }) {
  let response;
  try {
    response = await fetchImpl(`${BASE}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${secretKey}:`).toString('base64')}`,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      timeout: timeoutFor(TIMEOUTS.api),
    });
  } catch (cause) {
    if (cause?.name === 'DeadlineError') throw cause;
    throw new XenditError(`Xendit tidak terjangkau: ${cause.message}`);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new XenditError(payload.message || `Xendit menolak (HTTP ${response.status})`, { status: response.status, code: payload.error_code ?? '' });
  }
  return payload;
}

/** @returns {Promise<{id: string, external_id: string, status: string, invoice_url: string, expiry_date?: string}>} */
export const createInvoice = (invoice, options) => request('/v2/invoices', { method: 'POST', body: invoice, ...options });

/** The invoice as Xendit holds it now - what a callback is checked against. */
export const getInvoice = (id, options) => request(`/v2/invoices/${encodeURIComponent(id)}`, options);
