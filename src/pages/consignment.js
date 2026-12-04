import { randomUUID } from 'node:crypto';
import { shell, svg, escape } from '../dashboard-page.js';
import { GROUPS } from '../warehouse.js';
import { openConsign, storeList, unitsAt, CONSIGN_KINDS } from '../consignment.js';
import { phoneDisplay, waLink } from '../phone.js';
import { can as allowed } from '../users.js';
import { stockTabs, TABS_STYLE } from './warehouse.js';

/**
 * The Consignment tab: goods that sit on a consignment shop's shelf.
 *
 * Every shop, what it holds, and how to reach it - its phone is one tap from a WhatsApp
 * chat. Goods reach a shop only by being sent from the warehouse here (the rack goes down
 * as the shop goes up); they leave a shop when a consignment slip naming it is typed in on
 * Transaksi manual, when they are pulled back to the warehouse, or by a count.
 */

const fmt = (n) => Number(n ?? 0).toLocaleString('id-ID');
const when = (at) => (at
  ? new Date(at * 1000).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })
  : '');
const KIND_TONE = { send: 'k-in', sale: 'k-order', back: 'k-back', count: 'k-count', unsale: 'k-back' };

/** WhatsApp's own mark (Simple Icons), filled - the outline set has no brand marks. */
const WA = '<svg class="ico cs__wai" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 0 0-3.48-8.413Z"/></svg>';

/** A shop's phone as a WhatsApp link; a number that is not one is shown as typed, flagged. */
export function phoneChip(store, { compact = false } = {}) {
  const link = waLink(store?.phone);
  if (link) {
    return `<a class="cs__wa${compact ? ' cs__wa--sm' : ''}" href="${escape(link)}" target="_blank" rel="noopener noreferrer"
      title="Chat with ${escape(store.name)} on WhatsApp" aria-label="Chat with ${escape(store.name)} on WhatsApp at ${escape(phoneDisplay(store.phone))}">${WA}<span class="mono">${escape(phoneDisplay(store.phone))}</span></a>`;
  }
  if (store?.phoneRaw) return `<span class="cs__wa cs__wa--bad" title="Invalid number, fix it under Edit shop details">${svg('warn')}<span class="mono">${escape(store.phoneRaw)}</span></span>`;
  return '<span class="cs__wa cs__wa--none">No number</span>';
}

const initials = (name) => String(name ?? '').replace(/\(.*?\)/g, ' ').split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '·';

export function renderConsignment({ warehouse, csrf, flash, user, store: focus = '', kind = '', ...common }) {
  const items = warehouse.items ?? {};
  const consign = openConsign(warehouse);
  const stores = storeList(consign);
  const writer = allowed(user, 'write');
  const now = Math.floor(Date.now() / 1000);
  const recent = (consign.moves ?? []).filter((m) => m.at >= now - 30 * 86400);
  const totalUnits = stores.reduce((n, s) => n + unitsAt(consign, s.id), 0);
  const holding = stores.filter((s) => unitsAt(consign, s.id) > 0).length;
  const sold30 = Math.max(0, -recent.filter((m) => m.kind === 'sale').reduce((n, m) => n + m.delta, 0));
  const sent30 = recent.filter((m) => m.kind === 'send').reduce((n, m) => n + m.delta, 0);
  const shelfUnits = Object.values(items).reduce((n, i) => n + Math.max(0, i.qty), 0);
  const badPhones = stores.filter((s) => !waLink(s.phone)).length;

  const kpis = `<section class="strip wh__strip" aria-label="Consignment summary">
    <span class="stat"><span class="stat__n">${fmt(stores.length)}</span><span class="stat__l">consignment shops</span></span>
    <span class="stat"><span class="stat__n">${fmt(holding)}</span><span class="stat__l">shops holding goods</span></span>
    <span class="stat"><span class="stat__n">${fmt(totalUnits)}</span><span class="stat__l">units at shops</span></span>
    <span class="stat"><span class="stat__n">${fmt(sent30)}</span><span class="stat__l">sent in 30 days</span></span>
    <span class="stat"><span class="stat__n">${fmt(sold30)}</span><span class="stat__l">sold in 30 days</span></span>
    ${badPhones ? `<span class="stat stat--warn" title="Shops without a valid WhatsApp number"><span class="stat__n">${fmt(badPhones)}</span><span class="stat__l">numbers to check</span></span>` : ''}
  </section>`;

  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="view" value="stock"><input type="hidden" name="back" value="?view=stock&amp;tab=consignment">`;
  const grouped = (render) => Object.entries(GROUPS).map(([group, label]) => {
    const list = Object.entries(items).filter(([, it]) => (it.group ?? 'pack') === group).sort(([a], [b]) => a.localeCompare(b));
    return list.length ? `<optgroup label="${escape(label)}">${list.map(render).join('')}</optgroup>` : '';
  }).join('');

  // ---- the shops
  const storeFields = (s = null) => `
    <label class="cs__f"><span>Shop name</span><input name="name" maxlength="120" required value="${escape(s?.name ?? '')}" placeholder="e.g. Alchemy Canggu" autocomplete="off"></label>
    <label class="cs__f"><span>WhatsApp number</span><input name="phone" type="tel" maxlength="40" value="${escape(s ? (s.phone ? phoneDisplay(s.phone) : s.phoneRaw ?? '') : '')}" placeholder="0812-3456-7890" autocomplete="off" inputmode="tel" data-wa-input>
      <small class="cs__hint" data-wa-hint>Any format; saved as +62 xxx-xxxx-xxxx</small></label>
    <label class="cs__f cs__f--wide"><span>Address</span><textarea name="address" rows="2" maxlength="400" placeholder="Street, village, district, city">${escape(s?.address ?? '')}</textarea></label>`;

  const storeRow = (s) => {
    const stock = Object.entries(consign.stock[s.id] ?? {}).filter(([, q]) => q !== 0)
      .sort(([a], [b]) => a.localeCompare(b));
    const units = unitsAt(consign, s.id);
    const short = stock.some(([, q]) => q < 0);
    const open = focus === s.id;
    const body = `cs-b-${escape(s.id)}`;
    return `<li class="cs__store${open ? ' is-open' : ''}" id="toko-${escape(s.id)}" data-store data-q="${escape(`${s.name} ${s.address ?? ''} ${s.phone ?? ''}`.toLowerCase())}">
      <div class="cs__head" data-toggle>
        <span class="cs__mono" aria-hidden="true">${escape(initials(s.name))}</span>
        <span class="cs__who">
          <button type="button" class="cs__name" aria-expanded="${open}" aria-controls="${body}">${escape(s.name)}</button>
          <span class="cs__addr">${s.address ? `${svg('pin')}<span>${escape(s.address)}</span>` : '<span class="dim">No address yet</span>'}</span>
        </span>
        <span class="cs__phone">${phoneChip(s)}</span>
        <span class="cs__units${units ? '' : ' is-zero'}${short ? ' is-short' : ''}" title="${short ? 'Some items are negative: sold before their shipment was recorded' : 'Units at this shop'}"><b class="mono">${fmt(units)}</b><small>units</small></span>
        <span class="cs__chev" aria-hidden="true">${svg('chevR')}</span>
      </div>
      <div class="cs__body" id="${body}"${open ? '' : ' hidden'}>
        ${stock.length ? `<ul class="cs__stock">${stock.map(([code, qty]) => `<li class="${qty < 0 ? 'is-short' : ''}">
            <span class="cs__iname">${escape(items[code]?.name ?? code)}</span><span class="mono dim cs__icode">${escape(code)}</span>
            <b class="mono">${fmt(qty)}</b></li>`).join('')}</ul>`
          : '<p class="cs__empty">No goods at this shop yet. Send some from the <b>Send to consignment</b> panel.</p>'}
        <div class="cs__links">
          <a class="cs__lnk" href="?view=stock&amp;tab=consignment&amp;store=${encodeURIComponent(s.id)}#riwayat-cs">${svg('history')}<span>History of this shop</span></a>
          ${writer ? `<button type="button" class="cs__lnk" data-open="move">${svg('refresh')}<span>Pull back / count</span></button>
          <button type="button" class="cs__lnk" data-open="edit">${svg('pencil')}<span>Edit shop details</span></button>` : ''}
        </div>
        ${writer ? `<form class="cs__form" method="post" hidden data-pane="move" data-confirm="Record this movement at ${escape(s.name)}?">
          ${hidden}<input type="hidden" name="action" value="cs_move"><input type="hidden" name="store" value="${escape(s.id)}"><input type="hidden" name="token" value="${randomUUID()}">
          <fieldset class="cs__seg"><legend class="visually-hidden">Type</legend>
            <label><input type="radio" name="kind" value="back" checked><span>Pull back to warehouse</span></label>
            <label><input type="radio" name="kind" value="count"><span>Stock count</span></label>
          </fieldset>
          <div class="cs__grid">
            <label class="cs__f cs__f--wide"><span>Item</span><select name="code" required><option value="">Select item…</option>${grouped(([code, it]) => {
              const at = consign.stock[s.id]?.[code] ?? 0;
              return `<option value="${escape(code)}">${escape(it.name)} · at shop ${fmt(at)}</option>`;
            })}</select></label>
            <label class="cs__f"><span data-qty-label>Quantity pulled back</span><input name="qty" type="number" min="0" max="100000" step="1" inputmode="numeric" required class="mono"></label>
            <label class="cs__f cs__f--wide"><span>Note</span><input name="note" maxlength="200" placeholder="e.g. visit on 4 Dec, expired goods…"></label>
          </div>
          <p class="cs__note" data-move-note>Goods go back to the warehouse shelf and come off the shop.</p>
          <div class="cs__foot"><button type="button" class="cs__ghost" data-close>Cancel</button><button type="submit" class="cs__primary">Save</button></div>
        </form>
        <form class="cs__form" method="post" hidden data-pane="edit" data-confirm="Save details of ${escape(s.name)}?">
          ${hidden}<input type="hidden" name="action" value="cs_store"><input type="hidden" name="store" value="${escape(s.id)}">
          <div class="cs__grid">${storeFields(s)}</div>
          <div class="cs__foot">
            ${units || stock.length ? '' : `<button type="submit" class="cs__ghost cs__del" name="remove" value="1" formnovalidate data-confirm-text="Remove ${escape(s.name)} from the consignment list?">${svg('trash')}<span>Delete shop</span></button>`}
            <span class="cs__grow"></span>
            <button type="button" class="cs__ghost" data-close>Cancel</button><button type="submit" class="cs__primary">Save</button>
          </div>
        </form>` : ''}
      </div>
    </li>`;
  };

  const addStore = writer ? `<form class="cs__form cs__form--add" method="post" hidden data-add-store data-confirm="Add this consignment shop?">
      ${hidden}<input type="hidden" name="action" value="cs_store">
      <div class="cs__grid">${storeFields()}</div>
      <div class="cs__foot"><span class="cs__grow"></span><button type="button" class="cs__ghost" data-close-add>Cancel</button><button type="submit" class="cs__primary">Add shop</button></div>
    </form>` : '';

  const list = `<section class="wh__grp cs__stores" aria-labelledby="cs-h">
    <div class="cs__top">
      <h2 class="wh__h" id="cs-h">Consignment shops<span>${stores.length}</span></h2>
      <label class="cs__search">${svg('search')}<span class="visually-hidden">Search shops</span>
        <input type="search" placeholder="Search shop, address, number…" data-search autocomplete="off"></label>
      ${writer ? `<button type="button" class="cs__btn" data-open-add aria-expanded="false">${svg('plus')}<span>Add shop</span></button>` : ''}
    </div>
    ${addStore}
    <ul class="cs__list" data-list>${stores.map(storeRow).join('')}</ul>
    <p class="cs__none" data-none hidden>No shops match.</p>
  </section>`;

  // ---- sending goods out
  const sendRow = `<li class="cs__line">
      <select name="code" aria-label="Item" required><option value="">Select item…</option>${grouped(([code, it]) =>
        `<option value="${escape(code)}"${it.qty <= 0 ? ' disabled' : ''}>${escape(it.name)} · shelf ${fmt(it.qty)}</option>`)}</select>
      <input name="qty" type="number" min="1" max="100000" step="1" inputmode="numeric" class="mono" placeholder="Qty" aria-label="Quantity sent" required>
      <button type="button" class="cs__x" data-del aria-label="Delete this row">${svg('trash')}</button>
    </li>`;
  const send = writer ? `<section class="wh__grp cs__send" aria-labelledby="cs-send-h">
      <div class="cs__sendh"><span class="cs__sendi" aria-hidden="true">${svg('send')}</span>
        <div><h2 class="wh__h" id="cs-send-h">Send to consignment</h2>
        <p class="wh__sub wh__sub--flat">Warehouse shelf stock goes down, shop stock goes up. One record, two sides.</p></div></div>
      <form method="post" class="cs__sendf" data-send data-confirm="Send these goods to the shop? Warehouse shelf stock goes down by these quantities.">
        ${hidden}<input type="hidden" name="action" value="cs_send"><input type="hidden" name="token" value="${randomUUID()}">
        <label class="cs__f"><span>Destination shop</span><select name="store" required><option value="">Select shop…</option>${stores.map((s) =>
          `<option value="${escape(s.id)}"${focus === s.id ? ' selected' : ''}>${escape(s.name)}</option>`).join('')}</select></label>
        <div class="cs__f"><span>Items</span><ul class="cs__lines" data-rows>${sendRow}</ul>
          <button type="button" class="cs__addln" data-add>${svg('plus')}<span>Add item</span></button></div>
        <label class="cs__f"><span>Note</span><input name="note" maxlength="200" placeholder="e.g. delivery note SJ-0412, delivered by Made"></label>
        <button type="submit" class="cs__primary cs__primary--block">${svg('send')}<span>Send to shop</span></button>
      </form>
      <p class="cs__fine">Consignment sales are recorded under <a href="?view=jurnal&amp;add=1&amp;source=CS">Manual transactions → CS</a>: pick the shop, and that shop's stock goes down - not the warehouse stock.</p>
    </section>` : '';

  // ---- what moved
  const shown = [...(consign.moves ?? [])].reverse().filter((m) => (!focus || m.store === focus) && (!kind || m.kind === kind)).slice(0, 150);
  const base = `?view=stock&amp;tab=consignment${focus ? `&amp;store=${encodeURIComponent(focus)}` : ''}`;
  const chips = [['', 'All'], ...Object.entries(CONSIGN_KINDS)].map(([k, l]) =>
    `<a class="chip${kind === k ? ' is-on' : ''}" href="${base}${k ? `&amp;kind=${k}` : ''}#riwayat-cs">${escape(l)}</a>`).join('');
  const history = `<section class="wh__grp" id="riwayat-cs"><div class="wh__hrow"><h2 class="wh__h">Consignment history${focus ? ` · ${escape(consign.stores[focus]?.name ?? focus)}` : ''}<span>${shown.length}</span></h2></div>
    <div class="wh__filters">${chips}${focus ? `<a class="chip" href="?view=stock&amp;tab=consignment#riwayat-cs">${svg('x')} All shops</a>` : ''}</div>
    ${shown.length ? `<ol class="wh__log cs__log">${shown.map((m) => `<li>
      <span class="wh__t mono">${escape(when(m.at))}</span>
      <span class="wh__k ${KIND_TONE[m.kind] ?? ''}">${escape(CONSIGN_KINDS[m.kind] ?? m.kind)}</span>
      <span class="wh__lname"><a href="?view=stock&amp;tab=consignment&amp;store=${encodeURIComponent(m.store)}#toko-${escape(m.store)}">${escape(consign.stores[m.store]?.name ?? m.store)}</a> <span class="dim">· ${escape(items[m.code]?.name ?? m.code)}</span></span>
      <span class="wh__d mono ${m.delta < 0 ? 'is-out' : 'is-in'}">${m.delta > 0 ? '+' : ''}${fmt(m.delta)}</span>
      <span class="wh__after mono">${fmt(m.after)}</span>
      <span class="wh__note">${escape(m.note ?? '')}${m.by ? ` <span class="dim">· ${escape(m.by)}</span>` : ''}</span>
    </li>`).join('')}</ol>` : '<p class="wh__empty">No consignment movements for this filter yet.</p>'}
  </section>`;

  const body = `<div class="wh cs">
    ${stockTabs('consignment', { shelf: shelfUnits, consign: totalUnits })}
    <p class="wh__intro">Goods left on consignment at shops, shop by shop. Separate from the warehouse shelf: goods move here when <b>sent to a shop</b>, and every consignment slip (Manual transactions, source CS) deducts from the <b>selected shop</b> - warehouse stock is untouched. Tap a number to chat on WhatsApp.</p>
    <div class="cs__cols"><div>${list}</div><aside class="cs__side">${send}</aside></div>
    ${history}
  </div>`;

  return shell({ ...common, csrf, flash, user, kpis, body, title: 'Consignment stock', scope: 'consignment', view: 'stock', hideRangeControls: true, style: WH_BASE + TABS_STYLE + STYLE, script: SCRIPT });
}

/* The few shared shapes from the Gudang page this one uses: groups, headings, the log. */
const WH_BASE = `
.wh{padding:1rem; display:flex; flex-direction:column; gap:1.25rem}
.wh__intro{margin:0; font-size:.84rem; line-height:1.6; color:var(--muted); max-width:62rem}
.wh__grp{border:1px solid var(--line); border-radius:var(--radius); background:var(--panel); padding:1rem 1.1rem}
.wh__h{display:flex; align-items:baseline; gap:.5rem; margin:0 0 .75rem; font-size:.72rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.wh__h span{opacity:.6; letter-spacing:0}
.wh__sub{margin:-.35rem 0 .75rem; font-size:.76rem; color:var(--dim)} .wh__sub--flat{margin:.3rem 0 0}
.wh__hrow{display:flex; align-items:center; justify-content:space-between; gap:.75rem; margin-bottom:.75rem} .wh__hrow .wh__h{margin:0}
.wh__filters{display:flex; flex-wrap:wrap; gap:.35rem; margin-bottom:.75rem} .wh__filters a{text-decoration:none}
.wh__filters .ico{width:12px; height:12px; vertical-align:-1px}
.wh__log{list-style:none; margin:0; padding:0}
.wh__log li{display:grid; grid-template-columns:8.5rem 7.5rem minmax(0,1.6fr) 4.5rem 4.5rem minmax(0,1.4fr); gap:.75rem; align-items:center; padding:.55rem .2rem; border-top:1px solid var(--line); font-size:.82rem}
.wh__log li:first-child{border-top:0}
.wh__t{font-size:.72rem; color:var(--dim)}
.wh__k{white-space:nowrap; font-size:.68rem; font-weight:600; letter-spacing:.04em; text-transform:uppercase; padding:.15rem .45rem; border-radius:6px; justify-self:start; border:1px solid var(--line); color:var(--muted)}
.wh__k.k-order{color:var(--brand)} .wh__k.k-in, .wh__k.k-back{color:var(--good, #6fbf73)} .wh__k.k-count{color:var(--accent)}
.wh__lname{min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wh__lname a{color:var(--fg); text-decoration:none} .wh__lname a:hover{color:var(--brand)}
.wh__d{text-align:right; font-weight:600} .wh__d.is-in{color:var(--good, #6fbf73)}
.wh__after{text-align:right; color:var(--muted)}
.wh__note{font-size:.76rem; color:var(--muted); min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.wh__empty{margin:0; font-size:.84rem; color:var(--dim)}
@media (max-width:700px){
  .strip.wh__strip{display:grid; grid-template-columns:1fr 1fr; gap:.75rem}
  .strip.wh__strip .stat{border:0; padding:0}
  .wh__log li{grid-template-columns:minmax(0,1fr) auto; row-gap:.15rem}
  .wh__t{grid-column:1} .wh__k{grid-column:2; grid-row:1} .wh__lname{grid-column:1} .wh__d{grid-column:2} .wh__after{display:none} .wh__note{grid-column:1/-1}
}
`;

const STYLE = `
.cs__cols{display:grid; grid-template-columns:minmax(0,1.55fr) minmax(19rem,1fr); gap:1.25rem; align-items:start}
.cs__side{position:sticky; top:1rem; display:flex; flex-direction:column; gap:1.25rem}
@media (max-width:1100px){.cs__cols{grid-template-columns:minmax(0,1fr)} .cs__side{position:static; order:-1}}

/* Header of the list: title, search, add. */
.cs__top{display:flex; align-items:center; gap:.75rem; flex-wrap:wrap; margin-bottom:.9rem}
.cs__top .wh__h{margin:0; flex:1 1 auto}
.cs__search{position:relative; display:flex; align-items:center; flex:1 1 15rem; max-width:22rem}
.cs__search .ico{position:absolute; left:.75rem; width:16px; height:16px; color:var(--dim); pointer-events:none}
.cs__search input{width:100%; font:inherit; font-size:.86rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:11px; min-height:44px; padding:.45rem .8rem .45rem 2.3rem; transition:border-color .18s, box-shadow .18s}
.cs__search input:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 22%, transparent)}
.cs__btn{display:inline-flex; align-items:center; gap:.4rem; font:inherit; font-size:.82rem; font-weight:500; min-height:44px; padding:.35rem 1rem; border-radius:11px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg); cursor:pointer; transition:border-color .18s, color .18s}
.cs__btn .ico{width:16px; height:16px}
.cs__btn:hover, .cs__btn[aria-expanded="true"]{border-color:var(--brand); color:var(--brand)}

/* One shop: a quiet row that opens in place. */
.cs__list{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.4rem}
.cs__store{border:1px solid transparent; border-radius:14px; transition:background-color .18s, border-color .18s}
.cs__store:hover{background:color-mix(in srgb, var(--fg) 3%, transparent)}
.cs__store.is-open{background:var(--panel-2); border-color:var(--line)}
.cs__store[hidden]{display:none}
.cs__head{display:grid; grid-template-columns:2.6rem minmax(0,1fr) 12.4rem 3.6rem 1.5rem; gap:.85rem; align-items:center; padding:.65rem .75rem; cursor:pointer}
.cs__mono{display:grid; place-items:center; width:2.6rem; height:2.6rem; border-radius:12px; font-size:.78rem; font-weight:600; letter-spacing:.04em;
  color:var(--brand); background:color-mix(in srgb, var(--brand) 12%, transparent); border:1px solid color-mix(in srgb, var(--brand) 22%, transparent)}
.cs__who{display:flex; flex-direction:column; gap:.2rem; min-width:0}
.cs__name{all:unset; font-size:.92rem; font-weight:500; color:var(--fg); cursor:pointer; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.cs__name:focus-visible{outline:2px solid var(--brand); outline-offset:3px; border-radius:4px}
.cs__addr{display:flex; align-items:center; gap:.3rem; font-size:.74rem; color:var(--dim); min-width:0}
.cs__addr .ico{width:13px; height:13px; flex:none}
.cs__addr span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.cs__units{display:flex; flex-direction:column; align-items:flex-end; line-height:1.1}
.cs__units b{font-size:1.05rem; font-weight:600; color:var(--good); font-variant-numeric:tabular-nums}
.cs__units small{font-size:.62rem; color:var(--dim)}
.cs__units.is-zero b{color:var(--dim)} .cs__units.is-short b{color:var(--bad)}
.cs__chev{display:grid; place-items:center; color:var(--dim); transition:transform .2s var(--ease-out, ease)}
.cs__chev .ico{width:16px; height:16px}
.cs__store.is-open .cs__chev{transform:rotate(90deg); color:var(--fg)}

/* The phone: one format, one tap to WhatsApp. */
.cs__wa{display:inline-flex; align-items:center; gap:.45rem; min-height:36px; padding:.3rem .75rem .3rem .6rem; border-radius:999px; font-size:.78rem; white-space:nowrap;
  color:#5fd38a; background:color-mix(in srgb, #25D366 10%, transparent); border:1px solid color-mix(in srgb, #25D366 28%, transparent); text-decoration:none;
  transition:background-color .18s, border-color .18s, color .18s}
a.cs__wa:hover{background:color-mix(in srgb, #25D366 18%, transparent); border-color:color-mix(in srgb, #25D366 50%, transparent); color:#7be3a2}
a.cs__wa:focus-visible{outline:2px solid #25D366; outline-offset:2px}
.cs__wa .ico{width:15px; height:15px; flex:none}
.cs__phone{display:flex; justify-content:flex-start; min-width:0}
.cs__wa--sm{min-height:30px; font-size:.74rem; padding:.2rem .6rem .2rem .5rem}
.cs__wa--bad{color:var(--warn); background:color-mix(in srgb, var(--warn) 10%, transparent); border-color:color-mix(in srgb, var(--warn) 30%, transparent)}
.cs__wa--none{color:var(--dim); background:none; border-color:var(--line)}

.cs__body{padding:.15rem .9rem .95rem 4.2rem; display:flex; flex-direction:column; gap:.8rem}
.cs__body[hidden]{display:none}
.cs__stock{list-style:none; margin:0; padding:0; display:grid; grid-template-columns:repeat(auto-fill, minmax(13.5rem, 1fr)); gap:.4rem}
.cs__stock li{display:grid; grid-template-columns:minmax(0,1fr) auto; grid-template-rows:auto auto; column-gap:.75rem; align-items:center; padding:.55rem .75rem; border-radius:10px; border:1px solid var(--line); background:var(--panel)}
.cs__iname{font-size:.82rem; line-height:1.3; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
.cs__icode{font-size:.68rem; grid-row:2}
.cs__stock b{grid-row:1 / span 2; grid-column:2; font-size:1.1rem; font-weight:600; font-variant-numeric:tabular-nums}
.cs__stock li.is-short{border-color:color-mix(in srgb, var(--bad) 45%, var(--line))} .cs__stock li.is-short b{color:var(--bad)}
.cs__empty{margin:0; font-size:.8rem; color:var(--dim)}
.cs__links{display:flex; flex-wrap:wrap; gap:.3rem}
.cs__lnk{display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.78rem; min-height:40px; padding:.25rem .75rem; border-radius:999px; border:1px solid transparent; background:none; color:var(--muted); text-decoration:none; cursor:pointer; transition:color .18s, border-color .18s}
.cs__lnk .ico{width:15px; height:15px}
.cs__lnk:hover, .cs__lnk[aria-expanded="true"]{color:var(--brand); border-color:var(--line)}
.cs__lnk:focus-visible, .cs__btn:focus-visible, .cs__x:focus-visible, .cs__addln:focus-visible{outline:2px solid var(--brand); outline-offset:2px}

/* Forms. */
.cs__form{display:flex; flex-direction:column; gap:.75rem; padding:.9rem; border-radius:12px; background:var(--panel); border:1px solid color-mix(in srgb, var(--brand) 35%, var(--line))}
.cs__form[hidden]{display:none}
.cs__form--add{margin-bottom:.9rem; background:var(--panel-2)}
.cs__grid{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:.7rem}
.cs__f{display:flex; flex-direction:column; gap:.3rem; font-size:.72rem; font-weight:500; letter-spacing:.02em; color:var(--muted); min-width:0}
.cs__f--wide{grid-column:1 / -1}
.cs__f input, .cs__f select, .cs__f textarea, .cs__line select, .cs__line input{font:inherit; font-size:.88rem; font-weight:400; letter-spacing:0; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:10px; min-height:44px; padding:.45rem .7rem; width:100%; min-width:0; transition:border-color .18s, box-shadow .18s}
.cs__f textarea{resize:vertical; min-height:3.6rem; line-height:1.5}
.cs__f select, .cs__line select{cursor:pointer}
.cs__f input:focus-visible, .cs__f select:focus-visible, .cs__f textarea:focus-visible, .cs__line select:focus-visible, .cs__line input:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 22%, transparent)}
.cs__hint{font-size:.68rem; font-weight:400; color:var(--dim)} .cs__hint.is-bad{color:var(--warn)} .cs__hint.is-ok{color:#5fd38a}
.cs__seg{display:inline-flex; gap:2px; padding:3px; border:1px solid var(--line); border-radius:11px; margin:0; background:var(--panel-2); align-self:flex-start}
.cs__seg label{display:inline-flex; align-items:center; min-height:38px; padding:.2rem .9rem; border-radius:8px; font-size:.8rem; color:var(--muted); cursor:pointer; transition:background-color .18s, color .18s}
.cs__seg input{position:absolute; opacity:0; pointer-events:none}
.cs__seg label:has(input:checked){background:var(--panel); color:var(--fg); box-shadow:0 1px 0 color-mix(in srgb, var(--fg) 6%, transparent) inset}
.cs__seg label:has(input:focus-visible){outline:2px solid var(--brand); outline-offset:1px}
.cs__note{margin:0; font-size:.74rem; color:var(--dim)}
.cs__foot{display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; justify-content:flex-end}
.cs__grow{flex:1}
.cs__primary{display:inline-flex; align-items:center; justify-content:center; gap:.45rem; font:inherit; font-size:.84rem; font-weight:600; min-height:44px; padding:.4rem 1.25rem; border-radius:11px; border:1px solid var(--brand); background:var(--brand); color:var(--bg, #0f1512); cursor:pointer; transition:filter .18s, transform .18s}
.cs__primary:hover{filter:brightness(1.08)} .cs__primary:active{transform:translateY(1px)}
.cs__primary:focus-visible{outline:2px solid var(--brand); outline-offset:3px}
.cs__primary .ico{width:16px; height:16px}
.cs__primary--block{width:100%; margin-top:.2rem}
.cs__primary[disabled]{opacity:.6; cursor:progress}
.cs__ghost{display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.82rem; min-height:44px; padding:.35rem 1rem; border-radius:11px; border:1px solid var(--line); background:none; color:var(--muted); cursor:pointer; transition:color .18s, border-color .18s}
.cs__ghost:hover{color:var(--fg)} .cs__ghost .ico{width:15px; height:15px}
.cs__del:hover{color:var(--bad); border-color:color-mix(in srgb, var(--bad) 45%, var(--line))}

/* Sending goods out: the one form that is always open. */
.cs__send{border-top:2px solid color-mix(in srgb, var(--brand) 55%, var(--line)); padding:1.15rem 1.15rem 1rem}
.cs__sendh{display:flex; gap:.8rem; align-items:flex-start; margin-bottom:1rem}
.cs__sendh .wh__h{margin:0}
.cs__sendi{display:grid; place-items:center; width:2.5rem; height:2.5rem; flex:none; border-radius:12px; color:var(--brand); background:color-mix(in srgb, var(--brand) 12%, transparent)}
.cs__sendi .ico{width:18px; height:18px}
.cs__sendf{display:flex; flex-direction:column; gap:.85rem}
.cs__lines{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.4rem}
.cs__line{display:grid; grid-template-columns:minmax(0,1fr) 5.2rem 44px; gap:.4rem; align-items:center}
.cs__line input{text-align:right}
.cs__x{display:grid; place-items:center; width:44px; height:44px; border-radius:10px; border:1px solid transparent; background:none; color:var(--dim); cursor:pointer; transition:color .18s, border-color .18s}
.cs__x:hover{color:var(--bad); border-color:color-mix(in srgb, var(--bad) 40%, var(--line))}
.cs__x .ico{width:16px; height:16px}
.cs__addln{align-self:flex-start; display:inline-flex; align-items:center; gap:.35rem; margin-top:.4rem; font:inherit; font-size:.8rem; min-height:40px; padding:.3rem .85rem; border-radius:999px; border:1px dashed var(--line); background:none; color:var(--brand); cursor:pointer}
.cs__addln:hover{border-color:var(--brand)} .cs__addln .ico{width:15px; height:15px}
.cs__fine{margin:.9rem 0 0; padding-top:.85rem; border-top:1px solid var(--line); font-size:.74rem; line-height:1.55; color:var(--dim)}
.cs__fine a{color:var(--brand)}
.cs__none{margin:.5rem .2rem; font-size:.84rem; color:var(--dim)}

@media (max-width:700px){
  .cs__head{grid-template-columns:2.4rem minmax(0,1fr) auto; row-gap:.5rem}
  .cs__phone{grid-column:2 / -1; grid-row:2} .cs__chev{display:none}
  .cs__units{grid-column:3; grid-row:1}
  .cs__body{padding:.1rem .75rem .9rem}
  .cs__grid{grid-template-columns:minmax(0,1fr)}
}
@media (prefers-reduced-motion:reduce){.cs *{transition:none !important}}
`;

const SCRIPT = `
(function () {
  // A shop row opens in place; one open at a time. Clicks on its WhatsApp link, its forms
  // or its buttons are theirs, not the row's.
  var stores = Array.prototype.slice.call(document.querySelectorAll('[data-store]'));
  function setOpen(li, on) {
    li.classList.toggle('is-open', on);
    li.querySelector('.cs__body').hidden = !on;
    li.querySelector('.cs__name').setAttribute('aria-expanded', String(on));
  }
  stores.forEach(function (li) {
    li.querySelector('[data-toggle]').addEventListener('click', function (e) {
      if (e.target.closest('a') || (e.target.closest('button') && !e.target.closest('.cs__name'))) return;
      var on = !li.classList.contains('is-open');
      stores.forEach(function (o) { if (o !== li) setOpen(o, false); });
      setOpen(li, on);
    });
    // Tarik / opname and Ubah data: one pane at a time inside the shop.
    li.querySelectorAll('[data-open]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var pane = li.querySelector('[data-pane="' + btn.dataset.open + '"]'), show = pane.hidden;
        li.querySelectorAll('[data-pane]').forEach(function (p) { p.hidden = true; });
        li.querySelectorAll('[data-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
        pane.hidden = !show; btn.setAttribute('aria-expanded', String(show));
        if (show) { var f = pane.querySelector('select, input:not([type=hidden])'); if (f) f.focus(); }
      });
    });
    li.querySelectorAll('[data-close]').forEach(function (b) {
      b.addEventListener('click', function () { var f = b.closest('form'); f.reset(); f.hidden = true; });
    });
    var move = li.querySelector('[data-pane="move"]');
    if (move) move.addEventListener('change', function () {
      var k = move.querySelector('[name=kind]:checked').value;
      move.querySelector('[data-qty-label]').textContent = k === 'count' ? 'Quantity at shop now' : 'Quantity pulled back';
      move.querySelector('[data-move-note]').textContent = k === 'count'
        ? 'The shop figure is replaced by the count. The warehouse shelf does not change.'
        : 'Goods go back to the warehouse shelf and come off the shop.';
    });
  });
  var opened = document.querySelector('.cs__store.is-open');
  if (opened) opened.scrollIntoView({ block: 'center' });

  // Search: name, address or number, as typed.
  var search = document.querySelector('[data-search]'), none = document.querySelector('[data-none]');
  if (search) search.addEventListener('input', function () {
    var q = search.value.trim().toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\\s+/g, ' '), shown = 0;
    stores.forEach(function (li) {
      var hay = li.dataset.q.replace(/[^a-z0-9 ]+/g, ' ');
      var hit = !q || q.split(' ').every(function (w) { return hay.indexOf(w) >= 0; });
      li.hidden = !hit; if (hit) shown++;
    });
    none.hidden = shown > 0;
  });

  // New shop.
  var add = document.querySelector('[data-add-store]'), openAdd = document.querySelector('[data-open-add]');
  if (add && openAdd) {
    openAdd.addEventListener('click', function () {
      var show = add.hidden; add.hidden = !show; openAdd.setAttribute('aria-expanded', String(show));
      if (show) add.querySelector('[name=name]').focus();
    });
    add.querySelector('[data-close-add]').addEventListener('click', function () { add.reset(); add.hidden = true; openAdd.setAttribute('aria-expanded', 'false'); });
  }

  // The number, read back in the one format it will be kept in.
  document.querySelectorAll('[data-wa-input]').forEach(function (input) {
    var hint = input.parentNode.querySelector('[data-wa-hint]'), plain = hint.textContent;
    function read() {
      var raw = input.value.trim(), d = raw.replace(/[^0-9]/g, '');
      if (!raw) { hint.textContent = plain; hint.className = 'cs__hint'; input.setCustomValidity(''); return; }
      var foreign = raw.charAt(0) === '+' && d.indexOf('62') !== 0;
      if (!foreign) { if (d.indexOf('62') === 0) d = d.slice(2); else if (d.charAt(0) === '0') d = d.slice(1); }
      var ok = foreign ? d.length >= 8 && d.length <= 15 : /^[1-9][0-9]{7,11}$/.test(d);
      input.setCustomValidity(ok ? '' : 'Invalid phone number - example: 0812-3456-7890');
      if (!ok) { hint.textContent = 'Invalid number'; hint.className = 'cs__hint is-bad'; return; }
      var g = [d.slice(0, 3)].concat(d.slice(3).match(/.{1,4}/g) || []);
      if (g.length > 2 && g[g.length - 1].length === 1) g.splice(-2, 2, g[g.length - 2] + g[g.length - 1]);
      var shown = foreign ? '+' + d : '+62 ' + g.join('-');
      hint.textContent = 'Saved as ' + shown; hint.className = 'cs__hint is-ok';
    }
    input.addEventListener('input', read); read();
  });

  // Sending: rows of item + quantity.
  var send = document.querySelector('[data-send]');
  if (send) {
    var rows = send.querySelector('[data-rows]'), blank = rows.firstElementChild.cloneNode(true);
    send.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-add')) { var r = blank.cloneNode(true); rows.appendChild(r); r.querySelector('select').focus(); }
      else if (t.hasAttribute('data-del')) {
        if (rows.children.length > 1) t.closest('.cs__line').remove();
        else { var only = t.closest('.cs__line'); only.querySelector('select').value = ''; only.querySelector('input').value = ''; }
      }
    });
  }
})();
`;
