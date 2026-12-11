import { readDoc, updateDoc } from './store/index.js';
import { PROMO, PROMO_DOC, setPromoEnded, setCapsUnits } from './promo.js';
import { planPromoNames, writePromoNames, tagPromoOrders, promoScopes, pollCapsOrders, flagPromoEnded, PAID } from './shopify/promo-names.js';
import { sendTelegram, escapeHtml } from './notify/telegram.js';
import { findProduct } from './master.js';
import { maybeAlertHalfway } from './promo-alert.js';

/**
 * Runs the 12.12 offer on its own clock, inside the web service.
 *
 *   once, soon after a deploy   a check: the Shopify scopes, the names it will change, a
 *                               report to Telegram, so a missing scope is found by day
 *   at 10 Dec 00:01 WITA        the variant names change, the offer's orders start being
 *                               tagged, and a report goes to Telegram
 *   while it runs               new offer orders are tagged "12.12 offer"
 *   while it runs               3 months units are counted toward the 1850 quota from the
 *                               order webhooks, with a poll behind them
 *   at 14 Dec 23:59 WITA, or    it ends by itself, whichever comes first, exactly as below
 *   when the quota is reached
 *   or a person ends it         both rollout themes drop every 12.12 element, the names go
 *                               back to exactly what they were, report
 *
 * Each step is recorded in promo/1212.json before the next is tried, so a restart at any
 * moment resumes rather than repeats. The warehouse needs none of this: it counts an
 * order by when it was placed (src/promo.js), whatever this runner is doing.
 */

const TICK_MS = 20_000;
const TAG_EVERY_MS = 2 * 60_000;
const MAX_TRIES = 5;
const RECHECK_MS = 10 * 60_000;
const CAPS_POLL_MS = 20_000;
const CAPS = PROMO.caps;
const SCHEDULE = 'jadwal 14 Des 23:59 WITA';

const fmtWita = (at) => new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Makassar', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(at * 1000)) + ' WITA';

function recipeLines() {
  return Object.entries(PROMO.recipes).map(([sku, recipe]) => {
    const p = findProduct(sku);
    const name = p ? `${p.name}${p.variant ? ` ${p.variant}` : ''}` : sku;
    return `• ${escapeHtml(name)}: ${Object.entries(recipe).map(([c, n]) => `${n}× ${c}`).join(' + ')}`;
  }).join('\n');
}

const changeLine = (c) => `${c.ok === false ? '❌' : c.ok ? '✅' : '•'} ${escapeHtml(c.handle)} ${escapeHtml(c.sku)} ${c.kind === 'label' ? '(label keranjang)' : ''}\n   "${escapeHtml(c.from)}" → "${escapeHtml(c.to)}"${c.idTo ? `\n   ID: "${escapeHtml(c.idFrom)}" → "${escapeHtml(c.idTo)}"` : ''}${c.error ? `\n   ${escapeHtml(c.error)}` : ''}`;

async function save(patch) {
  return updateDoc(PROMO_DOC, (current) => ({ ...(current ?? {}), ...patch(current ?? {}) }), {});
}

async function preflight(now) {
  let scopes = null;
  let missing = [];
  let app = null;
  let plan = [];
  const problems = [];
  try { ({ scopes, missing, app } = await promoScopes()); } catch (error) { problems.push(`scope: ${error.message}`); }
  try { plan = await planPromoNames(); } catch (error) { problems.push(`rencana nama: ${error.message}`); }
  const left = Math.max(0, PROMO.from - Math.floor(now / 1000));
  const html = [
    `<b>🗓 12.12 offer dijadwalkan</b>`,
    `Aktif ${fmtWita(PROMO.from)} (${Math.floor(left / 3600)} jam ${Math.floor((left % 3600) / 60)} menit lagi), pesanan Shopify saja. Berakhir ${fmtWita(PROMO.until)} atau saat kuota ${CAPS.quota} Capsules 3 months tercapai, mana yang lebih dulu.`,
    '',
    `<b>Breakdown stok selama 12.12</b>\n${recipeLines()}`,
    '',
    `<b>Nama variant yang akan diganti (${plan.length})</b>\n${plan.map(changeLine).join('\n') || '-'}`,
    '',
    `<b>Scope Shopify</b>${app ? ` (app ${escapeHtml(app.title)}, client id ${escapeHtml(app.clientId)})` : ''} ${scopes ? Object.entries(scopes).map(([s, ok]) => `${ok ? '✅' : '❌'} ${s}`).join('  ') : '?'}`,
    missing.length ? `⚠️ Tanpa ${missing.join(', ')} langkah 00:01 akan gagal sebagian - tambahkan scope di app Shopify sebelum 00:01. Dicek ulang tiap 10 menit.` : '',
    problems.length ? `⚠️ ${escapeHtml(problems.join('; '))}` : '',
  ].filter((l) => l !== '').join('\n');
  console.log(`promo: preflight - ${plan.length} perubahan nama, scope kurang: ${missing.join(', ') || 'tidak ada'}${problems.length ? `, masalah: ${problems.join('; ')}` : ''}`);
  await sendTelegram(html, { key: `promo-preflight-${PROMO.id}` });
  await save(() => ({ preflightAt: Math.floor(now / 1000), scopeCheckAt: Math.floor(now / 1000), scopes, missing, app }));
}

async function activate(doc, now) {
  // The plan is read and stored before anything is written, so the originals survive a
  // restart halfway through; a retry writes only what has not gone through.
  let plan = doc.plan;
  if (!plan) {
    plan = await planPromoNames();
    await save(() => ({ plan }));
  }
  const done = new Set((doc.results ?? []).filter((r) => r.ok).map((r) => `${r.kind}|${r.id}`));
  const todo = plan.filter((c) => !done.has(`${c.kind}|${c.id}`));
  const results = await writePromoNames(todo, { forward: true });
  const all = [...(doc.results ?? []).filter((r) => r.ok), ...results];
  let tagged = [];
  let tagError = null;
  try { tagged = await tagPromoOrders(); } catch (error) { tagError = error.message; }
  const failed = all.filter((r) => !r.ok);
  const tries = (doc.tries ?? 0) + 1;
  const finished = !failed.length || tries >= MAX_TRIES;
  await save((cur) => ({
    results: all, tries, lastTagAt: Math.floor(now / 1000),
    tagged: [...new Set([...(cur.tagged ?? []), ...tagged])],
    ...(finished ? { activatedAt: Math.floor(now / 1000) } : {}),
  }));
  if (!finished) {
    console.warn(`promo: aktivasi percobaan ${tries} - ${failed.length} gagal, dicoba lagi`);
    return;
  }
  const html = [
    `<b>🚀 12.12 is live now</b> (${fmtWita(Math.floor(now / 1000))})`,
    '',
    `<b>Nama variant Shopify</b> ${failed.length ? `- ${failed.length} gagal` : '- semua berhasil'}\n${all.map(changeLine).join('\n') || '-'}`,
    '',
    `<b>Breakdown stok aktif</b> (pesanan Shopify sejak ${fmtWita(PROMO.from)})\n${recipeLines()}`,
    '',
    tagError ? `❌ Tag "${PROMO.tag}" gagal: ${escapeHtml(tagError)}` : `🏷 Tag "${PROMO.tag}": ${tagged.length} pesanan${tagged.length ? ` (${escapeHtml(tagged.slice(0, 20).join(', '))})` : ''}, pesanan berikutnya ditandai tiap 2 menit.`,
  ].join('\n');
  await sendTelegram(html, { key: `promo-live-${PROMO.id}` });
}

async function tagNew(doc, now) {
  let tagged = [];
  try {
    tagged = await tagPromoOrders({ endedAt: doc.endedAt ?? null });
  } catch (error) {
    console.warn(`promo: tag gagal - ${error.message}`);
    await sendTelegram(`❌ 12.12: tag "${escapeHtml(PROMO.tag)}" gagal - ${escapeHtml(error.message)}`, { key: `promo-tag-fail-${error.message}` });
  }
  await save((cur) => ({ lastTagAt: Math.floor(now / 1000), tagged: [...new Set([...(cur.tagged ?? []), ...tagged])] }));
}

async function revert(doc, now) {
  // The pages stop showing the offer first (the flag both rollout themes read), then the
  // names go back, then the orders placed before the end are tagged. Every change that was
  // tried goes back, not only the ones that fully succeeded: a name can have changed while
  // its translation failed. What fails is tried again on the next tick, up to ten times;
  // the report goes out once.
  const flags = await flagPromoEnded({ skip: doc.flagged ?? [] });
  const flagged = [...new Set([...(doc.flagged ?? []), ...flags.done])];
  const done = new Set((doc.revertResults ?? []).filter((r) => r.ok).map((r) => `${r.kind}|${r.id}`));
  const todo = (doc.results ?? []).filter((r) => !done.has(`${r.kind}|${r.id}`));
  const again = await writePromoNames(todo, { forward: false });
  const results = [...(doc.revertResults ?? []).filter((r) => r.ok), ...again];
  let tagged = [];
  try { tagged = await tagPromoOrders({ endedAt: doc.endedAt }); } catch { /* the next tick tries again */ }
  const failed = results.filter((r) => !r.ok);
  const tries = (doc.revertTries ?? 0) + 1;
  const finished = (!failed.length && !flags.errors.length) || tries >= 10;
  const fresh = await save((cur) => ({
    revertResults: results, flagged, revertTries: tries,
    tagged: [...new Set([...(cur.tagged ?? []), ...tagged])],
    ...(finished ? { revertedAt: Math.floor(now / 1000) } : {}),
  }));
  if (!finished) {
    console.warn(`promo: pengembalian percobaan ${tries} - ${failed.length} nama, ${flags.errors.length} tema gagal, dicoba lagi`);
    return;
  }
  const units = unitsOf(fresh.caps);
  const html = [
    fresh.caps?.closedAt
      ? `<b>🔒 Kuota 12.12 tercapai - 12.12 selesai</b> (${fmtWita(doc.endedAt)})\nCapsules 3 months: ${units} unit dari kuota ${CAPS.quota}${units > CAPS.quota ? ` (lebih ${units - CAPS.quota} dari pesanan yang masuk bersamaan, tetap dapat offer)` : ''}.`
      : doc.endedBy === SCHEDULE
        ? `<b>⏰ Waktu 12.12 habis - 12.12 selesai</b> (${fmtWita(doc.endedAt)})\nCapsules 3 months terjual: ${units} dari kuota ${CAPS.quota}.`
        : `<b>🏁 12.12 offer diakhiri</b> ${escapeHtml(doc.endedBy ? `oleh ${doc.endedBy} ` : '')}(${fmtWita(doc.endedAt)})`,
    '',
    flags.errors.length ? `❌ Tema rollout: ${escapeHtml(flags.errors.join('; '))}` : '✅ PDP Capsules + Inside Out kembali normal di tema rollout A dan B',
    '',
    `<b>Nama variant dikembalikan</b> ${failed.length ? `- ${failed.length} gagal` : '- semua berhasil'}\n${results.map((r) => `${r.ok ? '✅' : '❌'} ${escapeHtml(r.handle)} ${escapeHtml(r.sku)}: "${escapeHtml(r.from)}"${r.idFrom ? ` / "${escapeHtml(r.idFrom)}"` : ''}${r.error ? ` - ${escapeHtml(r.error)}` : ''}`).join('\n') || '-'}`,
    '',
    `Pesanan baru kembali memakai breakdown stok normal. Total pesanan bertag "${escapeHtml(PROMO.tag)}": ${(fresh.tagged ?? []).length}.`,
  ].join('\n');
  await sendTelegram(html, { key: `promo-end-${PROMO.id}` });
}

/** While a scope is missing, look again every 10 minutes and say so once it is there. */
async function recheckScopes(doc, now) {
  let res;
  try { res = await promoScopes(); } catch (error) { console.warn(`promo: cek scope gagal - ${error.message}`); }
  await save(() => ({ scopeCheckAt: Math.floor(now / 1000), ...(res ? { scopes: res.scopes, missing: res.missing, app: res.app } : {}) }));
  if (res && !res.missing.length) {
    await sendTelegram(`✅ 12.12: scope Shopify sudah lengkap (${escapeHtml(res.app?.title ?? '')}). Ganti nama variant EN + ID siap jalan${Math.floor(now / 1000) < PROMO.from ? ` ${fmtWita(PROMO.from)}` : ''}.`, { key: `promo-scopes-ok-${PROMO.id}` });
  }
}

/** Changes that failed (a scope added late, a hiccup) are tried again every 10 minutes. */
async function retryFailed(doc, now) {
  const failed = (doc.results ?? []).filter((r) => !r.ok);
  const again = await writePromoNames(failed, { forward: true });
  const fixed = new Map(again.filter((r) => r.ok).map((r) => [`${r.kind}|${r.id}`, r]));
  const results = (doc.results ?? []).map((r) => fixed.get(`${r.kind}|${r.id}`) ?? r);
  await save(() => ({ results, retryAt: Math.floor(now / 1000) }));
  if (fixed.size) {
    const left = results.filter((r) => !r.ok).length;
    await sendTelegram(`🔁 12.12: ${fixed.size} perubahan nama variant berhasil dicoba ulang${left ? `, ${left} masih gagal` : ' - semua sudah berhasil'}.\n${[...fixed.values()].map(changeLine).join('\n')}`, { key: `promo-retry-${PROMO.id}-${left}` });
  }
}

/* ------------------------------------------------------------------ the 3 months quota */

const unitsOf = (caps) => Object.values(caps?.units ?? {}).reduce((n, u) => n + (Number(u) || 0), 0);

/**
 * Counts orders toward the quota: [{ id, at, updated, units }], each order by its id, so
 * the same order from a webhook, its retries and the poll is counted once, at its latest
 * version (`updated`, ms: an older version arriving late is ignored). The count that
 * reaches the quota ends the offer inside the same write; `onClose` then runs the end.
 */
export async function noteCapsOrders(list, { now = Date.now(), onClose = () => promoTick() } = {}) {
  const at = Math.floor(now / 1000);
  let closedNow = false;
  const doc = await updateDoc(PROMO_DOC, (cur) => {
    const d = cur ?? {};
    if (d.endedAt) return d;
    const caps = { ...(d.caps ?? {}), units: { ...(d.caps?.units ?? {}) }, seen: { ...(d.caps?.seen ?? {}) } };
    let changed = false;
    for (const o of list) {
      if (!o?.id || !(o.at >= PROMO.from) || o.at >= PROMO.until) continue;
      const updated = Number(o.updated) || 0;
      if (updated && updated < (caps.seen[o.id] ?? 0)) continue;
      const units = Math.max(0, Math.floor(Number(o.units) || 0));
      if (updated) caps.seen[o.id] = updated;
      if ((caps.units[o.id] ?? 0) === units) continue;
      if (!units && !(o.id in caps.units)) continue;
      caps.units[o.id] = units;
      changed = true;
    }
    if (!changed) return { ...d, caps };
    if (unitsOf(caps) < CAPS.quota) return { ...d, caps };
    closedNow = true;
    const end = Math.min(at, PROMO.until);
    return { ...d, caps: { ...caps, closedAt: end }, endedAt: end, endedBy: `kuota ${CAPS.quota} Capsules 3 months` };
  }, {});
  if (doc?.endedAt) setPromoEnded(doc.endedAt);
  setCapsUnits(unitsOf(doc?.caps));
  if (!closedNow) maybeAlertHalfway(doc, unitsOf(doc?.caps), { now }).catch((error) => console.warn(`promo: pesan setengah kuota - ${error.message}`));
  if (closedNow) Promise.resolve().then(onClose).catch((error) => console.warn(`promo: akhir kuota - ${error.message}`));
  return doc;
}

/** A Shopify order webhook body (REST shape), counted the moment it arrives paid. */
export async function noteWebhookOrder(body) {
  if (!Array.isArray(body?.line_items) || !body.created_at) return null;
  const at = Math.floor(Date.parse(body.created_at) / 1000);
  if (!(at >= PROMO.from)) return null;
  // Unpaid (pending, authorized) or cancelled: nothing yet; the paid version counts it.
  const units = body.cancelled_at || !PAID.has(String(body.financial_status ?? '').toLowerCase()) ? 0 : body.line_items
    .filter((l) => String(l.sku ?? '').trim() === CAPS.sku)
    .reduce((n, l) => n + (Number(l.current_quantity ?? l.quantity) || 0), 0);
  const id = body.admin_graphql_api_id || (body.id ? `gid://shopify/Order/${body.id}` : null);
  if (!id) return null;
  return noteCapsOrders([{ id, at, updated: Date.parse(body.updated_at) || 0, units }]);
}

/** The poll behind the webhook: every order changed since the last look. */
async function pollCaps(doc, now) {
  const since = new Date(((doc.caps?.polledAt ?? PROMO.from) - 120) * 1000).toISOString();
  const list = await pollCapsOrders({ since });
  await noteCapsOrders(list, { now });
  await save((cur) => ({ caps: { ...(cur.caps ?? {}), polledAt: Math.floor(now / 1000) } }));
}

let running = false;

/** One look at the clock and the record; does whatever is due. */
export async function promoTick(now = Date.now()) {
  if (running) return;
  running = true;
  try {
    let doc = (await readDoc(PROMO_DOC).catch(() => null)) ?? {};
    if (!doc.endedAt) doc = (await endIfDue(now)) ?? doc;
    setPromoEnded(doc.endedAt ?? null);
    setCapsUnits(unitsOf(doc.caps));
    const at = Math.floor(now / 1000);
    if (doc.endedAt) {
      // Also when it ended before activation finished (or before the start): the themes
      // must still drop the offer, and any name already written must go back.
      if (!doc.revertedAt) await revert(doc, now);
      return;
    }
    const due = (t) => !t || now - t * 1000 >= RECHECK_MS;
    if (at < PROMO.from) {
      if (!doc.preflightAt) await preflight(now);
      else if (doc.missing?.length && due(doc.scopeCheckAt)) await recheckScopes(doc, now);
      return;
    }
    if (!doc.activatedAt) { await activate(doc, now); return; }
    if (!doc.caps?.polledAt || now - doc.caps.polledAt * 1000 >= CAPS_POLL_MS) {
      await pollCaps(doc, now).catch((error) => console.warn(`promo: hitung kuota - ${error.message}`));
    }
    if (!doc.lastTagAt || now - doc.lastTagAt * 1000 >= TAG_EVERY_MS) await tagNew(doc, now);
    if ((doc.results ?? []).some((r) => !r.ok) && due(doc.retryAt ?? doc.activatedAt)) await retryFailed(doc, now);
  } catch (error) {
    console.warn(`promo: ${error.message}`);
  } finally {
    running = false;
  }
}

/**
 * Ends the offer at its scheduled last moment once the clock passes it, unless the quota
 * or a person ended it first. Only the record changes; the tick does the rest.
 */
export async function endIfDue(now = Date.now()) {
  if (Math.floor(now / 1000) < PROMO.until) return null;
  const doc = await save((cur) => (cur.endedAt ? {} : { endedAt: PROMO.until, endedBy: SCHEDULE }));
  setPromoEnded(doc?.endedAt ?? PROMO.until);
  return doc;
}

/** Ends the offer from now on (the Stok page). The next tick puts the names back. */
export async function endPromo({ by = '' } = {}, { now = Date.now() } = {}) {
  const at = Math.floor(now / 1000);
  const doc = await save((cur) => (cur.endedAt ? {} : { endedAt: at, endedBy: by }));
  setPromoEnded(doc?.endedAt ?? at);
  setTimeout(() => promoTick().catch(() => {}), 500).unref?.();
  return doc;
}

/** Started once by server.js. Disabled with PROMO_RUNNER=0. */
export function startPromoRunner() {
  if (process.env.PROMO_RUNNER === '0') return;
  const run = () => promoTick().catch(() => {});
  setTimeout(run, 5_000).unref();
  setInterval(run, TICK_MS).unref();
  // Wake exactly at the start rather than up to one tick after it.
  const wait = PROMO.from * 1000 - Date.now();
  if (wait > 0 && wait < 2 ** 31 - 1) setTimeout(run, wait + 500).unref();
  // And exactly at the scheduled end.
  const left = PROMO.until * 1000 - Date.now();
  if (left > 0 && left < 2 ** 31 - 1) setTimeout(run, left + 500).unref();
}
