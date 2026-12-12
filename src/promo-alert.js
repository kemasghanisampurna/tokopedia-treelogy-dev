import { updateDoc } from './store/index.js';
import { PROMO, PROMO_DOC } from './promo.js';
import { sendTemplate, qontakConfigured, waNumber } from './qontak.js';

/**
 * "Half of the 12.12 quota is sold" - told once, by WhatsApp, to the people who watch it.
 *
 * Fired from the same place that counts the quota (noteCapsOrders), from the count in the
 * promo record - the one the banner shows - so the message and the banner never disagree.
 * Sent once per person: the record keeps who was told, and a failed send is retried a few
 * minutes later rather than lost or repeated.
 *
 * Env: PROMO_ALERT_RECIPIENTS="Sacha:+62 811-3801-014;Name:0852..." (the name only labels the contact in Qontak),
 *      PROMO_ALERT_TEMPLATE_ID = the approved template "promo_quota_halfway", plus the
 *      Qontak keys (src/qontak.js). Missing any of them, nothing is sent and nothing is
 *      marked, so it fires as soon as they are in.
 */

export const HALF_AT = Math.ceil(PROMO.caps.quota / 2);
const RETRY_MS = 5 * 60 * 1000;
const LOCK_MS = 2 * 60 * 1000;

export function recipientsFrom(raw) {
  return String(raw ?? '').split(';').map((entry) => {
    const cut = entry.indexOf(':');
    const name = (cut < 0 ? '' : entry.slice(0, cut)).trim();
    const number = waNumber(cut < 0 ? entry : entry.slice(cut + 1));
    return number ? { name: name || 'there', number } : null;
  }).filter(Boolean);
}

export async function maybeAlertHalfway(doc, units, { now = Date.now(), env = process.env, send = sendTemplate } = {}) {
  if (units < HALF_AT || doc?.endedAt) return null;
  const templateId = env.PROMO_ALERT_TEMPLATE_ID;
  const people = recipientsFrom(env.PROMO_ALERT_RECIPIENTS);
  if (!templateId || !people.length || !qontakConfigured(env)) return null;

  // Claim the work inside the record, so two ticks or two servers cannot both send.
  let todo = [];
  await updateDoc(PROMO_DOC, (cur) => {
    const d = cur ?? {};
    const half = d.alerts?.half ?? {};
    todo = people.filter((p) => !half.sent?.[p.number]);
    if (!todo.length || (half.lockUntil ?? 0) > now) { todo = []; return d; }
    return { ...d, alerts: { ...(d.alerts ?? {}), half: { ...half, reachedAt: half.reachedAt ?? Math.floor(now / 1000), lockUntil: now + LOCK_MS } } };
  }, {});
  if (!todo.length) return null;

  const results = await Promise.all(todo.map(async (p) => ({
    p,
    // The template has no variables: its text is fixed (925 of 1,850), so nothing is filled in.
    r: await send({ to: p.number, name: p.name, templateId, params: [], language: 'en_US' }, { env }),
  })));

  const failed = results.some(({ r }) => !r.ok);
  await updateDoc(PROMO_DOC, (cur) => {
    const d = cur ?? {};
    const half = { ...(d.alerts?.half ?? {}) };
    half.sent = { ...(half.sent ?? {}) };
    half.errors = { ...(half.errors ?? {}) };
    for (const { p, r } of results) {
      if (r.ok) { half.sent[p.number] = { at: Math.floor(now / 1000), id: r.id ?? null }; delete half.errors[p.number]; } else half.errors[p.number] = r.error ?? 'failed';
    }
    half.lockUntil = failed ? now + RETRY_MS : 0;
    return { ...d, alerts: { ...(d.alerts ?? {}), half } };
  }, {});
  for (const { p, r } of results) {
    console.log(`promo: kuota setengah -> ${p.name} ${r.ok ? 'terkirim' : `GAGAL (${r.error})`}`);
  }
  return results;
}
