import crypto from 'node:crypto';

/** The caller's `x-api-key` against PAYMENT_API_KEY, in constant time. A server without the key refuses everyone (503). */
export function checkApiKey(req) {
  const expected = process.env.PAYMENT_API_KEY ?? '';
  if (expected.length < 16) return { status: 503, error: 'PAYMENT_API_KEY belum diisi di server' };
  const digest = (v) => crypto.createHash('sha256').update(String(v ?? '')).digest();
  if (!crypto.timingSafeEqual(digest(req.headers['x-api-key']), digest(expected))) return { status: 401, error: 'unauthorized' };
  return null;
}
