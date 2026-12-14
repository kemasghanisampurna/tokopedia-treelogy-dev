import { loadOrders, loadOutstanding } from '../orders-source.js';
import { ordersMatchingId, orderById } from '../db/orders.js';
import { resolveRange, MAX_SPAN_DAYS } from '../range.js';
import { STAGES } from '../omni.js';
import { saleValue } from '../sales/value.js';
import { loadWarehouse } from '../warehouse-run.js';
import { shelfItemName } from '../warehouse.js';
import { reserveFor, figuresFor } from '../warehouse-reserve.js';
import { openConsign, storeList, unitsAt } from '../consignment.js';
import { printedLabels, arrangedOrders } from '../shopify/label.js';
import { labelReadiness, printedEntry } from '../labels.js';
import { loadAssignments } from '../label-assign.js';
import { listUsers } from '../users.js';
import { readActivity, MENUS } from '../audit.js';
import { readDoc } from '../store/index.js';
import { PROMO, PROMO_DOC, PROMO_PACKS, promoPhase } from '../promo.js';
import { maskName, dt, day, dm, idr, rp, num, pct, delta, chan, ago, page, pageLine, table, lines } from './format.js';
import { askError } from './protocol.js';

/**
 * The tools. Every one of them reads and none of them writes: this file imports readers
 * only, and test/mcp.test.js fails if a writer is ever imported here. The data comes from
 * the same functions the dashboard's own pages use, so Claude and the screen cannot
 * disagree about a number.
 *
 * Tool design follows what a model needs, not what the code has: a few tools that answer
 * a whole question, names a person would use (buyers by first name, couriers and packers
 * by name, never ids), small pages by default, and refusals that say what to try instead.
 */

const CHANNELS = ['tokopedia', 'tiktok_shop', 'shopee', 'shopify', 'manual'];
const DATE = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', example: '2026-12-11' };
const FORMAT = { type: 'string', enum: ['markdown', 'json'], default: 'markdown', description: 'json only if you need exact values' };
const LIMIT = (def = 15, max = 50) => ({ type: 'integer', minimum: 1, maximum: max, default: def, description: `Rows, 1-${max}` });
const OFFSET = { type: 'integer', minimum: 0, default: 0, description: 'Rows to skip (next_offset of the previous answer)' };
const WINDOW = `from/to YYYY-MM-DD WITA, max ${MAX_SPAN_DAYS} days, default last 7.`;

const deps = {
  loadOrders, loadOutstanding, ordersMatchingId, orderById, loadWarehouse, printedLabels, arrangedOrders,
  loadAssignments, listUsers, readActivity, readDoc, now: () => Date.now(),
};
/** Tests replace readers here; production never calls it. */
export const withDeps = (override) => Object.assign(deps, override);

const UNSOLD = new Set(['unpaid', 'cancelled', 'returned', 'refunded']);
const valueOf = (o) => saleValue(o) ?? (Number(o.total) || 0);
const unitsOfOrder = (o) => (o.lines ?? []).reduce((n, l) => n + (Number(l?.qty) || 0), 0);
const localPart = (v) => String(v ?? '').split('@')[0];
const out = (format, data, md) => ({ text: format === 'json' ? JSON.stringify(data) : md });
const none = (text) => ({ text });

async function ordersIn({ from, to }, fallback = '7d') {
  const range = resolveRange({ from, to, fallback });
  const { orders } = await deps.loadOrders({ range });
  return { range, orders: orders ?? [] };
}
/** "7-14 Dec" */
const span = (r) => (r.from === r.to ? dm(r.from) : `${dm(r.from)} - ${dm(r.to)}`);

const brief = (o) => ({
  ch: o.channel, id: o.id, at: o.createdAt, stage: o.stage, courier: o.carrier || '',
  total: Math.round(valueOf(o)), qty: unitsOfOrder(o), buyer: maskName(o.buyer),
});

/* ------------------------------------------------------------------------------------ */

const searchOrders = {
  name: 'treelogy_search_orders',
  title: 'Search orders',
  needs: 'orders',
  description: `List orders, newest first. query = order id (4+ chars, searches all history) or buyer first name. ${WINDOW}`,
  inputSchema: {
    properties: {
      query: { type: 'string', maxLength: 64, description: 'Order id or part ("17050", "261214TUNW") or buyer first name' },
      channel: { type: 'string', enum: CHANNELS },
      stage: { type: 'string', enum: STAGES, description: 'to_ship = paid, waiting to be packed' },
      sku: { type: 'string', maxLength: 40 },
      from: DATE, to: DATE, limit: LIMIT(), offset: OFFSET, response_format: FORMAT,
    },
  },
  async run(a) {
    const q = (a.query ?? '').toLowerCase();
    const byId = Boolean(a.query && a.query.length >= 4 && /[0-9]/.test(a.query) && !a.from && !a.to);
    let orders; let where;
    if (byId) { orders = await deps.ordersMatchingId(a.query, { limit: 50 }); where = 'all history'; }
    else { const g = await ordersIn(a); orders = g.orders; where = span(g.range); }
    const rows = (orders ?? [])
      .filter((o) => (!a.channel || o.channel === a.channel) && (!a.stage || o.stage === a.stage))
      .filter((o) => !a.sku || (o.lines ?? []).some((l) => String(l.sku ?? '').toLowerCase() === a.sku.toLowerCase()))
      .filter((o) => !q || byId || String(o.id).toLowerCase().includes(q) || String(o.buyer ?? '').toLowerCase().includes(q))
      .sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).map(brief);
    const p = page(rows, a);
    if (!p.total) return none(`0 orders (${where}). Widen the dates or loosen a filter.`);
    return out(a.response_format, p, lines(
      `${p.total} orders · ${where}${pageLine(p) ? ` · ${pageLine(p)}` : ''}`,
      table(['Order', 'When', 'Ch', 'Stage', 'Courier', 'Rp', 'Qty', 'Buyer'],
        p.items.map((o) => [o.id, dt(o.at), chan(o.ch), o.stage, o.courier, idr(o.total), o.qty, o.buyer]), ['', '', '', '', '', 'r', 'r']),
    ));
  },
};

const getOrder = {
  name: 'treelogy_get_order',
  title: 'One order',
  needs: 'orders',
  description: 'One order in full: lines, stage, courier, resi, total, label state (printed by/when, handed to). Ids exact, e.g. "#17050".',
  inputSchema: {
    properties: { channel: { type: 'string', enum: CHANNELS }, id: { type: 'string', maxLength: 64 }, response_format: FORMAT },
    required: ['channel', 'id'],
  },
  async run(a) {
    const o = await deps.orderById(a.channel, a.id);
    if (!o) throw askError(`No ${a.channel} order "${a.id}". Find the exact id with treelogy_search_orders query="<part of id>".`);
    const [printed, assignments, users] = await Promise.all([
      deps.printedLabels().catch(() => ({})), deps.loadAssignments().catch(() => ({ orders: {} })), deps.listUsers().catch(() => []),
    ]);
    const nameOf = (email) => users.find((u) => u.email === email)?.name || localPart(email);
    const entry = printedEntry(printed, o);
    const handed = assignments.orders?.[`${o.channel}:${o.id}`];
    const b = brief(o);
    const isPrinted = Boolean(entry && !entry.stale);
    const data = {
      ...b, status: o.status || '', resi: o.tracking || '',
      lines: (o.lines ?? []).map((l) => ({ qty: Number(l.qty) || 0, sku: l.sku || '', name: l.name || '', variant: l.variant || '' })),
      label: { printed: isPrinted, at: entry ? dt(entry.at) : null, by: entry?.by ? nameOf(entry.by) : null, handed_to: handed?.to ? nameOf(handed.to) : null },
    };
    const label = isPrinted ? `printed ${data.label.at}${data.label.by ? ` by ${data.label.by}` : ''}` : 'not printed';
    return out(a.response_format, data, lines(
      `**${chan(b.ch)} ${b.id}** · ${b.stage} · Rp${idr(b.total)} · ${dt(b.at)} · ${b.buyer || 'buyer unknown'}`,
      `Courier ${b.courier || '–'} · Resi ${data.resi || '–'} · Label: ${label}${data.label.handed_to ? ` · handed to ${data.label.handed_to}` : ''}`,
      ...data.lines.map((l) => `- ${l.qty}× ${l.sku} ${l.name}${l.variant ? ` (${l.variant})` : ''}`),
    ));
  },
};

const salesSummary = {
  name: 'treelogy_sales_summary',
  title: 'Sales summary',
  needs: 'orders',
  description: `Orders, units, revenue for a period vs the period before it, by channel, day or SKU. Excludes unpaid/cancelled/returned/refunded. ${WINDOW}`,
  inputSchema: {
    properties: { from: DATE, to: DATE, group_by: { type: 'string', enum: ['channel', 'day', 'sku'], default: 'channel' }, response_format: FORMAT },
  },
  async run(a) {
    const { range, orders } = await ordersIn(a);
    const tally = (list) => list.filter((o) => !UNSOLD.has(o.stage));
    const sold = tally(orders);
    const total = (list) => ({ orders: list.length, units: list.reduce((n, o) => n + unitsOfOrder(o), 0), revenue: Math.round(list.reduce((n, o) => n + valueOf(o), 0)) });
    const now = total(sold);

    // The same length of time just before, so "is that good" has an answer. Skipped when
    // the window is wide: a second read of months is not worth a headline.
    const days = Math.round((range.until - range.since) / 86400);
    let prev = null;
    if (days <= 31) {
      try {
        const before = resolveRange({ from: day(range.since - (days + 1) * 86400), to: day(range.since - 1) });
        prev = total(tally((await deps.loadOrders({ range: before })).orders ?? []));
      } catch { prev = null; }
    }

    const groups = new Map();
    for (const o of sold) {
      const rows = a.group_by === 'sku'
        ? (o.lines ?? []).map((l) => [String(l.sku || l.name || '?'), Number(l.qty) || 0, 0])
        : [[a.group_by === 'day' ? day(o.createdAt) : o.channel, unitsOfOrder(o), valueOf(o)]];
      for (const [key, units, revenue] of rows) {
        const g = groups.get(key) ?? { key, orders: 0, units: 0, revenue: 0 };
        g.orders += 1; g.units += units; g.revenue += revenue; groups.set(key, g);
      }
    }
    const rows = [...groups.values()].map((g) => ({ ...g, revenue: Math.round(g.revenue) }))
      .sort((x, y) => (a.group_by === 'day' ? x.key.localeCompare(y.key) : (y.revenue - x.revenue) || (y.units - x.units)));
    const data = { period: span(range), totals: now, previous: prev, group_by: a.group_by, rows };
    const skuView = a.group_by === 'sku';
    const label = (k) => (a.group_by === 'channel' ? chan(k) : a.group_by === 'day' ? dm(k) : k);
    return out(a.response_format, data, lines(
      `**${span(range)}** · ${num(now.orders)} orders · ${num(now.units)} units · ${rp(now.revenue)}${prev ? ` · vs previous ${days + 1} d: orders ${delta(now.orders, prev.orders)}, revenue ${delta(now.revenue, prev.revenue)}` : ''}`,
      table([a.group_by[0].toUpperCase() + a.group_by.slice(1), 'Orders', 'Units', ...(skuView ? [] : ['Rp', 'Share'])],
        rows.map((r) => [label(r.key), num(r.orders), num(r.units), ...(skuView ? [] : [idr(r.revenue), pct(r.revenue, now.revenue)])]), ['', 'r', 'r', 'r', 'r']),
      skuView ? 'Revenue is per order, so it is not split by SKU.' : '',
    ));
  },
};

const labelQueue = {
  name: 'treelogy_label_queue',
  title: 'Label queue',
  needs: 'orders',
  description: 'Parcels waiting for a label, oldest first, with counts by channel and packer and how long the oldest has waited. Same as the Labels page.',
  inputSchema: {
    properties: {
      packer: { type: 'string', maxLength: 80, description: 'Packer first name, or "none" for not handed out' },
      channel: { type: 'string', enum: CHANNELS }, limit: LIMIT(), offset: OFFSET, response_format: FORMAT,
    },
  },
  async run(a) {
    const [open, printed, arranged, assignments, users] = await Promise.all([
      deps.loadOutstanding(), deps.printedLabels().catch(() => ({})), deps.arrangedOrders().catch(() => ({})),
      deps.loadAssignments().catch(() => ({ orders: {} })), deps.listUsers().catch(() => []),
    ]);
    const nameOf = (email) => (email ? (users.find((u) => u.email === email)?.name || localPart(email)) : '');
    const waiting = (open?.orders ?? [])
      .filter((o) => labelReadiness(o, printed, arranged).state === 'needsPrint')
      .sort((x, y) => (x.createdAt || Infinity) - (y.createdAt || Infinity))
      .map((o) => ({ ...brief(o), to: nameOf(assignments.orders?.[`${o.channel}:${o.id}`]?.to) || null }));
    const tally = (key) => Object.entries(waiting.reduce((m, o) => { const k = key(o); m[k] = (m[k] ?? 0) + 1; return m; }, {})).sort((x, y) => y[1] - x[1]);
    const want = a.packer?.toLowerCase();
    const rows = waiting.filter((o) => !a.channel || o.ch === a.channel)
      .filter((o) => !want || (want === 'none' ? !o.to : String(o.to ?? '').toLowerCase().startsWith(want)));
    const nowS = Math.floor(deps.now() / 1000);
    const late = waiting.filter((o) => o.at && nowS - o.at > 86400).length;
    const p = page(rows, a);
    const data = { waiting: waiting.length, over_24h: late, oldest: waiting[0] ? dt(waiting[0].at) : null, by_channel: Object.fromEntries(tally((o) => o.ch)), by_packer: Object.fromEntries(tally((o) => o.to ?? 'none')), ...p };
    if (!waiting.length) return none('Label queue is empty.');
    return out(a.response_format, data, lines(
      `**${waiting.length} waiting** · oldest ${ago(nowS - waiting[0].at)} (${dt(waiting[0].at)})${late ? ` · ⚠ ${late} older than 24 h` : ''}`,
      `Packer: ${tally((o) => o.to ?? 'not handed out').map(([k, v]) => `${k} ${v}`).join(' · ')}`,
      `Channel: ${tally((o) => chan(o.ch)).map(([k, v]) => `${k} ${v}`).join(' · ')}`,
      rows.length ? `${pageLine(p)}` : 'No parcel matches that filter.',
      rows.length ? table(['Order', 'When', 'Ch', 'Courier', 'Packer'], p.items.map((o) => [o.id, dt(o.at), chan(o.ch), o.courier, o.to ?? '–'])) : '',
    ));
  },
};

const stockLevels = {
  name: 'treelogy_stock_levels',
  title: 'Stock levels',
  needs: 'stock',
  description: 'Warehouse shelf per item: on shelf, claimed by paid-unprinted orders, available (shelf - claimed). Lowest available first; ⚠ = short. max_available=20 lists what is running low.',
  inputSchema: {
    properties: {
      query: { type: 'string', maxLength: 60, description: 'Name or code part, e.g. "capsules 90", "M-037"' },
      max_available: { type: 'integer', description: 'Only items with available at or below this' },
      limit: LIMIT(25, 100), offset: OFFSET, response_format: FORMAT,
    },
  },
  async run(a) {
    const [doc, open] = await Promise.all([deps.loadWarehouse(), deps.loadOutstanding().catch(() => ({ orders: [] }))]);
    const reserve = reserveFor(doc, open?.orders ?? []);
    const q = (a.query ?? '').toLowerCase();
    const all = Object.entries(doc.items ?? {}).map(([code, item]) => {
      const f = figuresFor(item, reserve, code);
      return { code, name: shelfItemName(doc, code), uom: item.uom || '', shelf: f.shelf, claimed: f.claimed, avail: f.available };
    });
    const rows = all.filter((r) => !q || r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q))
      .filter((r) => a.max_available === undefined || r.avail <= a.max_available)
      .sort((x, y) => x.avail - y.avail || x.name.localeCompare(y.name));
    const p = page(rows, a);
    if (!p.total) return none('No item matched. Try a shorter query or drop max_available.');
    const short = all.filter((r) => r.avail <= 0).length;
    return out(a.response_format, { short_items: short, ...p }, lines(
      `${all.length} items · **${short} short** (available ≤ 0)${pageLine(p) ? ` · ${pageLine(p)}` : ''}`,
      table(['Item', 'Shelf', 'Claimed', 'Available'], p.items.map((r) => [`${r.name} (${r.code})`, num(r.shelf), num(r.claimed), `${r.avail <= 0 ? '⚠ ' : ''}${num(r.avail)}`]), ['', 'r', 'r', 'r']),
    ));
  },
};

const stockMovements = {
  name: 'treelogy_stock_movements',
  title: 'Stock movements',
  needs: 'stock',
  description: 'Recent warehouse movements, newest first (change, balance after, note, who). Use to explain why a number moved; codes from treelogy_stock_levels.',
  inputSchema: {
    properties: {
      code: { type: 'string', maxLength: 40, description: 'Item code, e.g. "M-037"' },
      kind: { type: 'string', maxLength: 30, description: 'e.g. order, receipt, opening' },
      limit: LIMIT(20, 100), offset: OFFSET, response_format: FORMAT,
    },
  },
  async run(a) {
    const doc = await deps.loadWarehouse();
    const rows = [...(doc.moves ?? [])].reverse()
      .filter((m) => (!a.code || m.code === a.code) && (!a.kind || m.kind === a.kind))
      .map((m) => ({ at: m.at, code: m.code, item: shelfItemName(doc, m.code), kind: m.kind, delta: m.delta, after: m.after, note: m.note || '', by: localPart(m.by) }));
    const p = page(rows, a);
    if (!p.total) return none('No movement matched. Check the code with treelogy_stock_levels.');
    const sign = (n) => (n > 0 ? `+${num(n)}` : num(n));
    return out(a.response_format, p, lines(
      `${p.total} movements${pageLine(p) ? ` · ${pageLine(p)}` : ''}`,
      table(['When', 'Item', 'Kind', 'Δ', 'After', 'Note', 'By'], p.items.map((m) => [dt(m.at), m.item, m.kind, sign(m.delta), num(m.after), m.note, m.by]), ['', '', '', 'r', 'r']),
    ));
  },
};

const promo1212 = {
  name: 'treelogy_promo_1212',
  title: '12.12 offer',
  needs: 'orders',
  description: '12.12 offer: phase, 12.12 Capsules 270 sold vs quota, remaining, selling pace and projected sell-out. Same count that ends the offer.',
  inputSchema: { properties: { response_format: FORMAT } },
  async run(a) {
    const doc = await deps.readDoc(PROMO_DOC).catch(() => null);
    const sold = Object.values(doc?.caps?.units ?? {}).reduce((n, u) => n + (Number(u) || 0), 0);
    const quota = PROMO.caps.quota;
    const left = Math.max(0, quota - sold);
    const phase = promoPhase(deps.now());
    const nowS = Math.floor(deps.now() / 1000);
    const closes = doc?.endedAt || PROMO.until;
    const hours = Math.max(1, (Math.min(nowS, closes) - PROMO.from) / 3600);
    const pace = sold / hours;
    const eta = phase === 'live' && left > 0 && pace > 0 ? nowS + (left / pace) * 3600 : null;
    const data = { phase, quota, sold, remaining: left, percent: Math.round((sold / quota) * 1000) / 10, per_hour: Math.round(pace * 10) / 10, sells_out: eta ? dt(eta) : null, closes: dt(closes) };
    return out(a.response_format, data, lines(
      `**12.12 ${phase}** · ${num(sold)} / ${num(quota)} Capsules 270 (${pct(sold, quota)}) · **${num(left)} left**`,
      phase === 'live' ? `Pace ${data.per_hour}/h since opening${eta ? ` → sells out ≈ ${dt(eta)}${eta > closes ? ' (after it closes)' : ''}` : ''} · closes ${dt(closes)}${doc?.endedAt ? ' (ended by hand)' : ''}` : `Opened ${dt(PROMO.from)} · closes ${dt(closes)}`,
    ));
  },
};

const consignmentStock = {
  name: 'treelogy_consignment_stock',
  title: 'Consignment stock',
  needs: 'stock',
  description: 'Units held at each consignment shop, biggest first, with the items. store = part of a shop name.',
  inputSchema: {
    properties: { store: { type: 'string', maxLength: 80 }, limit: LIMIT(30, 100), offset: OFFSET, response_format: FORMAT },
  },
  async run(a) {
    const doc = await deps.loadWarehouse();
    const c = openConsign(doc);
    const q = (a.store ?? '').toLowerCase();
    const all = storeList(c).map((s) => ({ store: s.name, units: unitsAt(c, s.id), items: Object.entries(c.stock?.[s.id] ?? {}).filter(([, n]) => n > 0).map(([code, n]) => ({ item: shelfItemName(doc, code), units: n })) }));
    const rows = all.filter((s) => !q || s.store.toLowerCase().includes(q)).sort((x, y) => y.units - x.units);
    const p = page(rows, a);
    if (!p.total) return none('No shop matched. Leave store out to list all.');
    return out(a.response_format, p, lines(
      `${all.length} shops · ${num(all.reduce((n, s) => n + s.units, 0))} units out${pageLine(p) ? ` · ${pageLine(p)}` : ''}`,
      ...p.items.map((s) => `- **${s.store}** ${num(s.units)}${s.items.length ? ` — ${s.items.map((i) => `${num(i.units)}× ${i.item}`).join(', ')}` : ''}`),
    ));
  },
};

const activityLog = {
  name: 'treelogy_activity_log',
  title: 'Activity log',
  needs: 'users',
  description: `Who did what: sign-ins, label prints, stock edits, shipping. Owner/admin only. ${WINDOW} q searches summaries and order ids.`,
  inputSchema: {
    properties: {
      from: DATE, to: DATE, menu: { type: 'string', enum: Object.keys(MENUS) },
      q: { type: 'string', maxLength: 80, description: 'Order id, SKU, person or word' },
      failed_only: { type: 'boolean', default: false }, limit: LIMIT(25, 100), offset: OFFSET, response_format: FORMAT,
    },
  },
  async run(a) {
    const range = resolveRange({ from: a.from, to: a.to, fallback: '7d' });
    const entries = await deps.readActivity({ from: range.from, to: range.to, menu: a.menu ?? '', q: a.q ?? '', status: a.failed_only ? 'failed' : '' });
    const rows = entries.map((e) => ({ at: e.at, who: e.actor?.name || localPart(e.actor?.email), menu: MENUS[e.menu] ?? e.menu, what: `${e.status === 'failed' ? '✗ ' : ''}${e.summary}` }));
    const p = page(rows, a);
    if (!p.total) return none(`No activity (${span(range)}).`);
    return out(a.response_format, p, lines(
      `${p.total} entries · ${span(range)}${pageLine(p) ? ` · ${pageLine(p)}` : ''}`,
      table(['When', 'Who', 'Menu', 'What'], p.items.map((r) => [dt(r.at), r.who, r.menu, r.what])),
    ));
  },
};

export const TOOLS = [salesSummary, labelQueue, stockLevels, searchOrders, getOrder, stockMovements, promo1212, consignmentStock, activityLog];
