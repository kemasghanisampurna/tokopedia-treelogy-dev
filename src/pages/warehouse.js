import { randomUUID } from 'node:crypto';
import { shell, svg, escape, stockExportKit } from '../dashboard-page.js';
import { PRODUCTS, familyOf } from '../master.js';
import { GROUPS, recipeOf, REFUND_REASONS } from '../warehouse.js';
import { PROMO, promoPhase, capsUnitsNow } from '../promo.js';
import { figuresFor } from '../warehouse-reserve.js';
import { can as allowed } from '../users.js';

/**
 * The Stok tab: the real warehouse, item by item.
 *
 * Migrated from the "Inventory Movement App" sheet. It shows jars, bowls and boxes on the
 * shelf - never the marketplace figures, which live on the products page and are display
 * numbers - and writing here never reaches a channel. Three parts, in the order a person
 * at the shelf asks them: what is there, what that lets us send, what moved.
 */

const fmt = (n) => Number(n ?? 0).toLocaleString('id-ID');
const when = (at) => (at
  ? new Date(at * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  : '');
// One colour per shelf group, used on the shelf and on the parts of each product.
const TONE = { goods: 'g-goods', set: 'g-set', pack: 'g-pack' };
const KIND = {
  opening: ['Opening balance', 'k-open'], order: ['Order', 'k-order'], return: ['Returned', 'k-back'],
  in: ['In', 'k-in'], out: ['Out', 'k-out'], count: ['Stock count', 'k-count'],
  consign: ['Consignment', 'k-cs'], consign_back: ['Consignment pulled back', 'k-back'],
};

/**
 * Gudang | Consignment, over both stock pages. Plain links, so each tab is its own page
 * with its own address - a reload, a bookmark or a back button lands on the same tab.
 */
export function stockTabs(active, { shelf = 0, consign = 0 } = {}) {
  const tab = (id, href, label, icon, count) => `<a class="stabs__t${active === id ? ' is-on' : ''}" href="${href}"${active === id ? ' aria-current="page"' : ''}>
      ${svg(icon)}<span>${label}</span><span class="stabs__n mono">${fmt(count)}</span></a>`;
  return `<nav class="stabs" aria-label="Stock type">
    ${tab('gudang', '?view=stock', 'Warehouse', 'cube', shelf)}
    ${tab('consignment', '?view=stock&amp;tab=consignment', 'Consignment', 'store', consign)}
  </nav>`;
}

/** The tabs' own look, shared by both pages. */
export const TABS_STYLE = `
.stabs{display:inline-flex; align-self:flex-start; gap:2px; padding:4px; border-radius:14px; border:1px solid var(--line);
  background:color-mix(in srgb, var(--panel) 70%, transparent); backdrop-filter:blur(6px)}
.stabs__t{display:inline-flex; align-items:center; gap:.55rem; min-height:44px; padding:.4rem 1.05rem .4rem .9rem; border-radius:10px;
  font-size:.86rem; font-weight:500; color:var(--muted); text-decoration:none; cursor:pointer;
  transition:color .18s var(--ease-out, ease), background-color .18s var(--ease-out, ease), box-shadow .18s}
.stabs__t .ico{width:17px; height:17px; opacity:.85}
.stabs__t:hover{color:var(--fg); background:color-mix(in srgb, var(--fg) 5%, transparent)}
.stabs__t.is-on{color:var(--fg); background:var(--panel-2); box-shadow:0 1px 0 color-mix(in srgb, var(--fg) 6%, transparent) inset, 0 6px 18px -10px rgba(0,0,0,.55)}
.stabs__t.is-on .ico{color:var(--brand); opacity:1}
.stabs__n{font-size:.7rem; padding:.08rem .45rem; border-radius:999px; color:var(--dim); background:color-mix(in srgb, var(--fg) 6%, transparent)}
.stabs__t.is-on .stabs__n{color:var(--brand); background:color-mix(in srgb, var(--brand) 14%, transparent)}
.stabs__t:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
@media (prefers-reduced-motion:reduce){.stabs__t{transition:none}}
`;

export function renderWarehouse({ warehouse, reserve = null, csrf, flash, user, item = '', kind = '', stockExport = null, ...common }) {
  const consignUnits = Object.values(warehouse.consign?.stock ?? {}).reduce((n, items) => n + Object.values(items).reduce((m, q) => m + Math.max(0, q), 0), 0);
  const items = warehouse.items ?? {};
  const claimedUnits = Object.values(reserve?.items ?? {}).reduce((n, q) => n + q, 0);
  const moves = [...(warehouse.moves ?? [])].reverse();
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const isToday = (at) => new Date(at * 1000 + 7 * 3600_000).toISOString().slice(0, 10) === today;
  const units = Object.values(items).reduce((n, i) => n + Math.max(0, i.qty), 0);
  // Someone who may only look sees the shelf, the recipes and the history - no form that
  // the server would refuse anyway.
  const writer = allowed(user, 'write');

  const kpis = `<section class="strip wh__strip" aria-label="Warehouse summary">
    <span class="stat"><span class="stat__n">${fmt(Object.keys(items).length)}</span><span class="stat__l">items</span></span>
    <span class="stat"><span class="stat__n">${fmt(units)}</span><span class="stat__l">units on shelf</span></span>
    <span class="stat"><span class="stat__n">${fmt(reserve?.orders ?? 0)}</span><span class="stat__l">orders to process</span></span>
    <span class="stat"><span class="stat__n">${fmt(claimedUnits)}</span><span class="stat__l">units already ordered</span></span>
    ${reserve?.unknown?.length ? `<span class="stat stat--warn" title="SKUs on open orders with no warehouse contents; set them under Set product contents"><span class="stat__n">${fmt(reserve.unknown.length)}</span><span class="stat__l">Unrecognised SKUs: ${escape(reserve.unknown.slice(0, 4).join(', '))}${reserve.unknown.length > 4 ? '…' : ''}</span></span>` : ''}
    <span class="stat"><span class="stat__n">${fmt(moves.filter((m) => isToday(m.at) && m.kind !== 'opening').length)}</span><span class="stat__l">movements today</span></span>
    <span class="stat"><span class="stat__n">${fmt(new Set(moves.filter((m) => isToday(m.at) && m.kind === 'order').map((m) => m.ref)).size)}</span><span class="stat__l">orders shipped today</span></span>
  </section>${refundRows(warehouse, { csrf, user, writer })}`;

  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="view" value="stock"><input type="hidden" name="back" value="?view=stock">`;
  const row = (code, it, top) => {
    // Bar length is relative to the fullest item in the same group, on a square-root scale
    // so a 7.473 mailerbox does not flatten every other bar to nothing.
    const level = top > 0 ? Math.round(Math.sqrt(Math.max(0, it.qty) / top) * 100) : 0;
    /*
     * Three figures, not one. "Di rak" is what is physically there and moves when a label
     * comes out. "Perlu diproses" is what the paid orders waiting for a label will take.
     * "Tersedia" is what can still be promised - it drops the moment an order arrives and
     * comes back the moment one is cancelled, because it is read off the orders, not kept.
     */
    const f = figuresFor(it, reserve, code);
    return `<li class="wh__row ${TONE[it.group ?? 'pack'] ?? ''}"${writer ? ' tabindex="0" aria-expanded="false" title="Click to record stock in, out, or a count"' : ''} data-code="${escape(code)}">
      <span class="wh__code mono">${escape(code)}</span>
      <span class="wh__name"><span class="wh__nm">${escape(it.name)}</span><span class="wh__bar" aria-hidden="true"><i style="width:${level}%"></i></span></span>
      <span class="wh__figs">
        <span class="wh__fig wh__fig--shelf"><b class="mono${f.shelf <= 0 ? ' is-zero' : ''}">${fmt(f.shelf)}</b><small>on shelf</small></span>
        <span class="wh__fig wh__fig--claimed"><b class="mono${f.claimed ? '' : ' is-zero'}">${fmt(f.claimed)}</b><small>processing</small></span>
        <span class="wh__fig wh__fig--avail"><b class="mono${f.available < 0 ? ' is-short' : f.available <= 0 ? ' is-zero' : ''}">${fmt(f.available)}</b><small>available</small></span>
      </span>
      <span class="wh__acts">
        <a class="wh__hist" href="?view=stock&amp;item=${encodeURIComponent(code)}#riwayat" title="History of ${escape(it.name)}">${svg('history')}<span class="visually-hidden">History</span></a>
      </span>
      ${writer ? `<form class="wh__form" method="post" hidden data-confirm="Record this movement for ${escape(it.name)}?">
        ${hidden}
        <input type="hidden" name="action" value="wh_move"><input type="hidden" name="code" value="${escape(code)}">
        <input type="hidden" name="token" value="${randomUUID()}">
        <fieldset class="wh__kinds"><legend class="visually-hidden">Type</legend>
          <label><input type="radio" name="kind" value="in" checked><span>In</span></label>
          <label><input type="radio" name="kind" value="out"><span>Out</span></label>
          <label><input type="radio" name="kind" value="count"><span>Stock count (recount)</span></label>
        </fieldset>
        <label class="wh__in"><span data-qty-label>Quantity</span><input name="qty" type="number" min="0" step="1" inputmode="numeric" required class="mono"></label>
        <label class="wh__in wh__in--note"><span>Note</span><input name="note" maxlength="200" placeholder="e.g. supplier PO, damaged, KOL sample…"></label>
        <button class="pf__primary" type="submit">Save</button>
      </form>` : ''}
    </li>`;
  };

  // A supplier delivery: several items at once, recorded together as "Masuk".
  const itemPicker = `<option value="">Select item…</option>${Object.entries(GROUPS).map(([group, label]) => {
    const list = Object.entries(items).filter(([, it]) => (it.group ?? 'pack') === group).sort(([a], [b]) => a.localeCompare(b));
    return list.length ? `<optgroup label="${escape(label)}">${list.map(([code, it]) => `<option value="${escape(code)}">${escape(it.name)} · ${escape(code)} (${fmt(it.qty)})</option>`).join('')}</optgroup>` : '';
  }).join('')}`;
  const receiveRow = `<li class="rc__row rv__row">
      <select name="code" class="rc__item" aria-label="Item" required>${itemPicker}</select>
      <input name="qty" type="number" min="1" max="100000" step="1" inputmode="numeric" class="rv__qty mono" placeholder="Quantity" aria-label="Quantity received" required>
      <button type="button" class="rc__del" data-del aria-label="Delete this row">${svg('trash')}</button>
    </li>`;
  const receive = !writer ? '' : `<section class="wh__grp wh__grp--in"><div class="wh__hrow wh__hrow--flat">
      <div><h2 class="wh__h">Stock in</h2><p class="wh__sub wh__sub--flat">A supplier delivery adds to the shelf stock. Several items at once are fine.</p></div>
      <button type="button" class="pf__primary wh__btn--add" data-open-receive aria-expanded="false">${svg('plus')}<span>Add stock</span></button></div>
    <form class="rc rv" method="post" hidden data-receive data-confirm="Record this stock in? Shelf stock goes up by these quantities.">
      ${hidden}<input type="hidden" name="action" value="wh_receive"><input type="hidden" name="token" value="${randomUUID()}">
      <ul class="rc__rows" data-rows>${receiveRow}</ul>
      <button type="button" class="rc__add" data-add>${svg('plus')}<span>Add item</span></button>
      <label class="wh__in wh__in--note"><span>Supplier / note</span><input name="note" maxlength="200" placeholder="e.g. PO-0123 from supplier, delivery note…"></label>
      <div class="rc__foot"><span class="rc__grow"></span>
        <button type="button" class="rc__ghost" data-cancel>Cancel</button>
        <button type="submit" class="pf__primary">Save stock in</button>
      </div>
    </form>
  </section>`;

  const shelf = Object.entries(GROUPS).map(([group, label]) => {
    const list = Object.entries(items).filter(([, it]) => (it.group ?? 'pack') === group).sort(([a], [b]) => a.localeCompare(b));
    if (!list.length) return '';
    const top = Math.max(0, ...list.map(([, it]) => it.qty));
    const uoms = new Set(list.map(([, it]) => it.uom));
    const unit = uoms.size === 1 ? ` <i>${escape([...uoms][0])}</i>` : '';
    return `<section class="wh__grp ${TONE[group]}"><h2 class="wh__h"><i class="wh__dot" aria-hidden="true"></i>${escape(label)}<span>${list.length}</span></h2>
      <div class="wh__thead" aria-hidden="true"><span></span><span></span><span class="wh__figs"><span>On shelf</span><span>Processing</span><span>Available${unit}</span></span><span></span></div>
      <ul class="wh__list">${list.map(([code, it]) => row(code, it, top)).join('')}</ul></section>`;
  }).join('');

  // What each product is made of on the shelf, and so what leaves it when one is sent.
  // Listed: every product made of more than one thing, and any product whose recipe was
  // set here. Every product can be given one with "Atur isi produk".
  const edited = warehouse.recipes ?? {};
  const productLabel = (p) => `${p.name}${p.variant ? ` ${p.variant}` : ''}`;
  const sets = PRODUCTS.map((p) => ({ p, recipe: recipeOf(p.sku, edited) }))
    .filter(({ p, recipe }) => recipe && (edited[p.sku] || Object.keys(recipe).length > 1 || Object.values(recipe).some((n) => n > 1)))
    .sort((a, b) => familyOf(a.p).localeCompare(familyOf(b.p)) || a.p.name.localeCompare(b.p.name));
  const itemOptions = (selected) => `<option value="">Select item…</option>${Object.entries(GROUPS).map(([group, label]) => {
    const list = Object.entries(items).filter(([, it]) => (it.group ?? 'pack') === group).sort(([a], [b]) => a.localeCompare(b));
    return list.length ? `<optgroup label="${escape(label)}">${list.map(([code, it]) => `<option value="${escape(code)}"${code === selected ? ' selected' : ''}>${escape(it.name)} · ${escape(code)}</option>`).join('')}</optgroup>` : '';
  }).join('')}`;
  const partRow = (code = '', qty = 1) => `<li class="rc__row">
      <select name="code" class="rc__item" aria-label="Item" required>${itemOptions(code)}</select>
      <span class="rc__step" role="group" aria-label="Quantity per product">
        <button type="button" class="rc__sb" data-step="-1" aria-label="Decrease">−</button>
        <input name="qty" type="number" min="1" max="99" step="1" inputmode="numeric" value="${qty}" class="mono" aria-label="Quantity" required>
        <button type="button" class="rc__sb" data-step="1" aria-label="Increase">+</button>
      </span>
      <button type="button" class="rc__del" data-del aria-label="Delete this item">${svg('trash')}</button>
    </li>`;
  const editor = (sku, recipe, isEdited, label) => `<form class="rc" method="post" hidden data-recipe-form data-confirm="Save contents of ${escape(label)}? Applies to the next orders.">
      ${hidden}<input type="hidden" name="action" value="wh_recipe"><input type="hidden" name="sku" value="${escape(sku)}">
      <p class="rc__hint">One of this product takes from the shelf:</p>
      <ul class="rc__rows" data-rows>${Object.entries(recipe ?? {}).map(([code, n]) => partRow(code, n)).join('') || partRow()}</ul>
      <button type="button" class="rc__add" data-add>${svg('plus')}<span>Add item</span></button>
      <p class="rc__note">Applies to orders shipped after saving. Orders already shipped are not recalculated.</p>
      <div class="rc__foot">
        ${isEdited ? `<button type="submit" name="reset" value="1" class="rc__ghost" formnovalidate data-confirm-text="Reset contents of ${escape(label)} to default?">Reset to default</button>` : ''}
        <span class="rc__grow"></span>
        <button type="button" class="rc__ghost" data-cancel>Cancel</button>
        <button type="submit" class="pf__primary">Save contents</button>
      </div>
    </form>`;
  const chips = (recipe) => Object.entries(recipe ?? {}).map(([code, per]) => `<span class="wh__part ${TONE[items[code]?.group ?? 'pack'] ?? ''}" title="${escape(code)}"><i class="wh__dot" aria-hidden="true"></i>${per > 1 ? `<b class="mono">${per}×</b> ` : ''}${escape(items[code]?.name ?? code)}</span>`).join('');
  const unlisted = PRODUCTS.filter((p) => !sets.some((x) => x.p.sku === p.sku))
    .sort((a, b) => productLabel(a).localeCompare(productLabel(b)));
  // The 12.12 offer's contents for Shopify orders placed during it (src/promo.js). It ends
  // by itself at 14 Dec 23:59 WITA or at the quota; End here stops it earlier.
  const phase = promoPhase();
  const promoPanel = phase === 'ended' ? '' : `<div class="wh__promo">
      <p class="wh__promo-h"><b>12.12 offer</b> · Shopify orders ${phase === 'live' ? 'placed since' : 'placed from'} 10 Dec 00:01 WITA ship:</p>
      <p class="wh__promo-h">Capsules 3 months quota: <b class="mono">${capsUnitsNow().toLocaleString('id-ID')} / ${PROMO.caps.quota.toLocaleString('id-ID')}</b> units. 12.12 ends at 14 Dec 23:59 WITA or when this is reached, whichever comes first, for every product, Inside Out included.</p>
      <ul class="wh__sets">${Object.entries(PROMO.recipes).map(([sku, recipe]) => {
        const p = PRODUCTS.find((x) => x.sku === sku);
        return `<li class="wh__set"><span class="wh__setname">${escape(p ? productLabel(p) : sku)}</span><span class="wh__parts">${chips(recipe)}</span></li>`;
      }).join('')}</ul>
      ${writer ? `<form method="post" data-confirm="End the 12.12 offer now? New Shopify orders take the usual contents again and the variant names on treelogy.com go back.">
        ${hidden}<input type="hidden" name="action" value="wh_promo_end"><button type="submit" class="wh__btn">End 12.12</button></form>` : ''}
    </div>`;
  const can = `<section class="wh__grp wh__grp--can" id="isi"><div class="wh__hrow"><h2 class="wh__h">Product contents<span>${sets.length}</span></h2>
      ${writer ? `<button type="button" class="wh__btn wh__btn--add" data-open-new aria-expanded="false">${svg('plus')}<span>Set product contents</span></button>` : ''}</div>
    <p class="wh__sub">Every product that ships deducts all the items inside it.</p>
    ${promoPanel}
    ${writer ? `<div class="rc__new" hidden data-new>
      <label class="wh__in rc__pick"><span>Product</span><select data-pick><option value="">Select product…</option>${unlisted.map((p) => `<option value="${escape(p.sku)}">${escape(productLabel(p))}</option>`).join('')}</select></label>
      ${unlisted.map((p) => `<div data-new-for="${escape(p.sku)}" hidden>${editor(p.sku, recipeOf(p.sku, edited), false, productLabel(p))}</div>`).join('')}
    </div>` : ''}
    <ul class="wh__sets">${sets.map(({ p, recipe }) => `<li class="wh__set" data-set>
      <div class="wh__sethead">
        <span class="wh__setname">${escape(p.name)}${p.variant ? `<small>${escape(p.variant)}</small>` : ''}${edited[p.sku] ? '<em class="wh__edited">Edited</em>' : ''}</span>
        ${writer ? `<span class="wh__setacts">
          <button type="button" class="wh__edit" data-edit aria-expanded="false" aria-label="Edit contents of ${escape(productLabel(p))}">${svg('pencil')}<span>Edit</span></button>
          <form method="post" class="wh__delform" data-confirm="Delete contents of ${escape(productLabel(p))}? This product will no longer deduct warehouse stock when shipped. You can set it again under Set product contents.">
            ${hidden}<input type="hidden" name="action" value="wh_recipe"><input type="hidden" name="sku" value="${escape(p.sku)}"><input type="hidden" name="remove" value="1">
            <button type="submit" class="wh__edit wh__edit--del" aria-label="Delete contents of ${escape(productLabel(p))}">${svg('trash')}<span>Delete</span></button>
          </form>
        </span>` : ''}
      </div>
      <span class="wh__parts" data-chips>${chips(recipe) || '<span class="dim">No contents yet</span>'}</span>
      ${writer ? editor(p.sku, recipe, Boolean(edited[p.sku]), productLabel(p)) : ''}
    </li>`).join('')}</ul></section>`;

  const shown = moves.filter((m) => (!item || m.code === item) && (!kind || m.kind === kind)).slice(0, 150);
  const kindChips = [['', 'All'], ...Object.entries(KIND).map(([k, [l]]) => [k, l])].map(([k, l]) =>
    `<a class="chip${kind === k ? ' is-on' : ''}" href="?view=stock${item ? `&amp;item=${encodeURIComponent(item)}` : ''}${k ? `&amp;kind=${k}` : ''}#riwayat">${escape(l)}</a>`).join('');
  // The whole log as a file - every day or a chosen range - as the Inventory Movement
  // sheet the team kept by hand.
  const kit = stockExport ? stockExportKit(stockExport) : null;
  const history = `<section class="wh__grp" id="riwayat"><div class="wh__hrow"><h2 class="wh__h">Movement history${item ? ` · ${escape(items[item]?.name ?? item)}` : ''}<span>${shown.length}</span></h2>${kit ? kit.button : ''}</div>
    <div class="wh__filters">${kindChips}${item ? `<a class="chip" href="?view=stock#riwayat">${svg('x')} All items</a>` : ''}</div>
    ${shown.length ? `<ol class="wh__log">${shown.map((m) => `<li>
      <span class="wh__t mono">${escape(when(m.at))}</span>
      <span class="wh__k ${KIND[m.kind]?.[1] ?? ''}">${escape(KIND[m.kind]?.[0] ?? m.kind)}</span>
      <span class="wh__lname">${escape(items[m.code]?.name ?? m.code)} <span class="mono dim">${escape(m.code)}</span></span>
      <span class="wh__d mono ${m.delta < 0 ? 'is-out' : 'is-in'}">${m.delta > 0 ? '+' : ''}${fmt(m.delta)}</span>
      <span class="wh__after mono">${fmt(m.after)}</span>
      <span class="wh__note">${escape(m.note ?? '')}${m.by ? ` <span class="dim">· ${escape(m.by)}</span>` : ''}</span>
    </li>`).join('')}</ol>` : '<p class="wh__empty">No movements for this filter yet.</p>'}
  </section>`;

  const body = `<div class="wh">
    ${stockTabs('gudang', { shelf: units, consign: consignUnits })}
    <p class="wh__intro">Physical stock in the warehouse, item by item. Separate from the stock shown on marketplaces: this page never changes a listing. Stock here goes down when an order enters the picklist (its label is printed), according to each product's contents. Orders cancelled, returned or refunded after their label was printed show up above until the team confirms whether the goods came back to the shelf. <b>Processing</b> = ordered but label not yet printed; <b>available</b> = on shelf minus that, read straight from the orders still open.</p>
    <div class="wh__cols"><div>${receive}${shelf}</div><div>${can}</div></div>
    ${history}
  </div>${kit ? kit.dialog : ''}`;

  return shell({ ...common, csrf, flash, user, kpis, body, title: 'Warehouse stock', scope: 'gudang', view: 'stock', hideRangeControls: true, style: STYLE + TABS_STYLE + (kit ? kit.style : ''), script: SCRIPT + (kit ? kit.script : '') });
}

/**
 * Every order that left the shelf and was then cancelled, returned or refunded, one row
 * each, newest first, until someone says whether its goods came back. Nothing moves on
 * the shelf until they do. Buyers' names only for those who may see orders.
 */
function refundRows(warehouse, { csrf, user, writer }) {
  const rows = Object.entries(warehouse.refunds ?? {}).sort(([, a], [, b]) => b.at - a.at);
  if (!rows.length) return '';
  const items = warehouse.items ?? {};
  const seesBuyer = allowed(user, 'orders');
  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="view" value="stock"><input type="hidden" name="back" value="?view=stock">`;
  const answer = (key, row, decision) => `<form method="post" class="rf__f" data-confirm="${escape(decision === 'back'
    ? `Have the goods of ${row.label} come back to the shelf? Stock goes up by their contents.`
    : `Goods of ${row.label} are not coming back? Stock stays unchanged.`)}">
      ${hidden}<input type="hidden" name="action" value="wh_refund"><input type="hidden" name="key" value="${escape(key)}">
      <input type="hidden" name="decision" value="${decision}"><input type="hidden" name="token" value="${randomUUID()}">
      <button type="submit" class="${decision === 'back' ? 'pf__primary rf__yes' : 'wh__btn rf__no'}">${decision === 'back' ? `${svg('check2')}<span>Back on shelf</span>` : `${svg('x')}<span>Not coming back</span>`}</button>
    </form>`;
  return `<section class="rf" aria-label="Refunds and cancellations awaiting goods confirmation">
    <ul class="rf__list">${rows.map(([key, row]) => {
      const buyer = seesBuyer ? warehouse.orders?.[key]?.buyer : '';
      const parts = Object.entries(row.items ?? {}).map(([code, n]) => `<span class="rf__part"><b class="mono">${fmt(n)}×</b> ${escape(items[code]?.name ?? code)}</span>`).join('');
      return `<li class="rf__row">
        <span class="rf__ic" aria-hidden="true">${svg('warn')}</span>
        <div class="rf__main">
          <p class="rf__t"><span class="rf__k">${escape(REFUND_REASONS[row.reason] ?? 'Cancelled')}</span><span class="mono">${escape(row.label)}</span>${buyer ? `<span class="dim">${escape(buyer)}</span>` : ''}<span class="dim">${escape(when(row.at))}</span></p>
          <p class="rf__items">${parts || '<span class="dim">No warehouse items</span>'}</p>
        </div>
        ${writer
          ? `<div class="rf__acts"><span class="rf__q">Did the goods come back to the shelf?</span>${answer(key, row, 'back')}${answer(key, row, 'gone')}</div>`
          : '<span class="rf__q">Awaiting warehouse team confirmation</span>'}
      </li>`;
    }).join('')}</ul>
  </section>`;
}

const STYLE = `
/* Refund rows: one per order undone after it left the shelf, stacked under the strip. */
.rf{margin:-.4rem 0 1rem; animation:rise var(--t-slow) var(--ease-out) both}
.rf__list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.5rem}
.rf__row{display:flex; align-items:center; gap:.75rem 1rem; flex-wrap:wrap; padding:.7rem 1rem; border-radius:var(--radius-s);
  border:1px solid color-mix(in srgb, var(--warn) 40%, var(--line)); background:color-mix(in srgb, var(--warn) 9%, var(--panel))}
.rf__ic{color:var(--warn); display:grid; place-items:center; flex:none}
.rf__main{flex:1 1 18rem; min-width:0; display:flex; flex-direction:column; gap:.3rem}
.rf__t{margin:0; display:flex; flex-wrap:wrap; align-items:baseline; gap:.25rem .6rem; font-size:.86rem}
.rf__k{font-size:.68rem; font-weight:600; letter-spacing:.06em; text-transform:uppercase; color:var(--warn)}
.rf__items{margin:0; display:flex; flex-wrap:wrap; gap:.3rem .9rem; font-size:.8rem; color:var(--muted)}
.rf__part b{color:var(--fg); font-weight:600}
.rf__acts{display:flex; align-items:center; flex-wrap:wrap; gap:.5rem}
.rf__q{font-size:.78rem; color:var(--muted)}
.rf__f{margin:0}
.rf .pf__primary{font:inherit; font-size:.8rem; font-weight:600; padding:.35rem 1rem; border-radius:999px; border:1px solid var(--brand); background:var(--brand); color:var(--bg, #0f1512); cursor:pointer; transition:filter .15s}
.rf .pf__primary:hover{filter:brightness(1.08)}
.rf__yes, .rf__no{display:inline-flex; align-items:center; gap:.35rem; min-height:36px}
.rf__yes .ico, .rf__no .ico{width:16px; height:16px}
@media (max-width:640px){ .rf__acts{width:100%} .rf__q{flex-basis:100%} }
.wh{padding:1rem; display:flex; flex-direction:column; gap:1.25rem}
.wh__intro{margin:0; font-size:.84rem; color:var(--muted); max-width:62rem}
.wh__cols{display:grid; grid-template-columns:minmax(0,1.15fr) minmax(0,1fr); gap:1.25rem; align-items:start}
.g-goods{--tone:var(--good)} .g-set{--tone:var(--warn)} .g-pack{--tone:var(--info)}
.wh__dot{display:inline-block; width:8px; height:8px; border-radius:50%; background:var(--tone, var(--muted)); flex:none}
.wh__grp{border:1px solid var(--line); border-radius:var(--radius); background:var(--panel); padding:1rem 1.1rem}
.wh__grp + .wh__grp{margin-top:1.25rem}
.wh__grp[class*=g-]{border-top:2px solid color-mix(in srgb, var(--tone) 55%, var(--line))}
.wh__h .wh__dot{align-self:center}
.wh__cols > div > .wh__grp + .wh__grp{margin-top:1.25rem}
.wh__grp[class*=g-]{border-top:2px solid color-mix(in srgb, var(--tone) 55%, var(--line))}
.wh__h .wh__dot{align-self:center}
.wh__h{display:flex; align-items:baseline; gap:.5rem; margin:0 0 .75rem; font-size:.72rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.wh__h span{opacity:.6; letter-spacing:0}
.wh__sub{margin:-.35rem 0 .75rem; font-size:.76rem; color:var(--dim)}
.wh__list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column}
/* One grid for the header row and every item row, so the captions sit exactly over the
   numbers and the eye can run down a column. Numbers are tabular and right-aligned. */
.wh__grp{--wh-figs:15.9rem}
.wh__row,.wh__thead{display:grid; grid-template-columns:4.2rem minmax(0,1fr) var(--wh-figs) 2.4rem; align-items:center; gap:.75rem}
.wh__row{padding:.55rem .35rem; border-top:1px solid var(--line)}
.wh__thead{padding:.1rem .35rem .45rem; font-size:.64rem; font-weight:600; letter-spacing:.07em; text-transform:uppercase; color:var(--dim)}
.wh__thead .wh__figs span{text-align:right; white-space:nowrap} .wh__thead i{font-style:normal; font-weight:400; text-transform:none; letter-spacing:0; opacity:.8}
.wh__figs{display:grid; grid-template-columns:repeat(3, 1fr); gap:.5rem; justify-items:end; min-width:0}
.wh__fig{display:flex; flex-direction:column; align-items:flex-end; line-height:1.15}
.wh__fig b{font-size:1.05rem; font-weight:600; font-variant-numeric:tabular-nums}
.wh__fig b.is-zero{color:var(--dim)} .wh__fig b.is-short{color:var(--bad)}
.wh__fig small{display:none; font-size:.62rem; color:var(--dim); white-space:nowrap; letter-spacing:.02em}
.wh__fig--avail b{color:var(--good)} .wh__fig--avail b.is-zero{color:var(--dim)} .wh__fig--avail b.is-short{color:var(--bad)}
.wh__fig--claimed b{color:var(--warn)} .wh__fig--claimed b.is-zero{color:var(--dim)}
@media (max-width:640px){
  /* On a phone the numbers wrap under the name; the header row wraps the same way, so it
     still sits once, at the top, over the same three columns. */
  .wh__row,.wh__thead{grid-template-columns:4.2rem minmax(0,1fr) 2.4rem}
  .wh__thead > span:empty{display:none}
  .wh__figs{grid-column:1 / -2; justify-items:start; gap:.75rem; padding-left:.1rem}
  .wh__thead .wh__figs span{text-align:left}
  .wh__fig{align-items:flex-start}
}
.wh__row:first-child{border-top:0}
.wh__row[hidden]{display:none}
.wh__code{font-size:.72rem; color:var(--tone, var(--dim)); justify-self:start; padding:.12rem .4rem; border-radius:6px; background:color-mix(in srgb, var(--tone, var(--line)) 12%, transparent)}
.wh__name{display:flex; flex-direction:column; gap:.35rem; min-width:0}
.wh__nm{font-size:.88rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wh__bar{display:block; height:4px; border-radius:999px; background:color-mix(in srgb, var(--fg) 8%, transparent); overflow:hidden; max-width:22rem}
.wh__bar i{display:block; height:100%; border-radius:inherit; background:var(--tone, var(--brand)); opacity:.8}
.wh__row{cursor:pointer; border-radius:var(--radius-s); transition:background .15s}
.wh__row:hover, .wh__row.is-open{background:color-mix(in srgb, var(--fg) 4%, transparent)}
.wh__row:focus-visible{outline:2px solid var(--brand); outline-offset:-2px}
.wh__form{cursor:auto}
.wh__qty{display:flex; align-items:baseline; justify-content:flex-end; gap:.3rem}
.wh__qty b{font-size:1.05rem; font-weight:600; font-variant-numeric:tabular-nums}
.wh__qty b.is-zero{color:var(--dim)}
.wh__qty small{font-size:.66rem; color:var(--dim)}
.wh__acts{display:flex; align-items:center; gap:.35rem}
.wh__hist{display:inline-grid; place-items:center; width:36px; height:36px; border-radius:9px; color:var(--muted); border:1px solid transparent}
.wh__hist:hover{color:var(--fg); border-color:var(--line)}
.wh__hist .ico{width:16px; height:16px}
.wh__btn{font:inherit; font-size:.78rem; min-height:36px; padding:.3rem .85rem; border-radius:999px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg); cursor:pointer}
.wh__btn:hover, .wh__btn[aria-expanded="true"]{border-color:var(--brand); color:var(--brand)}
.wh__btn:focus-visible, .wh__hist:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.wh__form{grid-column:1/-1; display:flex; flex-wrap:wrap; align-items:flex-end; gap:.6rem; padding:.75rem; margin:.2rem 0 .3rem; border-radius:var(--radius-s); background:var(--panel-2); border:1px solid var(--line)}
.wh__form[hidden]{display:none}
.wh__kinds{display:flex; gap:.35rem; border:0; margin:0; padding:0; flex-wrap:wrap}
.wh__kinds label{display:inline-flex; align-items:center; gap:.35rem; font-size:.8rem; min-height:40px; padding:.3rem .7rem; border:1px solid var(--line); border-radius:999px; cursor:pointer; background:var(--panel)}
.wh__kinds label:has(input:checked){border-color:var(--brand); color:var(--fg)}
.wh__kinds input{accent-color:var(--brand); margin:0}
.wh__in{display:flex; flex-direction:column; gap:.25rem; font-size:.72rem; color:var(--muted)}
.wh__in input{font:inherit; font-size:.9rem; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:40px; width:8rem}
.wh__in--note{flex:1; min-width:12rem} .wh__in--note input{width:100%}
.wh__in input:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 25%, transparent)}
.wh__hrow{display:flex; align-items:center; justify-content:space-between; gap:.75rem; margin-bottom:.75rem}
.wh__hrow .wh__h{margin:0}
.wh__grp--in{border-top:2px solid color-mix(in srgb, var(--brand) 55%, var(--line))}
.wh__hrow--flat{margin-bottom:0; align-items:center}
.wh__sub--flat{margin:.3rem 0 0}
.rv{margin-top:.85rem}
.rv__row{grid-template-columns:minmax(0,1fr) 7.5rem auto}
.rv__qty{font:inherit; font-size:.9rem; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:42px; width:100%; min-width:0}
.rv__qty:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 25%, transparent)}
.rv .wh__in--note input{width:100%}
.wh .pf__primary.wh__btn--add{display:inline-flex; align-items:center; gap:.35rem; flex:none}
.wh .pf__primary .ico{width:15px; height:15px}
.wh__btn--add{display:inline-flex; align-items:center; gap:.35rem}
.wh__btn .ico, .wh__edit .ico{width:15px; height:15px}
.wh__sethead{display:flex; align-items:center; justify-content:space-between; gap:.5rem}
.wh__edit{display:inline-flex; align-items:center; gap:.3rem; font:inherit; font-size:.76rem; min-height:36px; padding:.25rem .65rem; border-radius:999px; border:1px solid transparent; background:none; color:var(--muted); cursor:pointer; transition:color .15s, border-color .15s}
.wh__edit:hover, .wh__edit[aria-expanded="true"]{color:var(--brand); border-color:var(--line)}
.wh__edit:focus-visible, .rc button:focus-visible, .rc select:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.wh__setacts{display:inline-flex; align-items:center; gap:.15rem; flex:none}
.wh__delform{display:contents}
.wh__edit--del:hover{color:var(--bad); border-color:color-mix(in srgb, var(--bad) 40%, var(--line))}
.wh__edited{font-style:normal; font-size:.66rem; font-weight:600; letter-spacing:.04em; text-transform:uppercase; color:var(--accent); padding:.1rem .45rem; border-radius:6px; background:color-mix(in srgb, var(--accent) 14%, transparent)}
.wh__set.is-editing .wh__parts{display:none}
.rc{display:flex; flex-direction:column; gap:.6rem; padding:.85rem; border-radius:var(--radius-s); background:var(--panel-2); border:1px solid color-mix(in srgb, var(--brand) 40%, var(--line))}
.rc[hidden]{display:none}
.rc__hint, .rc__note{margin:0; font-size:.76rem; color:var(--muted)}
.rc__note{color:var(--dim)}
.rc__rows{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.45rem}
.rc__row{display:grid; grid-template-columns:minmax(0,1fr) auto auto; gap:.45rem; align-items:center}
.rc__item{font:inherit; font-size:.84rem; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:42px; min-width:0; cursor:pointer}
.rc__step{display:inline-flex; align-items:center; border:1px solid var(--line); border-radius:9px; background:var(--panel); overflow:hidden}
.rc__step input{width:3rem; text-align:center; font-size:.9rem; color:var(--fg); background:none; border:0; min-height:40px; -moz-appearance:textfield}
.rc__step input::-webkit-inner-spin-button, .rc__step input::-webkit-outer-spin-button{-webkit-appearance:none; margin:0}
.rc__sb{width:40px; min-height:40px; border:0; background:none; color:var(--muted); font-size:1.05rem; cursor:pointer}
.rc__sb:hover{color:var(--fg); background:color-mix(in srgb, var(--fg) 6%, transparent)}
.rc__del{display:inline-grid; place-items:center; width:42px; height:42px; border-radius:9px; border:1px solid transparent; background:none; color:var(--dim); cursor:pointer}
.rc__del:hover{color:var(--bad); border-color:color-mix(in srgb, var(--bad) 40%, var(--line))}
.rc__del .ico{width:16px; height:16px}
.rc__add{align-self:flex-start; display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.8rem; min-height:38px; padding:.3rem .8rem; border-radius:999px; border:1px dashed var(--line); background:none; color:var(--brand); cursor:pointer}
.rc__add:hover{border-color:var(--brand)}
.rc__add .ico{width:15px; height:15px}
.rc__foot{display:flex; align-items:center; gap:.5rem; flex-wrap:wrap}
.rc__grow{flex:1}
.rc__ghost{font:inherit; font-size:.8rem; min-height:38px; padding:.3rem .85rem; border-radius:999px; border:1px solid var(--line); background:none; color:var(--muted); cursor:pointer}
.rc__ghost:hover{color:var(--fg)}
.rc__new{display:flex; flex-direction:column; gap:.6rem; margin-bottom:.9rem; padding-bottom:.9rem; border-bottom:1px solid var(--line)}
.rc__new[hidden]{display:none}
.rc__new [data-new-for][hidden]{display:none}
.rc__pick select{font:inherit; font-size:.86rem; color:var(--fg); background:var(--panel); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:42px; width:100%}
.wh .pf__primary{font:inherit; font-size:.82rem; font-weight:600; min-height:40px; padding:.35rem 1.1rem; border-radius:999px; border:1px solid var(--brand); background:var(--brand); color:var(--bg, #0f1512); cursor:pointer; transition:filter .15s}
.wh .pf__primary:hover{filter:brightness(1.08)}
.wh .pf__primary:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.wh__sets{list-style:none; margin:0; padding:0; display:flex; flex-direction:column}
.wh__set{display:flex; flex-direction:column; gap:.45rem; padding:.7rem .2rem; border-top:1px solid var(--line)}
.wh__promo{margin:.4rem 0 .8rem; padding:.7rem .9rem; border-radius:14px; background:color-mix(in srgb,#f5d053 16%,transparent); border:1px solid color-mix(in srgb,#f5d053 45%,transparent)}
.wh__promo-h{margin:0 0 .2rem; font-size:.85rem}
.wh__promo form{margin-top:.5rem}
.wh__set:first-child{border-top:0; padding-top:.2rem}
.wh__setname{font-size:.88rem; display:flex; align-items:baseline; gap:.45rem; flex-wrap:wrap}
.wh__setname small{font-size:.74rem; color:var(--muted)}
.wh__parts{grid-column:1/-1; display:flex; flex-wrap:wrap; gap:.3rem}
.wh__part b{color:var(--fg); font-weight:600}
.wh__part{display:inline-flex; align-items:center; gap:.35rem; font-size:.74rem; padding:.22rem .6rem; border-radius:999px; border:1px solid var(--line); color:var(--muted); background:var(--panel)}
.wh__filters{display:flex; flex-wrap:wrap; gap:.35rem; margin-bottom:.75rem}
.wh__filters a{text-decoration:none}
.wh__filters .ico{width:12px; height:12px; vertical-align:-1px}
.wh__log{list-style:none; margin:0; padding:0}
.wh__log li{display:grid; grid-template-columns:8.5rem 6.5rem minmax(0,1.3fr) 4.5rem 4.5rem minmax(0,1.6fr); gap:.75rem; align-items:center; padding:.5rem .2rem; border-top:1px solid var(--line); font-size:.82rem}
.wh__log li:first-child{border-top:0}
.wh__t{font-size:.72rem; color:var(--dim)}
.wh__k{white-space:nowrap; font-size:.68rem; font-weight:600; letter-spacing:.04em; text-transform:uppercase; padding:.15rem .45rem; border-radius:6px; justify-self:start; border:1px solid var(--line); color:var(--muted)}
.wh__k.k-order{color:var(--brand)} .wh__k.k-cs{color:var(--info, #7fb2d9)} .wh__k.k-in, .wh__k.k-back{color:var(--good, #6fbf73)} .wh__k.k-count{color:var(--accent)}
.wh__lname{min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wh__d{text-align:right; font-weight:600}
.wh__d.is-in{color:var(--good, #6fbf73)}
.wh__after{text-align:right; color:var(--muted)}
.wh__note{font-size:.76rem; color:var(--muted); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wh__empty{margin:0; font-size:.84rem; color:var(--dim)}
@media (max-width:1100px){.wh__cols{grid-template-columns:minmax(0,1fr)}}
@media (max-width:700px){
  .strip.wh__strip{display:grid; grid-template-columns:1fr 1fr; gap:.75rem}
  .strip.wh__strip .stat{border:0; padding:0}
  .wh__row{grid-template-columns:minmax(0,1fr) auto; row-gap:.2rem}
  .wh__code{grid-column:1} .wh__name{grid-column:1} .wh__nm{white-space:normal} .wh__qty{grid-column:2; grid-row:1}
  .wh__acts{grid-column:2; grid-row:2}
  .wh__log li{grid-template-columns:minmax(0,1fr) auto; row-gap:.15rem}
  .wh__t{grid-column:1} .wh__k{grid-column:2; grid-row:1} .wh__lname{grid-column:1} .wh__d{grid-column:2} .wh__after{display:none} .wh__note{grid-column:1/-1}
}
@media (prefers-reduced-motion:reduce){.wh *{transition:none !important}}
`;

const SCRIPT = `
(function () {
  // A click on a shelf row opens its movement form under it; one open at a time.
  function toggleRow(row) {
    var form = row.querySelector('.wh__form');
    if (!form) return;
    var open = form.hidden;
    document.querySelectorAll('.wh__form').forEach(function (f) { f.hidden = true; });
    document.querySelectorAll('.wh__row').forEach(function (r) { r.setAttribute('aria-expanded', 'false'); r.classList.remove('is-open'); });
    if (open) { form.hidden = false; row.setAttribute('aria-expanded', 'true'); row.classList.add('is-open'); form.querySelector('[name=qty]').focus(); }
  }
  document.querySelectorAll('.wh__row').forEach(function (row) {
    row.addEventListener('click', function (e) {
      if (e.target.closest('.wh__form, a, button, input, label, select')) return;
      toggleRow(row);
    });
    row.addEventListener('keydown', function (e) {
      if (e.target !== row || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault(); toggleRow(row);
    });
  });
  // "Opname" asks for the count on the shelf, not a difference.
  document.querySelectorAll('.wh__form').forEach(function (form) {
    var label = form.querySelector('[data-qty-label]');
    form.addEventListener('change', function () {
      var k = form.querySelector('[name=kind]:checked').value;
      label.textContent = k === 'count' ? 'Quantity on shelf now' : 'Quantity';
    });
  });
  // Isi produk: one editor open at a time; the chips hide while it is open.
  function closeAll() {
    document.querySelectorAll('[data-recipe-form]').forEach(function (f) { f.hidden = true; });
    document.querySelectorAll('[data-set]').forEach(function (s) { s.classList.remove('is-editing'); });
    document.querySelectorAll('[data-edit],[data-open-new]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    var nw = document.querySelector('[data-new]'); if (nw) nw.hidden = true;
  }
  document.querySelectorAll('[data-edit]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var set = btn.closest('[data-set]'), form = set.querySelector('[data-recipe-form]'), open = form.hidden;
      closeAll();
      if (open) { form.hidden = false; set.classList.add('is-editing'); btn.setAttribute('aria-expanded', 'true'); var s = form.querySelector('select'); if (s) s.focus(); }
    });
  });
  var openNew = document.querySelector('[data-open-new]'), nw = document.querySelector('[data-new]'), pick = document.querySelector('[data-pick]');
  if (openNew && nw) openNew.addEventListener('click', function () {
    var open = nw.hidden; closeAll();
    if (open) { nw.hidden = false; openNew.setAttribute('aria-expanded', 'true'); pick.focus(); }
  });
  if (pick) pick.addEventListener('change', function () {
    nw.querySelectorAll('[data-new-for]').forEach(function (d) {
      var on = d.getAttribute('data-new-for') === pick.value;
      d.hidden = !on; d.querySelector('[data-recipe-form]').hidden = !on;
    });
  });
  document.querySelectorAll('[data-recipe-form]').forEach(function (form) {
    var rows = form.querySelector('[data-rows]');
    var blank = rows.querySelector('.rc__row').cloneNode(true);
    blank.querySelectorAll('option[selected]').forEach(function (o) { o.removeAttribute('selected'); });
    blank.querySelector('input').setAttribute('value', '1');
    form.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-step')) {
        var input = t.parentNode.querySelector('input');
        input.value = Math.min(99, Math.max(1, (parseInt(input.value, 10) || 1) + Number(t.getAttribute('data-step'))));
      } else if (t.hasAttribute('data-del')) {
        if (rows.children.length > 1) t.closest('.rc__row').remove();
        else { t.closest('.rc__row').querySelector('select').value = ''; }
      } else if (t.hasAttribute('data-add')) {
        var row = blank.cloneNode(true); rows.appendChild(row); row.querySelector('select').focus();
      } else if (t.hasAttribute('data-cancel')) {
        form.reset(); closeAll();
      }
    });
  });

  // Barang masuk: rows of item + quantity, opened by its button.
  var rv = document.querySelector('[data-receive]'), openRv = document.querySelector('[data-open-receive]');
  if (rv && openRv) {
    var rvRows = rv.querySelector('[data-rows]');
    var rvBlank = rvRows.querySelector('.rv__row').cloneNode(true);
    openRv.addEventListener('click', function () {
      var open = rv.hidden; rv.hidden = !open;
      openRv.setAttribute('aria-expanded', String(open));
      if (open) rv.querySelector('select').focus();
    });
    rv.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-add')) {
        var row = rvBlank.cloneNode(true); rvRows.appendChild(row); row.querySelector('select').focus();
      } else if (t.hasAttribute('data-del')) {
        if (rvRows.children.length > 1) t.closest('.rv__row').remove();
        else { var r = t.closest('.rv__row'); r.querySelector('select').value = ''; r.querySelector('input').value = ''; }
      } else if (t.hasAttribute('data-cancel')) {
        rv.reset(); while (rvRows.children.length > 1) rvRows.lastElementChild.remove();
        rv.hidden = true; openRv.setAttribute('aria-expanded', 'false');
      }
    });
  }
})();
`;
