/**
 * What a tool may say about a person, and how it says it.
 *
 * Two rules. First, this server answers a third party's model, so a buyer's phone, email
 * and address are never in an answer, for any role: a buyer is a first name and an
 * initial, enough to tell two parcels apart and nothing to look anyone up with. Second,
 * answers are for a person to review at a glance: the headline first, then a short table,
 * short column names, money in whole rupiah with dots, times in WITA ("14 Dec 13:07").
 */

export const CHARACTER_LIMIT = 20_000;

/** "Maya Rahardja" -> "Maya R." ; a name the platform already masked stays as it is. */
export function maskName(name) {
  const text = String(name ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return '';
  if (text.includes('*')) return text;
  const [first, ...rest] = text.split(' ');
  const last = rest.filter((w) => /\p{L}/u.test(w)).pop();
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}

const WITA_MS = 8 * 3600 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const parts = (s) => { const d = new Date(Number(s) * 1000 + WITA_MS); return { d: d.getUTCDate(), m: MONTHS[d.getUTCMonth()], hm: d.toISOString().slice(11, 16), ymd: d.toISOString().slice(0, 10) }; };
const valid = (s) => Number.isFinite(Number(s)) && Number(s) > 0;

/** Epoch seconds -> "14 Dec 13:07" (WITA). */
export const dt = (s) => { if (!valid(s)) return ''; const p = parts(s); return `${p.d} ${p.m} ${p.hm}`; };
/** Epoch seconds -> "2026-12-14" (WITA), for grouping by day. */
export const day = (s) => (valid(s) ? parts(s).ymd : '');
/** "14 Dec" from YYYY-MM-DD. */
export const dm = (ymd) => { const [, m, d] = String(ymd).split('-'); return `${Number(d)} ${MONTHS[Number(m) - 1] ?? ''}`.trim(); };

/** Whole rupiah with dots: 1615000 -> "1.615.000". */
export const idr = (n) => Math.round(Number(n) || 0).toLocaleString('id-ID');
/** For headlines: 412300000 -> "Rp412,3jt", 1850000000 -> "Rp1,85M". */
export const rp = (n) => {
  const v = Math.round(Number(n) || 0); const a = Math.abs(v);
  if (a >= 1e9) return `Rp${(v / 1e9).toFixed(2).replace('.', ',')}M`;
  if (a >= 1e6) return `Rp${(v / 1e6).toFixed(1).replace('.', ',')}jt`;
  return `Rp${idr(v)}`;
};
export const num = (n) => Math.round(Number(n) || 0).toLocaleString('id-ID');
export const pct = (a, b) => (b ? `${(Math.round((a / b) * 1000) / 10).toString().replace('.', ',')}%` : '–');
/** "+5,9%" / "-3,1%" change from `before` to `now`. */
export const delta = (now, before) => (before ? `${now >= before ? '+' : '-'}${pct(Math.abs(now - before), before)}` : 'n/a');

const CHAN = { tokopedia: 'Tokped', tiktok_shop: 'TikTok', shopee: 'Shopee', shopify: 'Shopify', manual: 'Manual' };
export const chan = (c) => CHAN[c] ?? c;

/** "3 d 4 h", "5 h 20 m", "12 m" */
export function ago(seconds) {
  const s = Math.max(0, Math.round(seconds));
  if (s >= 86400) return `${Math.floor(s / 86400)} d ${Math.floor((s % 86400) / 3600)} h`;
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} m`;
  return `${Math.max(1, Math.floor(s / 60))} m`;
}

/** Cut at the limit and say how to get the rest; a silent cut reads as the whole answer. */
export function clip(text) {
  if (text.length <= CHARACTER_LIMIT) return text;
  return `${text.slice(0, CHARACTER_LIMIT)}\n\n[cut at ${CHARACTER_LIMIT} characters; narrow the filters or use offset]`;
}

/** A page of a list. */
export function page(items, { limit, offset }) {
  const total = items.length;
  const slice = items.slice(offset, offset + limit);
  const next = offset + slice.length < total ? offset + slice.length : null;
  return { total, offset, count: slice.length, next_offset: next, items: slice };
}

/** "1-20 of 101 · next: offset=20" - one short line, or nothing when it all fits. */
export const pageLine = (p) => (p.total <= p.count && !p.offset ? '' : `${p.offset + 1}-${p.offset + p.count} of ${p.total}${p.next_offset === null ? '' : ` · next: offset=${p.next_offset}`}`);

/** Markdown table; cells are flattened and pipes escaped so a note cannot break a row. */
export function table(headers, rows, align = []) {
  const cell = (v) => String(v ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
  return [`| ${headers.join(' | ')} |`, `| ${headers.map((_, i) => (align[i] === 'r' ? '--:' : '---')).join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');
}

/** Join the non-empty lines. */
export const lines = (...l) => l.flat().filter((x) => x !== '' && x !== null && x !== undefined && x !== false).join('\n');
