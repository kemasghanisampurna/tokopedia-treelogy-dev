import { listDocs, readDoc, updateDoc } from '../store/index.js';
import { findOrderExact, describeOrder, isChangeable } from '../order-status.js';
import { flushOutbox, sha, DAY } from './request-core.js';
import { resumeNotifications, dailySummary } from '../payments/paid-notify.js';

/**
 * Closing what the team has finished, without the team having to say so.
 *
 * The team works from Telegram and has no screen to mark a request done, so a request closes itself:
 * a change request when its order leaves "to ship" (the parcel went, or the order ended), a ticket after
 * 14 days without activity. Messages Telegram refused are retried here as well. Runs at most every ten
 * minutes per process, after the answer has gone out, and never throws.
 */

const EVERY_MS = 10 * 60_000;
const TICKET_IDLE_MS = 14 * DAY;
let lastRun = 0;

export async function sweepRequests({ now = Date.now(), orders, notify } = {}) {
  const closed = { changes: 0, tickets: 0, resent: 0 };
  const iso = new Date(now).toISOString();
  const stubDeps = { now: () => now, stored: async () => null, configured: () => false, track: async () => ({}) };

  for (const { key } of await listDocs('change-requests/').catch(() => [])) {
    const r = await readDoc(key).catch(() => null);
    if (!r || r.status !== 'open') continue;
    const order = await findOrderExact(r.order_id, orders).catch(() => null);
    if (!order) continue;
    const d = await describeOrder(order, stubDeps);
    if (isChangeable(d.status.stage)) continue;
    await updateDoc(key, (cur) => (cur && cur.status === 'open' ? { ...cur, status: 'done', updated_at: iso, history: [...(cur.history ?? []), { at: iso, by: 'auto', change: `order pindah ke ${d.status.stage}` }] } : cur), null);
    await updateDoc(`change-requests-open/${sha(`${String(r.order_id).toLowerCase()}|${r.type}`)}`, (cur) => (cur?.id === r.id ? { ...cur, open: false } : cur), null);
    closed.changes += 1;
  }

  for (const { key } of await listDocs('support-tickets/').catch(() => [])) {
    const t = await readDoc(key).catch(() => null);
    if (!t || !['waiting_photo', 'open', 'in_progress'].includes(t.status) || now - Date.parse(t.updated_at) <= TICKET_IDLE_MS) continue;
    await updateDoc(key, (cur) => (cur && ['waiting_photo', 'open', 'in_progress'].includes(cur.status) ? { ...cur, status: 'resolved', updated_at: iso, history: [...(cur.history ?? []), { at: iso, by: 'auto', change: '14 hari tanpa aktivitas' }] } : cur), null);
    const contactKey = t.order_id || `contact:${sha(`${(t.contact?.name ?? '').toLowerCase()}|${t.contact?.order_date ?? ''}|${(t.contact?.channel ?? '').toLowerCase()}`)}`;
    await updateDoc(`support-tickets-open/${sha(`${String(contactKey).toLowerCase()}|${t.category}`)}`, (cur) => (cur?.id === t.id ? { ...cur, open: false } : cur), null);
    closed.tickets += 1;
  }

  closed.resent = await flushOutbox({ notify, now });
  // The payment-received WhatsApp: close a send cut off by a restart, pick up a retry nobody is waiting on, and the evening summary.
  await resumeNotifications({ now: () => now, notify }).catch((error) => console.warn(`paid-notify: sapuan - ${error.message}`));
  await dailySummary({ now: () => now, notify }).catch(() => {});
  return closed;
}

/** Called after an answer; throttled, silent in tests, never awaited by the caller. */
export function sweepSoon(options = {}) {
  if (process.env.NODE_TEST_CONTEXT && !options.force) return;
  const now = Date.now();
  if (now - lastRun < EVERY_MS) return;
  lastRun = now;
  sweepRequests({ ...options, now }).then((out) => {
    if (out.changes || out.tickets || out.resent) console.log(`agent-requests: ditutup ${out.changes} perubahan, ${out.tickets} tiket; ${out.resent} notifikasi terkirim ulang`);
  }).catch((error) => console.warn(`agent-requests: sapuan gagal - ${error.message}`));
}
