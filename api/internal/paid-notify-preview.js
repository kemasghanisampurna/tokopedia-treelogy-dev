import { readRawBody, safeEqual } from '../../src/webhooks/verify.js';
import { previewNotify } from '../../src/payments/paid-notify.js';

/**
 * POST /api/internal/paid-notify/preview   { "ref": "TLG-..." }
 *
 * For the people who run the server, not for the AI agent: says which WhatsApp template a payment would get,
 * the four values that would fill it and what (if anything) would stop the send, and sends NOTHING.
 * Its own key, INTERNAL_API_KEY, in `x-api-key` - the AI agent's PAYMENT_API_KEY does not open it. The number
 * is shown masked, and the key is never echoed.
 */
export default async function handler(req, res, deps = {}) {
  const reply = (status, body) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  };
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return reply(405, { ok: false, error: 'POST saja' }); }
  const expected = process.env.INTERNAL_API_KEY ?? '';
  if (expected.length < 16) return reply(503, { ok: false, error: 'INTERNAL_API_KEY belum diisi di server' });
  if (!safeEqual(req.headers['x-api-key'], expected)) return reply(401, { ok: false, error: 'kunci salah' });

  let body;
  try { body = JSON.parse((await readRawBody(req, 4 * 1024)) || '{}'); } catch { return reply(400, { ok: false, error: 'JSON tidak terbaca' }); }
  const ref = String(body?.ref ?? '').trim();
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(ref)) return reply(400, { ok: false, error: 'ref wajib diisi (mis. TLG-...)' });
  const preview = await previewNotify(ref, deps.preview ?? {});
  if (!preview.found) return reply(404, { ok: false, error: 'pembayaran tidak ditemukan' });
  return reply(200, { ok: true, ...preview });
}
