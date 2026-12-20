import { shell, svg, escape } from '../dashboard-page.js';
import { can } from '../users.js';
import { KINDS, VARIANT_MAP, itemStatus, rupiahText, giftsFor } from '../agent/catalog.js';
import { statusText, trackerText } from '../order-status.js';
import { isOffered } from '../agent/catalog.js';

/**
 * The AI Agent tab: what the WhatsApp bot on Qontak is allowed to say about prices and
 * offers, and the one place the team changes it.
 *
 * Left is what people edit - free shipping, promos, vouchers, gifts - each with where it
 * stands today in WITA. Right is exactly what the bot receives on its next call, built by
 * the same function the endpoint uses, so "what will the bot say" is never a guess.
 *
 * Every change asks first through the house confirmation dialog, with the actual name and
 * number in the question; deleting asks in the danger tone.
 */

/* Heroicons (outline, 24px) the shared icon set does not carry. */
const ICONS = {
  truck: '<path d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-2.25m0-11.177v-.958c0-.568-.422-1.048-.987-1.106a48.554 48.554 0 0 0-10.026 0 1.106 1.106 0 0 0-.987 1.106v7.635m12-6.677v6.677m0 4.5v-4.5m0 0h-12"/>',
  promos: '<path d="M10.34 15.84c-.688-.06-1.386-.09-2.09-.09H7.5a4.5 4.5 0 1 1 0-9h.75c.704 0 1.402-.03 2.09-.09m0 9.18c.253.962.584 1.892.985 2.783.247.55.06 1.21-.463 1.511l-.657.38c-.551.318-1.26.117-1.527-.461a20.845 20.845 0 0 1-1.44-4.282m3.102.069a18.03 18.03 0 0 1-.59-4.59c0-1.586.205-3.124.59-4.59m0 9.18a23.848 23.848 0 0 1 8.835 2.535M10.34 6.66a23.847 23.847 0 0 0 8.835-2.535m0 0A23.74 23.74 0 0 0 18.795 3m.38 1.125a23.91 23.91 0 0 1 1.014 5.395m-1.014 8.855c-.118.38-.245.754-.38 1.125m.38-1.125a23.91 23.91 0 0 0 1.014-5.395m0-3.46c.495.413.811 1.035.811 1.73 0 .695-.316 1.317-.811 1.73m0-3.46a24.347 24.347 0 0 1 0 3.46"/>',
  vouchers: '<path d="M16.5 6v.75m0 3v.75m0 3v.75m0 3V18m-9-5.25h5.25M7.5 15h3M3.375 5.25c-.621 0-1.125.504-1.125 1.125v3.026a2.999 2.999 0 0 1 0 5.198v3.026c0 .621.504 1.125 1.125 1.125h17.25c.621 0 1.125-.504 1.125-1.125v-3.026a2.999 2.999 0 0 1 0-5.198V6.375c0-.621-.504-1.125-1.125-1.125H3.375Z"/>',
  gifts: '<path d="M21 11.25v8.25a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 1 0 9.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1 1 14.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z"/>',
  bot: '<path d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"/>',
  copy: '<path d="M15.75 17.25v3.375c0 .621-.504 1.125-1.125 1.125h-9.75a1.125 1.125 0 0 1-1.125-1.125V7.875c0-.621.504-1.125 1.125-1.125H6.75a9.06 9.06 0 0 1 1.5.124m7.5 10.376h3.375c.621 0 1.125-.504 1.125-1.125V11.25c0-4.46-3.243-8.161-7.5-8.876a9.06 9.06 0 0 0-1.5-.124H9.375c-.621 0-1.125.504-1.125 1.125v3.5m7.5 10.375H9.375a1.125 1.125 0 0 1-1.125-1.125v-9.25m12 6.625v-1.875a3.375 3.375 0 0 0-3.375-3.375h-1.5a1.125 1.125 0 0 1-1.125-1.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H9.75"/>',
  key: '<path d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z"/>',
  lock: '<path d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75a2.25 2.25 0 0 0-2.25 2.25v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/>',
  eye: '<path d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"/><path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/>',
  link: '<path d="M13.19 8.688a4.5 4.5 0 0 1 1.242 7.244l-4.5 4.5a4.5 4.5 0 0 1-6.364-6.364l1.757-1.757m13.35-.622 1.757-1.757a4.5 4.5 0 0 0-6.364-6.364l-4.5 4.5a4.5 4.5 0 0 0 1.242 7.244"/>',
};
const ico = (name, cls = '') =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

const KIND_COPY = {
  promos: { title: 'Promo', hint: 'Discounts that need no special code, e.g. a first-purchase discount.', empty: 'No promos yet. The bot answers that no promo is running.' },
  vouchers: { title: 'Voucher', hint: 'Codes the buyer types into the discount field at checkout.', empty: 'No vouchers yet. The bot mentions no codes.' },
  gifts: { title: 'Gifts', hint: 'Free items with certain purchases. The bot names the products they apply to.', empty: 'No gifts yet. The bot answers that no gift is running.' },
};

const PRODUCT_NAME = Object.fromEntries(VARIANT_MAP.map((row) => [row.key, row.name]));

/** "2026-11-30" → "30 Nov 2026". Read as a calendar date, never shifted by a zone. */
const day = (value) => (value
  ? new Date(`${value}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  : '');

const when = (epochSeconds) => (epochSeconds
  ? new Date(epochSeconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Makassar' })
  : '');

function period(item) {
  if (item.starts_at && item.ends_at) return `${day(item.starts_at)} – ${day(item.ends_at)}`;
  if (item.ends_at) return `until ${day(item.ends_at)}`;
  if (item.starts_at) return `from ${day(item.starts_at)}`;
  return 'tanpa batas waktu';
}

const STATUS = {
  active: { tone: 'good', label: 'Active', note: 'sent to the bot' },
  scheduled: { tone: 'info', label: 'Scheduled', note: 'not sent yet' },
  expired: { tone: 'off', label: 'Ended', note: 'not sent' },
};

const hidden = (csrf, action) =>
  `<input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="view" value="agent"><input type="hidden" name="action" value="${action}">`;

function itemCard({ kind, item, today, csrf, editable }) {
  const status = itemStatus(item, today);
  const s = STATUS[status];
  const one = KINDS[kind].one;
  const products = kind === 'gifts' && item.applies_to?.length
    ? `<p class="ag-it__meta">${ico('gifts')}<span>For: ${item.applies_to.map((key) => escape(PRODUCT_NAME[key] ?? key)).join(', ')}</span></p>`
    : kind === 'gifts' ? `<p class="ag-it__meta">${ico('gifts')}<span>For all products</span></p>` : '';
  const link = item.url
    ? `<p class="ag-it__meta">${ico('link')}<a href="${escape(item.url)}" target="_blank" rel="noopener noreferrer">${escape(item.url.replace(/^https:\/\//, ''))}</a></p>`
    : '';
  const actions = editable ? `<div class="ag-it__acts">
      <button class="ag-btn" type="button" data-ag-edit data-kind="${kind}" data-item="${escape(JSON.stringify(item))}" aria-label="Edit ${escape(one)} ${escape(item.name)}">${svg('pencil')}<span>Edit</span></button>
      <form method="post" data-confirm-text="Delete ${escape(one)} &quot;${escape(item.name)}&quot;? ${status === 'active' ? 'The bot stops mentioning it from its next answer.' : 'It is not being sent to the bot right now.'}">
        ${hidden(csrf, 'agent_item_delete')}<input type="hidden" name="kind" value="${kind}"><input type="hidden" name="id" value="${escape(item.id)}">
        <button class="ag-btn ag-btn--bad um__act--bad" type="submit" aria-label="Delete ${escape(one)} ${escape(item.name)}">${svg('trash')}<span>Delete</span></button>
      </form>
    </div>` : '';
  return `<li class="ag-it ag-it--${status}">
    <div class="ag-it__head">
      <h4 class="ag-it__name">${escape(item.name)}</h4>
      <span class="ag-st ag-st--${s.tone}"><i aria-hidden="true"></i>${s.label}<span class="ag-st__n">· ${s.note}</span></span>
    </div>
    <div class="ag-it__row">
      ${item.code ? `<code class="ag-code">${escape(item.code)}</code>` : '<span class="ag-code ag-code--none">no code</span>'}
      <span class="ag-it__when">${escape(period(item))}</span>
    </div>
    <p class="ag-it__detail">${escape(item.detail)}</p>
    ${products}${link}
    ${actions}
  </li>`;
}

function kindSection({ kind, items, today, csrf, editable }) {
  const copy = KIND_COPY[kind];
  const active = items.filter((item) => itemStatus(item, today) === 'active').length;
  return `<section class="panel ag-sec" aria-labelledby="ag-h-${kind}">
    <header class="ag-sec__head">
      <span class="ag-sec__ico" aria-hidden="true">${ico(kind)}</span>
      <div class="ag-sec__t">
        <h3 id="ag-h-${kind}">${copy.title} <span class="ag-sec__count">${active} active of ${items.length}</span></h3>
        <p>${escape(copy.hint)}</p>
      </div>
      ${editable ? `<button class="ag-btn ag-btn--add" type="button" data-ag-new="${kind}">${svg('plus')}<span>Add ${escape(KINDS[kind].one)}</span></button>` : ''}
    </header>
    ${items.length
      ? `<ul class="ag-list">${items.map((item) => itemCard({ kind, item, today, csrf, editable })).join('')}</ul>`
      : `<p class="ag-empty">${escape(copy.empty)}</p>`}
  </section>`;
}

/**
 * Discount vouchers: Shopify's own code discounts, read-only. Nothing is created here; the team
 * makes and ends discounts in Shopify and this lists what the bot will be allowed to offer.
 * The search box filters the list already read from Shopify, as you type.
 */
const DC_STATUS = {
  active: { tone: 'good', label: 'Active' },
  scheduled: { tone: 'info', label: 'Scheduled' },
  expired: { tone: 'off', label: 'Ended' },
};
const DC_WHO = { everyone: 'For everyone', customers: 'For specific customers', segments: 'For a customer segment', restricted: 'Restricted audience' };
const DC_KIND = { amount_off: 'Amount off', buy_x_get_y: 'Buy X get Y', free_shipping: 'Free shipping', app: 'App discount', other: 'Discount' };

const dcWhen = (d) => (d.starts_at && d.ends_at ? `${day(d.starts_at)} – ${day(d.ends_at)}` : d.ends_at ? `until ${day(d.ends_at)}` : d.starts_at ? `from ${day(d.starts_at)}` : 'no end date');
const dcUsed = (d) => (d.usage_limit ? `${d.times_used} of ${d.usage_limit} used` : `${d.times_used} used`);
const dcSpent = (d) => Boolean(d.usage_limit && d.times_used >= d.usage_limit);

/** One code that is being sent to the AI agent (or was, and Shopify has since ended it). */
function sentRow({ pick, d, csrf, editable }) {
  const live = d && isOffered(d);
  const name = d?.name ?? pick.name ?? pick.code;
  const why = !d ? 'no longer in Shopify' : dcSpent(d) ? 'used up' : d.status === 'scheduled' ? 'not started yet' : 'ended in Shopify';
  const remove = editable ? `<form method="post" data-confirm-text="Stop sending ${escape(pick.code)} to the AI agent? It stops offering this code from its next answer.">
      ${hidden(csrf, 'agent_discount_remove')}<input type="hidden" name="id" value="${escape(pick.id)}">
      <button class="ag-btn ag-btn--bad um__act--bad" type="submit" aria-label="Stop sending ${escape(pick.code)} to the AI agent">${svg('trash')}<span>Remove</span></button>
    </form>` : '';
  return `<li class="ag-it ag-it--${live ? 'active' : 'expired'}">
    <div class="ag-it__head">
      <h4 class="ag-it__name">${escape(name)}</h4>
      <span class="ag-st ag-st--${live ? 'good' : 'warn'}"><i aria-hidden="true"></i>${live ? 'Sent to the AI agent' : `Not being sent<span class="ag-st__n">· ${escape(why)}</span>`}</span>
    </div>
    <div class="ag-it__row">
      <code class="ag-code">${escape(pick.code)}</code>
      ${d ? `<span class="ag-it__when">${escape(dcWhen(d))}</span>` : ''}
    </div>
    ${d?.summary ? `<p class="ag-it__detail">${escape(d.summary)}</p>` : ''}
    ${d ? `<p class="ag-it__meta"><span>${escape(DC_KIND[d.kind] ?? 'Discount')} &middot; ${escape(DC_WHO[d.audience] ?? DC_WHO.restricted)} &middot; ${escape(dcUsed(d))}</span></p>` : ''}
    ${pick.added_by?.name ? `<p class="ag-it__meta"><span>Added by ${escape(pick.added_by.name)}${pick.added_at ? `, ${escape(when(pick.added_at))}` : ''}</span></p>` : ''}
    ${remove}
  </li>`;
}

/** One code in the picker: a checkbox, and what it is, so nobody ticks a personal code by accident. */
function optionRow(d, i) {
  const off = dcSpent(d);
  const hay = [d.code, ...(d.codes ?? []), d.name, d.summary, DC_KIND[d.kind], DC_WHO[d.audience]].join(' ').toLowerCase();
  const personal = d.audience !== 'everyone';
  return `<li class="ag-dc__opt${off ? ' is-off' : ''}" data-dc data-hay="${escape(hay)}">
    <label>
      <input type="checkbox" name="id" value="${escape(d.id)}" data-code="${escape(d.code)}" data-restricted="${personal ? escape(DC_WHO[d.audience] ?? DC_WHO.restricted) : ''}"${off ? ' disabled' : ''}>
      <span class="ag-dc__txt">
        <span class="ag-dc__top"><code class="ag-code" id="ag-dc-code-${i}">${escape(d.code)}</code><span class="ag-dc__who${personal ? ' is-personal' : ''}">${escape(DC_WHO[d.audience] ?? DC_WHO.restricted)}</span>${off ? '<span class="ag-dc__who">Used up</span>' : ''}</span>
        <span class="ag-dc__name">${escape(d.name)}</span>
        ${d.summary ? `<span class="ag-dc__sum">${escape(d.summary)}</span>` : ''}
        <span class="ag-dc__sum">${escape(DC_KIND[d.kind] ?? 'Discount')} &middot; ${escape(dcWhen(d))} &middot; ${escape(dcUsed(d))}</span>
      </span>
    </label>
  </li>`;
}

function discountPicker({ choices, csrf }) {
  return `<dialog class="ag-ed ag-dcp" id="ag-dc-pick" aria-labelledby="ag-dc-title">
    <form method="post" class="ag-ed__form" id="ag-dc-form">
      ${hidden(csrf, 'agent_discount_add')}
      <header class="ag-ed__head">
        <span class="ag-sec__ico" aria-hidden="true">${ico('vouchers')}</span>
        <div><h2 id="ag-dc-title">Add discount to AI agent</h2><p>Codes read live from Shopify. Tick the ones the AI agent may offer; nothing is sent until you add it.</p></div>
        <button class="ag-x" type="button" data-dc-close aria-label="Close">${svg('close')}</button>
      </header>
      <div class="ag-ed__body">
        <div class="ag-dc__find"><input id="ag-dc-search" type="search" placeholder="Search code, name or what it does" autocomplete="off" aria-label="Search Shopify discount codes">
          <span class="ag-dc__n" id="ag-dc-n" aria-live="polite"></span></div>
        <ul class="ag-dc__list" id="ag-dc-list">${choices.map(optionRow).join('')}</ul>
        <p class="ag-empty" id="ag-dc-none" hidden>No discount code matches that.</p>
        ${choices.length ? '' : '<p class="ag-empty">Every active code in Shopify is already sent to the AI agent.</p>'}
      </div>
      <footer class="ag-ed__foot">
        <span class="ag-dc__sel" id="ag-dc-sel">0 selected</span>
        <button class="ag-btn" type="button" data-dc-close>Cancel</button>
        <button class="ag-go" type="submit" id="ag-dc-go" disabled>${svg('check')}<span>Add to AI agent</span></button>
      </footer>
    </form>
  </dialog>`;
}

function discountSection({ discounts = { status: 'not_configured', items: [] }, picks = [], shopAdminUrl = '', csrf = '', editable = false }) {
  const items = discounts.items ?? [];
  const byId = new Map(items.map((d) => [d.id, d]));
  const sent = picks.filter((p) => byId.get(p.id) && isOffered(byId.get(p.id))).length;
  const chosen = new Set(picks.map((p) => p.id));
  const choices = items.filter((d) => d.status === 'active' && !chosen.has(d.id));
  const open = shopAdminUrl
    ? `<a class="ag-btn" href="${escape(shopAdminUrl)}" target="_blank" rel="noopener noreferrer" title="Create or change discounts in Shopify">${ico('link')}<span>Open in Shopify</span></a>`
    : '';
  const add = editable && discounts.status === 'ok'
    ? `<button class="ag-btn ag-btn--add" type="button" id="ag-dc-open">${svg('plus')}<span>Add discount to AI agent</span></button>`
    : '';
  let body;
  if (discounts.status === 'ok') {
    body = picks.length
      ? `<ul class="ag-list" id="ag-dc-sent">${picks.map((pick) => sentRow({ pick, d: byId.get(pick.id), csrf, editable })).join('')}</ul>`
      : '<p class="ag-empty">No discount is sent to the AI agent. It answers that no code is running until you add one from your Shopify codes.</p>';
  } else if (discounts.status === 'no_access') {
    body = `<div class="alert">${svg('warn')}<span>Shopify has not given this app permission to read discounts. Add the <code>read_discounts</code> scope to the Omni Treelogy app in the Shopify Dev Dashboard (new version, then approve the update in the store), and the codes appear here. Until then the bot is told the codes are unknown, not that there are none.</span>
      <a class="alert__btn" href="?view=agent&amp;fresh=1">${svg('refresh')}Check again</a></div>`;
  } else if (discounts.status === 'not_configured') {
    body = `<div class="alert">${svg('warn')}<span>Shopify is not connected on this server, so no discount codes can be read.</span></div>`;
  } else {
    body = `<div class="alert">${svg('warn')}<span>Shopify could not be reached just now. The bot is told the codes are unknown until it can.</span>
      <a class="alert__btn" href="?view=agent&amp;fresh=1">${svg('refresh')}Try again</a></div>`;
  }
  return `<section class="panel ag-sec ag-dc" aria-labelledby="ag-h-discounts">
    <header class="ag-sec__head">
      <span class="ag-sec__ico" aria-hidden="true">${ico('vouchers')}</span>
      <div class="ag-sec__t">
        <h3 id="ag-h-discounts">Discount voucher <span class="ag-sec__count">${discounts.status === 'ok' ? `${sent} sent to the AI agent` : 'not read'}</span></h3>
        <p>Codes come from Shopify and are never typed here. Only the ones you add below are offered by the AI agent.</p>
      </div>
      ${open}${add}
    </header>
    ${body}
  </section>
  ${editable && discounts.status === 'ok' ? discountPicker({ choices, csrf }) : ''}`;
}


/** The shop's own details, as the bot answers "where are you" and "when are you open". A blank field is told to the bot as missing. */
const STORE_ROWS = [
  ['address', 'Address', 'text', 300], ['maps_url', 'Maps link', 'url', 300],
  ['open_hours', 'Store opening hours', 'text', 200], ['cs_hours', 'Customer service hours', 'text', 200],
  ['packing_hours', 'Packing hours', 'text', 200], ['sales_phone', 'Sales phone', 'text', 40],
];

function storeCard({ store, csrf, editable }) {
  const value = (field) => store?.[field] ?? '';
  const missing = STORE_ROWS.filter(([field]) => !value(field)).length;
  return `<section class="panel ag-sec ag-store" aria-labelledby="ag-h-store">
    <header class="ag-sec__head">
      <span class="ag-sec__ico" aria-hidden="true">${ico('truck')}</span>
      <div class="ag-sec__t">
        <h3 id="ag-h-store">Store info</h3>
        <p>Address, hours and phone the bot answers with. A blank field is sent as missing, and the bot passes the question to the team instead of guessing.</p>
      </div>
      <span class="ag-ship__now mono">${missing ? `${missing} blank` : 'complete'}</span>
    </header>
    ${editable ? `<form method="post" class="ag-store__form" id="ag-store" data-confirm="Save the store info? The WhatsApp bot uses it in its next answer.">
      ${hidden(csrf, 'agent_store')}
      ${STORE_ROWS.map(([field, label, type, max]) => `<div class="fld"><label for="ag-s-${field}">${label}</label><input id="ag-s-${field}" name="${field}" type="${type}" maxlength="${max}" value="${escape(value(field))}"></div>`).join('')}
      <button class="ag-go" type="submit">${svg('check')}<span>Save</span></button>
    </form>` : `<p class="ag-empty">${missing ? `${missing} fields blank` : 'All filled in'}</p>`}
  </section>`;
}

function shippingCard({ shipping, csrf, editable }) {
  return `<section class="panel ag-sec ag-ship" aria-labelledby="ag-h-ship">
    <header class="ag-sec__head">
      <span class="ag-sec__ico" aria-hidden="true">${ico('truck')}</span>
      <div class="ag-sec__t">
        <h3 id="ag-h-ship">Free shipping</h3>
        <p>The spend threshold the bot quotes when a buyer asks about shipping.</p>
      </div>
      <span class="ag-ship__now mono">${escape(rupiahText(shipping.min_amount))}</span>
    </header>
    ${editable ? `<form method="post" class="ag-ship__form" id="ag-ship" data-confirm="Save free shipping?" data-was="${shipping.min_amount}">
      ${hidden(csrf, 'agent_shipping')}
      <div class="fld">
        <label for="ag-min">Minimum spend</label>
        <div class="ag-rp"><span aria-hidden="true">Rp</span><input id="ag-min" name="min_amount" type="number" inputmode="numeric" min="0" max="100000000" step="1000" required value="${shipping.min_amount}"></div>
      </div>
      <div class="fld ag-ship__scope">
        <label for="ag-scope">Applies to</label>
        <input id="ag-scope" name="scope" type="text" required maxlength="200" value="${escape(shipping.scope)}">
      </div>
      <button class="ag-go" type="submit">${svg('check')}<span>Save</span></button>
    </form>` : `<p class="ag-empty">${escape(shipping.scope)}</p>`}
  </section>`;
}

/**
 * The gifts on one product row. A gift belongs to the variant it comes with, so it is
 * edited right here; the bot gets it as the row's `gift` and in `gifts`.
 */
function rowGifts({ key, name, gifts, today, editable }) {
  const own = giftsFor(gifts, key);
  const chips = own.map((g) => {
    const status = itemStatus(g, today);
    const s = STATUS[status];
    const when = g.ends_at || g.starts_at ? ` · ${period(g)}` : '';
    const label = `<span class="ag-gift__ico">${ico('gifts')}</span><span class="ag-gift__t">${escape(g.name)}</span>${status === 'active' ? '' : `<span class="ag-gift__st">${s.label}</span>`}`;
    return editable
      ? `<button type="button" class="ag-gift ag-gift--${status}" data-ag-edit data-kind="gifts" data-item="${escape(JSON.stringify(g))}" data-for="${key}" data-variant="${escape(name)}"
          title="${escape(`${s.label} - ${s.note}${when}`)}" aria-label="Edit gift ${escape(g.name)} for ${escape(name)}">${label}${svg('pencil')}</button>`
      : `<span class="ag-gift ag-gift--${status}" title="${escape(`${s.label} - ${s.note}${when}`)}">${label}</span>`;
  }).join('');
  const add = editable
    ? `<button type="button" class="ag-gift ag-gift--add" data-ag-new="gifts" data-for="${key}" data-variant="${escape(name)}" aria-label="Add gift for ${escape(name)}">${svg('plus')}<span>Gift</span></button>`
    : '';
  return chips || add ? `<span class="ag-gifts">${chips}${own.length ? '' : add}</span>` : '';
}

function previewPanel({ catalog, warnings, endpoint, keyed, today, gifts, editable }) {
  if (catalog.status !== 200) {
    return `<section class="panel ag-bot" aria-labelledby="ag-h-bot">
      <header class="ag-bot__head"><h3 id="ag-h-bot">${ico('bot')}What the bot reads</h3></header>
      <div class="alert">${svg('warn')}<span>treelogy.com/products.json is unreachable. The bot currently receives <code>catalog_unavailable</code> and is told not to guess prices.</span>
        <a class="alert__btn" href="?view=agent&amp;fresh=1">${svg('refresh')}Try again</a></div>
      <div class="ag-bot__scroll"><table class="ag-p">
        <thead><tr><th>Products &amp; gifts</th></tr></thead>
        <tbody>${VARIANT_MAP.map((row) => `<tr><td><span class="ag-p__n">${escape(row.name)}</span><span class="ag-p__k mono">${escape(row.key)}</span>${rowGifts({ key: row.key, name: row.name, gifts, today, editable })}</td></tr>`).join('')}</tbody>
      </table></div>
    </section>`;
  }
  const body = catalog.body;
  const json = JSON.stringify(body, null, 2);
  const size = Buffer.byteLength(JSON.stringify(body));
  const rows = body.products.map((p) => `<tr class="${p.available ? '' : 'is-off'}">
      <td><span class="ag-p__n">${escape(p.name)}</span><span class="ag-p__k mono">${escape(p.key)}</span>${rowGifts({ key: p.key, name: p.name, gifts, today, editable })}</td>
      <td class="num nowrap"><span class="ag-p__price mono">${p.price_text ? escape(p.price_text) : '—'}</span>${p.compare_at_price_text ? `<s class="ag-p__was mono" aria-label="original price">${escape(p.compare_at_price_text)}</s>` : ''}</td>
      <td class="num"><span class="ag-st ag-st--${p.available ? 'good' : 'bad'}"><i aria-hidden="true"></i>${p.available ? 'In stock' : 'Sold out'}</span></td>
    </tr>`).join('');
  const warn = warnings.length
    ? `<div class="alert alert--soft">${svg('warn')}<span>${warnings.length} variants did not match by pinned ID (${warnings.map((w) => escape(w.key)).join(', ')}). ${warnings.some((w) => w.how !== 'title') ? 'Those not found are sent as sold out with no price.' : 'Matched by title; update VARIANT_MAP.'}</span></div>`
    : '';
  const curl = `curl -s ${endpoint}${keyed ? ' \\\n  -H "x-api-key: $CATALOG_API_KEY"' : ''}`;
  return `<section class="panel ag-bot" aria-labelledby="ag-h-bot">
    <header class="ag-bot__head">
      <div>
        <h3 id="ag-h-bot">${ico('bot')}What the bot reads now</h3>
        <p>Today ${escape(day(today))} (WITA) &middot; prices from treelogy.com, refreshed every minute &middot; gifts are attached per variant in this table</p>
      </div>
      <a class="ag-btn" href="?view=agent&amp;fresh=1" title="Re-fetch prices from treelogy.com">${svg('refresh')}<span>Fetch prices</span></a>
    </header>
    ${warn}
    <div class="ag-bot__scroll"><table class="ag-p">
      <thead><tr><th>Product</th><th class="num">Price</th><th class="num">Stock</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <details class="ag-json">
      <summary><span>Payload JSON</span><span class="ag-json__size mono">${(size / 1024).toFixed(1)} KB</span></summary>
      <div class="ag-json__box">
        <button class="ag-copy" type="button" data-copy="#ag-json-pre" aria-label="Copy JSON payload">${ico('copy')}<span>Copy</span></button>
        <pre id="ag-json-pre" class="mono" tabindex="0">${escape(json)}</pre>
      </div>
    </details>
  </section>
  <section class="panel ag-qontak" aria-labelledby="ag-h-qontak">
    <h3 id="ag-h-qontak">${ico('link')}Qontak connection</h3>
    <dl class="ag-kv">
      <div><dt>Action</dt><dd><code>get_catalog</code> &middot; GET, no parameters</dd></div>
      <div><dt>URL</dt><dd class="ag-kv__copy"><code id="ag-url">${escape(endpoint)}</code><button class="ag-copy ag-copy--sm" type="button" data-copy="#ag-url" aria-label="Copy endpoint URL">${ico('copy')}</button></dd></div>
      <div><dt>Key</dt><dd>${keyed
        ? `<span class="ag-st ag-st--good"><i aria-hidden="true"></i>Locked</span> <code>x-api-key</code> header required`
        : '<span class="ag-st ag-st--warn"><i aria-hidden="true"></i>Open</span> <code>CATALOG_API_KEY</code> is not set on the server'}</dd></div>
    </dl>
    <div class="ag-json__box ag-curl">
      <button class="ag-copy" type="button" data-copy="#ag-curl" aria-label="Copy curl command">${ico('copy')}<span>Copy</span></button>
      <pre id="ag-curl" class="mono">${escape(curl)}</pre>
    </div>
  </section>`;
}

/**
 * The API keys the Qontak actions send. The page never carries a value: it says whether
 * each key is set, and "Show keys" asks the server, which wants the asker's own password
 * (see src/agent/reveal-keys.js). A revealed key lives in this page's memory for thirty
 * seconds, then is wiped again.
 */
const ACTIONS = [
  { name: 'get_catalog', method: 'GET', path: '/api/catalog', key: 'catalog' },
  { name: 'check_shipping', method: 'POST', path: '/api/checkout-quote', key: 'payment' },
  { name: 'create_payment_link', method: 'POST', path: '/api/payment-link', key: 'payment' },
  { name: 'check_payment', method: 'GET', path: '/api/payment-link?ref=… (or ?phone=…)', key: 'payment' },
  { name: 'get_order_status', method: 'POST', path: '/api/order-status', key: 'payment' },
  { name: 'change_order', method: 'POST', path: '/api/order-change-request', key: 'payment' },
  { name: 'create_support_ticket', method: 'POST', path: '/api/support-ticket', key: 'payment' },
];

function keysPanel({ keys = [], canReveal, endpoint, csrf }) {
  const base = String(endpoint ?? '').replace(/\/api\/catalog$/, '');
  const rows = keys.map((k) => `<li class="ag-key" data-key="${escape(k.id)}">
      <div class="ag-key__top"><span class="ag-key__n">${escape(k.label)}</span><code class="ag-key__h">${escape(k.header)}</code></div>
      <div class="ag-key__v">${k.set
        ? `<code class="ag-key__val" data-mask aria-label="Hidden">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</code>
           <button class="ag-copy ag-copy--sm" type="button" data-key-copy hidden aria-label="Copy ${escape(k.label)}">${ico('copy')}</button>`
        : `<span class="ag-st ag-st--warn"><i aria-hidden="true"></i>Not set</span> <code>${escape(k.name)}</code> is empty on the server`}</div>
      <p class="ag-key__u">Used by <span class="mono">${escape(k.used)}</span></p>
    </li>`).join('');
  const anySet = keys.some((k) => k.set);
  const action = canReveal
    ? (anySet ? `<button class="ag-btn" type="button" id="ag-key-open">${ico('eye')}<span>Show keys</span></button>
       <button class="ag-btn" type="button" id="ag-key-hide" hidden>${ico('lock')}<span>Hide</span><span class="ag-key__t mono" id="ag-key-t"></span></button>` : '')
    : `<span class="ag-chip">${svg('info')}<span>Only an admin can show keys</span></span>`;
  // Which key each action sends: two keys exist, and a wrong one is a 401 that looks like an outage.
  const keyLabel = Object.fromEntries(keys.map((k) => [k.id, k.label]));
  const actions = ACTIONS.map((a) => `<div><dt>${escape(a.method)}</dt><dd><span><code>${escape(a.name)}</code> <span class="ag-key__tag">${escape(keyLabel[a.key] ?? a.key)}</span></span><span class="dim mono">${escape(base + a.path)}</span></dd></div>`).join('');
  return `<section class="panel ag-keys" id="ag-keys" data-csrf="${escape(csrf)}" aria-labelledby="ag-h-keys">
    <header class="ag-keys__head">
      <div><h3 id="ag-h-keys">${ico('key')}API keys</h3>
        <p>Paste into the <code>x-api-key</code> header of each Qontak action. Hidden until you confirm your password.</p></div>
      ${action}
    </header>
    <ul class="ag-keys__list">${rows}</ul>
    <dl class="ag-kv ag-kv--actions">${actions}</dl>
  </section>
  ${canReveal ? keyDialog() : ''}`;
}

const FLOW_STAGES = ['unpaid', 'to_ship', 'shipping', 'delivered', 'completed', 'cancelled', 'returned', 'refunded'];
const FLOW_TRACKER = ['InfoReceived', 'InTransit', 'OutForDelivery', 'FailedAttempt', 'Delivered', 'ReturnToSender', 'Exception', 'NotFound', 'Unavailable'];

const FLOW_REQUEST = `POST /api/order-status
x-api-key: <Payment & order key>

{ "order_id": "#17253" }

// the buyer pasted the courier's waybill:
{ "resi": "11LP1794499838883" }

// neither? the name, and whatever narrows it down:
{ "name": "Dhini Ardhini", "phone": "7890", "date": "18/12/2026", "channel": "shopify" }`;

const FLOW_RESPONSE = `{
  "ok": true,
  "summary": "Pesanan #17253 (Shopify, ...): Dalam pengiriman. Total Rp 411.750. ...",
  "next_step": "Sampaikan posisi terakhir paket apa adanya, dengan waktunya. Jangan menjanjikan tanggal tiba...",
  "found": true, "count": 1,
  "is_ambiguous": false, "needs_confirmation": false, "confidence": "exact",
  "orders": [{
    "order_id": "#17253", "channel_label": "Shopify",
    "ordered_at_text": "18 Desember 2026, 12:00 WITA", "ordered_ago": "2 hari lalu",
    "buyer": "Dhini A.",
    "status": { "stage": "shipping", "text": "Dalam pengiriman" },
    "total": 411750,
    "items": [{ "key": "kapsul_90", "name": "Moringa Capsules 90 kapsul (1 bulan)", "quantity": 1 }],
    "shipping": {
      "courier": "Lion Parcel", "tracking_number": "11LP1794499838883",
      "tracker": { "source": "klikresi", "status": "InTransit",
        "status_text": "Paket dalam perjalanan", "last_update_text": "hari ini, 10:00 WITA",
        "history": [{ "at_text": "hari ini, 10:00 WITA", "status": "InTransit", "message": "Paket tiba di hub Bandung" }] }
    }
  }]
}`;

const QONTAK_DESCRIPTION = `Cek status pesanan dan posisi paket seorang pelanggan.
Panggil saat pelanggan menanyakan pesanannya sudah sampai mana, sudah dikirim atau belum, atau meminta lacak resi.
Jangan panggil untuk harga, stok, atau membuat pembayaran.
Isi order_id kalau pelanggan menyebut nomor pesanan, resi kalau menyebut nomor resi; name hanya jika keduanya tidak ada.
Hasilnya: bacakan isi "summary" dengan bahasamu sendiri dan ikuti "next_step". Jangan menyebut detail yang tidak ada di hasil.`;

const QONTAK_PARAMS = `order_id  Nomor pesanan persis seperti ditulis pelanggan, mis. #17253, 261220CYQC0N69, atau 18 digit TikTok. Kosongkan kalau tidak ada.
resi      Nomor resi kurir, mis. 11LP1794499838883 atau JD0605968343. Kosongkan kalau tidak ada.
name      Nama pemesan. Hanya jika pelanggan tidak punya nomor pesanan maupun resi.
phone     4 digit terakhir nomor HP pelanggan. Isi hanya setelah hasil sebelumnya meminta konfirmasi (needs_confirmation).
date      Tanggal belanja, mis. 18/12/2026 atau kemarin. Opsional, mempersempit pencarian nama.
channel   Tempat belanja: shopify (website), shopee, tokopedia, tiktok, whatsapp. Opsional.`;

const FLOW_REPLIES = `Dalam perjalanan
"Halo Kak Dhini, pesanan #17253 sudah dalam perjalanan ya. Update terakhir dari Lion Parcel hari ini jam 09:00: paket tiba di hub Bandung. Kami kabari lagi kalau ada perkembangan, Kak."

Resi belum terbaca
"Pesanannya sudah dikirim, Kak, cuma update dari kurirnya belum muncul. Biasanya baru terbaca beberapa jam setelah paket diserahkan. Boleh dicek lagi nanti sore ya."

Perlu memastikan orangnya
"Biar tidak salah orang, boleh sebutkan nomor pesanan atau 4 digit terakhir nomor HP yang dipakai memesan, Kak?"

Ada kendala
"Mohon maaf Kak, kurir mencatat paketnya belum berhasil diantar. Saya sambungkan ke tim CS supaya langsung ditindaklanjuti ya."`;

const FLOW_RULES = [
  'Ask for the <b>order number</b> first, or the waybill if they have the courier\'s message. Only if they have neither, ask for the <b>full name</b> they ordered under, plus the order date or channel. A first name alone never opens an order: the answer is candidates only, and the bot must ask for the order number or the last 4 digits of the phone.',
  'Read <code>summary</code> and do what <code>next_step</code> says, in your own words and tone. Do not paste the JSON, and do not read raw times or ids aloud.',
  'Say only what the answer contains. Phone, email and address are never in it and the bot must never ask the buyer to repeat them back.',
  '<code>needs_confirmation: true</code> or <code>is_ambiguous: true</code>: the answer is a short list of candidates, not an identity. Ask for the order number or the last 4 digits of the phone, then call again. Never read out details from a candidate.',
  'Report the courier position from <code>shipping.tracker.status_text</code> and its last history line. <code>NotFound</code> or <code>Unavailable</code> means "no update yet", not "lost": say it will show up within a day and offer a human if it has been longer than 3 days.',
  'Never promise a delivery date. Courier ETAs are not in the data.',
  '<code>cancelled</code>, <code>returned</code> or <code>refunded</code>: state the status and hand over to a human for anything about money.',
  'Do not call the action twice for the same order in one conversation; the answer does not change within minutes and every fresh courier check is paid.',
];

const FAIL_RULES = [
  'Every action answers in the same shape, success or not. A failure is <code>ok: false</code> with <code>error_code</code>, <code>retryable</code>, <code>next_step</code> and <code>customer_message</code>, plus a <code>request_id</code>. It is a 200, so Qontak never reads it as a broken tool.',
  '<code>customer_message</code> is written to be said as it is. Never say error, technical problem, disruption or system to the buyer, whatever happened.',
  '<code>retryable: true</code>: call the action once more, quietly. For <code>create_payment_link</code> send the same <code>idempotency_key</code> (chat id + hash of the basket), so a retry returns the same link instead of making a second invoice.',
  'Still failing, or <code>retryable: false</code> and <code>next_step</code> says so: say <code>customer_message</code> and call <code>human_handover</code> in the same reply. Do not write &ldquo;passed to the team&rdquo; without calling it.',
  'Put <code>ref</code> in the URL (<code>/api/payment-link?ref={{ref}}</code>); a query field is not always delivered.',
  'Whenever an answer carries <code>customer_message</code> (quote, payment link, payment check, order status, change request, ticket), send it <b>as it is</b>. Do not rewrite the amounts, the link or the deadline, and do not add lines such as &ldquo;pantau di aplikasi&rdquo; or &ldquo;mohon ditunggu&rdquo;. The bot cannot message first, so never promise to come back.',
  '<code>change_order</code> and <code>create_support_ticket</code> replace a hand-over for an address or product change and for a complaint (damaged, wrong, missing, lost, side effect). Only a <b>refund</b> request and a buyer asking for a person still go to the team, and a refund still gets a ticket first.',
  'Quote the <code>request_id</code> to the team when reporting a case: <code>journalctl -u treelogy | grep rq_xxxxxxxx</code> finds the one call.',
];

const FAIL_CODES = [
  ['bad_request', 'what was sent is incomplete or wrong (see <code>error</code>)'],
  ['address_rejected', 'Shopify cannot ship to that city / province / postcode'],
  ['out_of_stock · product_unavailable', 'the basket cannot be sold as asked'],
  ['not_found', 'no payment with that ref / phone, or no order with that number'],
  ['needs_handover', 'the bot should hand the chat to a person now; the team is alerted with the request id'],
  ['payment_rejected', 'Xendit refused the invoice; hand over'],
  ['upstream_unavailable · timeout · internal_error', 'Shopify, Xendit or Klik Resi did not answer in 8 s; retry once'],
  ['in_progress · idempotency_conflict', 'the same key is still working / was used for a different order'],
];

function failurePanel() {
  return `<section class="panel ag-flow" aria-labelledby="ag-h-fail">
    <header class="ag-keys__head">
      <div><h3 id="ag-h-fail">${ico('link')}When an action fails</h3>
        <p>The same rules for every action. The buyer never sees a failure; the team can always trace one.</p></div>
    </header>
    <details class="ag-json" open><summary><span>Rules for the bot</span></summary>
      <ul class="ag-flow__rules">${FAIL_RULES.map((r) => `<li>${r}</li>`).join('')}</ul></details>
    <details class="ag-json"><summary><span>Error codes</span></summary>
      <table class="ag-flow__t"><thead><tr><th>error_code</th><th>Means</th></tr></thead><tbody>${FAIL_CODES.map(([c, m]) => `<tr><td><code>${c}</code></td><td>${m}</td></tr>`).join('')}</tbody></table></details>
    <details class="ag-json"><summary><span>Test a failure on purpose</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-fail-test" aria-label="Copy test command">${ico('copy')}<span>Copy</span></button><pre id="ag-fail-test" class="mono" tabindex="0">${escape(FAIL_TEST)}</pre></div></details>
  </section>`;
}

const FAIL_TEST = `# Add this header to any action in Qontak (or curl) to force that failure.
# It works only with a valid x-api-key and changes nothing.
x-agent-test-fail: upstream_unavailable

# values: upstream_unavailable  timeout  internal_error  bad_request
#         address_rejected  out_of_stock  product_unavailable  not_found
#         payment_rejected  in_progress  idempotency_conflict  needs_handover
#         slow   (hangs past the 8 s budget: answers timeout)
#         crash  (an unexpected error: answers internal_error)
# Remove the header after testing.`;

function orderFlowPanel({ klikresi }) {
  const steps = [
    ['Buyer asks', 'where an order or parcel is. The bot asks for the order number (or name + date) and calls <code>get_order_status</code>.'],
    ['We find the order', 'in our own omnichannel orders: Shopify, Shopee, Tokopedia, TikTok Shop and WhatsApp sales. Not Jubelio.'],
    ['Parcel position', 'for an order that is on its way and has a waybill, the live position is read from Klik Resi. Anything already known is answered without a paid check.'],
    ['Safe answer', 'status in plain Indonesian, items, total, courier, waybill and the last tracking events. A buyer is a first name and an initial.'],
    ['Bot replies', 'from <code>summary</code>, and asks the buyer to confirm when the answer says it is not sure who they are.'],
  ].map(([t, d], i) => `<li><span class="ag-flow__n" aria-hidden="true">${i + 1}</span><div><b>${t}</b><p>${d}</p></div></li>`).join('');
  const stageRows = FLOW_STAGES.map((s) => `<tr><td><code>${s}</code></td><td>${escape(statusText(s))}</td></tr>`).join('');
  const trackRows = FLOW_TRACKER.map((s) => `<tr><td><code>${s}</code></td><td>${escape(trackerText(s))}</td></tr>`).join('');
  const key = klikresi
    ? `<span class="ag-st ag-st--good"><i aria-hidden="true"></i>Klik Resi connected</span> <span class="dim">key read from <code>KLIK_RESI_API</code> / <code>KLIKRESI_API_KEY</code></span>`
    : `<span class="ag-st ag-st--warn"><i aria-hidden="true"></i>Klik Resi not set</span> <span class="dim">add <code>KLIKRESI_API_KEY</code> on the server. Until then answers carry no courier position.</span>`;
  return `<section class="panel ag-flow" aria-labelledby="ag-h-flow">
    <header class="ag-keys__head">
      <div><h3 id="ag-h-flow">${ico('bot')}Order status &amp; tracking</h3>
        <p>How the bot answers &ldquo;where is my order?&rdquo; Action <code>get_order_status</code> &middot; same <code>x-api-key</code> as the payment actions.</p></div>
    </header>
    <p class="ag-flow__key">${key}</p>
    <ol class="ag-flow__steps">${steps}</ol>
    <details class="ag-json"><summary><span>Request</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-flow-req" aria-label="Copy request">${ico('copy')}<span>Copy</span></button><pre id="ag-flow-req" class="mono" tabindex="0">${escape(FLOW_REQUEST)}</pre></div></details>
    <details class="ag-json"><summary><span>Response</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-flow-res" aria-label="Copy response">${ico('copy')}<span>Copy</span></button><pre id="ag-flow-res" class="mono" tabindex="0">${escape(FLOW_RESPONSE)}</pre></div></details>
    <details class="ag-json"><summary><span>Paste into Qontak: action description</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-flow-desc" aria-label="Copy action description">${ico('copy')}<span>Copy</span></button><pre id="ag-flow-desc" class="mono" tabindex="0">${escape(QONTAK_DESCRIPTION)}</pre></div></details>
    <details class="ag-json"><summary><span>Paste into Qontak: parameters</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-flow-params" aria-label="Copy parameter descriptions">${ico('copy')}<span>Copy</span></button><pre id="ag-flow-params" class="mono" tabindex="0">${escape(QONTAK_PARAMS)}</pre></div></details>
    <details class="ag-json"><summary><span>Example replies (tone)</span></summary>
      <div class="ag-json__box"><button class="ag-copy" type="button" data-copy="#ag-flow-replies" aria-label="Copy example replies">${ico('copy')}<span>Copy</span></button><pre id="ag-flow-replies" class="mono" tabindex="0">${escape(FLOW_REPLIES)}</pre></div></details>
    <details class="ag-json"><summary><span>What each status says</span></summary>
      <table class="ag-flow__t"><thead><tr><th>Order stage</th><th>The bot says</th></tr></thead><tbody>${stageRows}</tbody></table>
      <table class="ag-flow__t"><thead><tr><th>Courier status</th><th>The bot says</th></tr></thead><tbody>${trackRows}</tbody></table></details>
    <details class="ag-json" open><summary><span>Rules for the bot</span></summary>
      <ul class="ag-flow__rules">${FLOW_RULES.map((r) => `<li>${r}</li>`).join('')}</ul></details>
  </section>`;
}

function keyDialog() {
  return `<dialog class="ag-ed ag-pw" id="ag-pw" aria-labelledby="ag-pw-title">
    <form method="dialog" class="ag-ed__form" id="ag-pw-form" autocomplete="off">
      <header class="ag-ed__head">
        <span class="ag-sec__ico" aria-hidden="true">${ico('lock')}</span>
        <div><h2 id="ag-pw-title">Confirm it is you</h2><p>These keys can create payment links. Enter your own dashboard password to show them for 30 seconds.</p></div>
        <button class="ag-x" type="button" data-pw-close aria-label="Close">${svg('close')}</button>
      </header>
      <div class="ag-ed__body">
        <div class="fld">
          <label for="ag-pw-in">Your password</label>
          <input id="ag-pw-in" type="password" autocomplete="current-password" required maxlength="200">
        </div>
        <p class="ag-pw__err" id="ag-pw-err" role="alert" hidden></p>
      </div>
      <footer class="ag-ed__foot">
        <button class="ag-btn" type="button" data-pw-close>Cancel</button>
        <button class="ag-go" type="submit" id="ag-pw-go">${svg('check')}<span>Show keys</span></button>
      </footer>
    </form>
  </dialog>`;
}

function editorDialog(csrf) {
  return `<dialog class="ag-ed" id="ag-ed" aria-labelledby="ag-ed-title">
    <form method="post" class="ag-ed__form" id="ag-ed-form" data-confirm="Save?">
      ${hidden(csrf, 'agent_item_save')}
      <input type="hidden" name="kind" id="ag-ed-kind" value="promos">
      <input type="hidden" name="original_id" id="ag-ed-orig" value="">
      <header class="ag-ed__head">
        <span class="ag-sec__ico" id="ag-ed-ico" aria-hidden="true"></span>
        <div><h2 id="ag-ed-title">Add promo</h2><p id="ag-ed-sub">The bot uses this in its next answer once saved.</p></div>
        <button class="ag-x" type="button" data-ag-close aria-label="Close">${svg('close')}</button>
      </header>
      <div class="ag-ed__body">
        <div class="fld">
          <label for="ag-f-name">Name</label>
          <input id="ag-f-name" name="name" type="text" required maxlength="80" autocomplete="off" placeholder="e.g. Old price voucher">
        </div>
        <div class="fld fld--mono" id="ag-f-code-wrap">
          <label for="ag-f-code">Code <span class="dim" id="ag-f-code-opt">(optional)</span></label>
          <input id="ag-f-code" name="code" type="text" maxlength="40" autocomplete="off" spellcheck="false" pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{1,39}" placeholder="HARGATETAP">
          <span class="fld__hint">Letters, digits, - and _. Saved in capitals.</span>
        </div>
        <div class="fld">
          <label for="ag-f-detail">Description for the bot</label>
          <textarea id="ag-f-detail" name="detail" required maxlength="600" rows="4" placeholder="Who qualifies, how many times, how to use it."></textarea>
          <span class="fld__hint"><span id="ag-f-count">0</span>/600 &middot; written the way it will be read out to the buyer</span>
        </div>
        <div class="ag-ed__dates">
          <div class="fld"><label for="ag-f-start">Starts</label><input id="ag-f-start" name="starts_at" type="date"></div>
          <div class="fld"><label for="ag-f-end">Ends</label><input id="ag-f-end" name="ends_at" type="date"></div>
        </div>
        <p class="fld__hint ag-ed__note">Empty means no limit. Dates are read in WITA and inclusive: ending 30 Nov still shows all through 30 Nov.</p>
        <fieldset class="ag-ed__gift" id="ag-f-gift">
          <legend>Attached to variant</legend>
          <p class="ag-ed__variant" id="ag-f-variant"></p>
          <span id="ag-f-applies"></span>
          <div class="fld">
            <label for="ag-f-url">Promo page link <span class="dim">(optional)</span></label>
            <input id="ag-f-url" name="url" type="url" maxlength="300" placeholder="https://treelogy.com/pages/...">
          </div>
          <label class="ag-ed__check"><input type="checkbox" name="chat" value="1" id="ag-f-chat" checked> <span>Given on WhatsApp chat orders <span class="dim">(untick if it only applies through a promo page)</span></span></label>
        </fieldset>
      </div>
      <footer class="ag-ed__foot">
        <button class="ag-btn ag-btn--bad um__act--bad ag-ed__del" type="submit" form="ag-ed-del" id="ag-ed-delbtn" hidden>${svg('trash')}<span>Delete gift</span></button>
        <button class="ag-btn" type="button" data-ag-close>Cancel</button>
        <button class="ag-go" type="submit">${svg('check')}<span id="ag-ed-go">Save</span></button>
      </footer>
    </form>
    <form method="post" id="ag-ed-del" data-confirm-text="Delete this gift?">
      ${hidden(csrf, 'agent_item_delete')}<input type="hidden" name="kind" value="gifts"><input type="hidden" name="id" id="ag-ed-del-id" value="">
    </form>
  </dialog>`;
}

/**
 * @param {{catalog: {status:number, body:object, warnings?:object[], today?:string}, meta: object, endpoint: string, keyed: boolean, today: string, user, csrf, flash, range}} props
 */
export function renderAgent({ catalog, meta, endpoint, keyed, keys = [], klikresi = false, discounts = undefined, picks = [], shopAdminUrl = '', today, user, csrf, flash, ...common }) {
  const editable = can(user, 'write');
  const { config } = meta;
  const activeCount = (kind) => config[kind].filter((item) => itemStatus(item, today) === 'active').length;
  const products = catalog.status === 200 ? catalog.body.products : [];
  const available = products.filter((p) => p.available).length;

  const sourceChip = meta.source === 'dashboard'
    ? `<span class="ag-chip ag-chip--good">${svg('check2')}<span>Data from the dashboard${meta.updatedBy?.name ? ` &middot; ${escape(meta.updatedBy.name)}, ${escape(when(meta.updatedAt))}` : ''}</span></span>`
    : `<span class="ag-chip ag-chip--warn" title="${escape(meta.problem ?? '')}">${svg('warn')}<span>Using repo defaults &middot; ${escape(meta.problem ?? 'not saved yet')}</span></span>`;

  const kpis = `<section class="strip ag-strip" aria-label="Bot data summary">
    <span class="stat"><span class="stat__n ${catalog.status === 200 && available === products.length ? 'ok' : 'stop'}">${catalog.status === 200 ? `${available}/${products.length}` : '—'}</span><span class="stat__l">products in stock</span></span>
    <span class="stat"><span class="stat__n">${escape(rupiahText(config.free_shipping.min_amount).replace('Rp ', 'Rp'))}</span><span class="stat__l">free shipping</span></span>
    <span class="stat"><span class="stat__n">${activeCount('promos')}</span><span class="stat__l">active promos</span></span>
    <span class="stat"><span class="stat__n">${discounts?.status === 'ok' ? picks.filter((p) => { const d = discounts.items.find((x) => x.id === p.id); return d && isOffered(d); }).length : '—'}</span><span class="stat__l">discount vouchers sent</span></span>
    <span class="stat"><span class="stat__n">${activeCount('gifts')}</span><span class="stat__l">active gifts</span></span>
    <span class="strip__grow"></span>
    ${sourceChip}
  </section>`;

  const readOnly = editable ? '' : `<div class="alert alert--soft">${svg('info')}<span>Your role is view-only. Changes are made by an admin or operator.</span></div>`;

  const body = `${readOnly}<div class="ag">
    <div class="ag__main">
      ${shippingCard({ shipping: config.free_shipping, csrf, editable })}
      ${storeCard({ store: config.store, csrf, editable })}
      ${kindSection({ kind: 'promos', items: config.promos, today, csrf, editable })}
      ${discountSection({ discounts, picks, shopAdminUrl, csrf, editable })}
    </div>
    <aside class="ag__side">${previewPanel({ catalog, warnings: catalog.warnings ?? [], endpoint, keyed, today, gifts: config.gifts, editable })}${keysPanel({ keys, canReveal: can(user, 'users'), endpoint, csrf })}${orderFlowPanel({ klikresi })}${failurePanel()}</aside>
  </div>
  ${editable ? editorDialog(csrf) : ''}
  <script type="application/json" id="ag-icons">${JSON.stringify({ promos: ico('promos'), vouchers: ico('vouchers'), gifts: ico('gifts') }).replace(/</g, '\\u003c')}</script>`;

  return shell({
    ...common, csrf, flash, title: 'AI Agent', view: 'agent', kpis, body, hideRangeControls: true, user,
    scope: 'price & promo data for the Qontak WhatsApp bot', style: STYLE, script: SCRIPT,
  });
}

const STYLE = `
.ag{display:grid; grid-template-columns:minmax(0,1.05fr) minmax(0,1fr); gap:1rem; align-items:start}
.ag__main{display:flex; flex-direction:column; gap:1rem; min-width:0}
.ag__side{display:flex; flex-direction:column; gap:1rem; position:sticky; top:var(--top-offset); min-width:0}
@media (max-width:1100px){ .ag{grid-template-columns:minmax(0,1fr)} .ag__side{position:static} }
.ag-strip{margin-bottom:1rem}

.ag-chip{display:inline-flex; align-items:center; gap:.45rem; font-size:.78rem; padding:.4rem .75rem; border-radius:8px; border:1px solid var(--line); color:var(--muted); max-width:100%}
.ag-chip span{overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.ag-chip .ico{width:16px; height:16px; flex:none}
.ag-chip--good{color:var(--good); border-color:color-mix(in srgb,var(--good) 40%,transparent); background:color-mix(in srgb,var(--good) 10%,transparent)}
.ag-chip--warn{color:var(--warn); border-color:color-mix(in srgb,var(--warn) 45%,transparent); background:color-mix(in srgb,var(--warn) 10%,transparent)}

.ag-sec{padding:1.15rem 1.25rem}
.ag-sec__head{display:flex; align-items:flex-start; gap:.85rem}
.ag-sec__ico{width:40px; height:40px; border-radius:11px; display:grid; place-items:center; flex:none; color:#fff;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b)); box-shadow:0 10px 22px -16px rgba(0,0,0,.8)}
.ag-sec__ico .ico{width:20px; height:20px}
.ag-sec__t{flex:1; min-width:0}
.ag-sec__t h3{margin:0; font-size:1rem; font-weight:600; letter-spacing:-.01em; display:flex; align-items:baseline; gap:.5rem; flex-wrap:wrap}
.ag-sec__t p{margin:.2rem 0 0; font-size:.8rem; line-height:1.5; color:var(--muted)}
.ag-sec__count{font-size:.72rem; font-weight:500; color:var(--dim)}
.ag-empty{margin:1rem 0 0; padding:1rem; font-size:.84rem; line-height:1.5; color:var(--muted); border:1px dashed var(--line); border-radius:var(--radius-s); text-align:center}

.ag-ship__now{font-size:1.15rem; font-weight:600; color:var(--fg); white-space:nowrap; align-self:center}
.ag-store__form{display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:.75rem; align-items:end; margin-top:1rem}
.ag-store__form .ag-go{grid-column:1/-1; justify-self:start}
@media (max-width:640px){ .ag-store__form{grid-template-columns:minmax(0,1fr)} }
.ag-ship__form{display:grid; grid-template-columns:minmax(150px,200px) minmax(0,1fr) auto; gap:.75rem; align-items:end; margin-top:1rem}
@media (max-width:640px){ .ag-ship__form{grid-template-columns:minmax(0,1fr)} }
.ag-rp{display:flex; align-items:stretch; border:1px solid var(--line); border-radius:8px; background:var(--panel-2); overflow:hidden}
.ag-rp:focus-within{outline:2px solid var(--brand); outline-offset:1px}
.ag-rp span{display:grid; place-items:center; padding:0 .6rem; font-size:.8rem; color:var(--muted); border-right:1px solid var(--line)}
.fld .ag-rp input{border:0; border-radius:0; background:transparent; outline:none; font-variant-numeric:tabular-nums}

.ag-list{list-style:none; margin:1rem 0 0; padding:0; display:flex; flex-direction:column; gap:.6rem}
.ag-it{padding:.9rem 1rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel-2);
  transition:border-color var(--t-fast) var(--ease-out)}
.ag-it:hover{border-color:color-mix(in srgb,var(--brand) 55%,var(--line))}
.ag-it--expired{opacity:.62}
.ag-it--expired:hover,.ag-it--expired:focus-within{opacity:1}
.ag-it__head{display:flex; align-items:flex-start; justify-content:space-between; gap:.4rem .75rem; flex-wrap:wrap}
.ag-it__name{margin:0; font-size:.92rem; font-weight:600; line-height:1.35}
.ag-it__row{display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; margin-top:.45rem}
.ag-it__when{font-size:.76rem; color:var(--muted)}
.ag-it__detail{margin:.55rem 0 0; font-size:.83rem; line-height:1.55; color:var(--fg); max-width:70ch; white-space:pre-line}
.ag-it__meta{display:flex; align-items:flex-start; gap:.4rem; margin:.45rem 0 0; font-size:.76rem; line-height:1.45; color:var(--muted)}
.ag-it__meta .ico{width:15px; height:15px; flex:none; margin-top:.1rem}
.ag-it__meta a{color:var(--brand); text-underline-offset:3px; word-break:break-all}
.ag-it__acts{display:flex; justify-content:flex-end; gap:.4rem; margin-top:.75rem}
.ag-it__acts form{margin:0}

.ag-code{font-family:"Fira Code",ui-monospace,monospace; font-size:.76rem; font-weight:600; letter-spacing:.04em; padding:.2rem .5rem; border-radius:6px;
  color:var(--fg); background:var(--glass-2); border:1px dashed color-mix(in srgb,var(--brand) 60%,transparent)}
.ag-code--none{font-weight:400; letter-spacing:0; color:var(--dim); border-color:var(--line)}

.ag-st{display:inline-flex; align-items:center; gap:.35rem; font-size:.72rem; font-weight:600; padding:.22rem .55rem; border-radius:999px; white-space:nowrap}
.ag-st i{width:7px; height:7px; border-radius:50%; background:currentColor; flex:none}
.ag-st__n{font-weight:400; opacity:.85}
.ag-st--good{color:var(--good); background:color-mix(in srgb,var(--good) 14%,transparent)}
.ag-st--info{color:var(--info); background:color-mix(in srgb,var(--info) 14%,transparent)}
.ag-st--warn{color:var(--warn); background:color-mix(in srgb,var(--warn) 14%,transparent)}
.ag-st--bad{color:var(--bad); background:color-mix(in srgb,var(--bad) 14%,transparent)}
.ag-st--off{color:var(--muted); background:var(--glass-2)}
.ag-st--off i{background:transparent; border:1.5px solid currentColor}

.ag-btn{display:inline-flex; align-items:center; justify-content:center; gap:.4rem; font:inherit; font-size:.8rem; font-weight:500; padding:.45rem .8rem; min-height:40px;
  border-radius:10px; border:1px solid var(--line); background:var(--panel-2); color:var(--fg); cursor:pointer; text-decoration:none; white-space:nowrap;
  transition:color var(--t-fast), border-color var(--t-fast), background var(--t-fast)}
.ag-btn .ico{width:16px; height:16px}
.ag-btn:hover{border-color:var(--brand); background:color-mix(in srgb,var(--brand) 10%,var(--panel-2))}
.ag-btn:focus-visible,.ag-go:focus-visible,.ag-copy:focus-visible,.ag-x:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ag-btn--bad{color:var(--muted)}
.ag-btn--bad:hover{color:var(--bad); border-color:var(--bad); background:color-mix(in srgb,var(--bad) 10%,var(--panel-2))}
.ag-btn--add{flex:none}
.ag-go{display:inline-flex; align-items:center; justify-content:center; gap:.45rem; font:inherit; font-size:.88rem; font-weight:600; padding:.6rem 1.15rem; min-height:44px;
  border-radius:999px; cursor:pointer; color:#fff; border:1px solid transparent; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent); transition:filter var(--t-base) var(--ease-out)}
.ag-go:hover{filter:brightness(1.08)}
.ag-go:disabled{opacity:.6; cursor:progress}
.ag-go .ico{width:17px; height:17px}
@media (max-width:640px){ .ag-btn{min-height:44px} .ag-btn--add span{display:none} .ag-btn--add{width:44px; padding:0} }

.ag-bot,.ag-qontak{padding:1.15rem 1.25rem}
.ag-bot__head{display:flex; align-items:flex-start; justify-content:space-between; gap:.75rem; margin-bottom:.85rem}
.ag-bot h3,.ag-qontak h3{margin:0; display:flex; align-items:center; gap:.5rem; font-size:1rem; font-weight:600; letter-spacing:-.01em}
.ag-bot h3 .ico,.ag-qontak h3 .ico{width:20px; height:20px; color:var(--brand)}
.ag-bot__head p{margin:.25rem 0 0; font-size:.76rem; color:var(--muted)}
.ag-bot__scroll{overflow:auto; border:1px solid var(--line); border-radius:var(--radius-s); max-height:min(78vh,920px)}
.ag-p{width:100%; border-collapse:collapse; font-size:.82rem}
.ag-p th{position:sticky; top:0; z-index:1; text-align:left; font-size:.66rem; letter-spacing:.09em; text-transform:uppercase; font-weight:600; color:var(--muted);
  padding:.6rem .75rem; background:var(--panel); border-bottom:1px solid var(--line)}
.ag-p th.num{text-align:right}
.ag-p td{padding:.6rem .75rem; border-bottom:1px solid var(--line); vertical-align:middle}
.ag-p tr:last-child td{border-bottom:0}
.ag-p tbody tr:hover td{background:var(--glass)}
.ag-p tr.is-off td{color:var(--muted)}
.ag-p__n{display:block; font-weight:500; line-height:1.35}
.ag-p__k{display:block; font-size:.7rem; color:var(--dim); margin-top:.1rem}
.ag-p__price{font-weight:600}
.ag-gifts{display:flex; flex-wrap:wrap; gap:.3rem; margin-top:.4rem}
.ag-gift{display:inline-flex; align-items:center; gap:.35rem; max-width:100%; font:inherit; font-size:.72rem; font-weight:500; line-height:1.3;
  padding:.28rem .55rem; min-height:28px; border-radius:999px; border:1px solid color-mix(in srgb,var(--act) 45%,transparent);
  color:var(--act); background:color-mix(in srgb,var(--act) 11%,transparent); text-align:left; transition:background var(--t-fast), border-color var(--t-fast)}
button.ag-gift{cursor:pointer}
button.ag-gift:hover{background:color-mix(in srgb,var(--act) 20%,transparent)}
.ag-gift:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ag-gift .ico{width:13px; height:13px; flex:none}
.ag-gift > .ico:last-child{opacity:.6}
.ag-gift__ico{display:inline-grid}
.ag-gift__t{overflow:hidden; text-overflow:ellipsis}
.ag-gift__st{font-size:.64rem; font-weight:600; text-transform:uppercase; letter-spacing:.06em; opacity:.85}
.ag-gift--scheduled{color:var(--info); border-color:color-mix(in srgb,var(--info) 45%,transparent); background:color-mix(in srgb,var(--info) 10%,transparent)}
.ag-gift--expired{color:var(--muted); border-color:var(--line); background:var(--glass); text-decoration:line-through; text-decoration-thickness:1px}
.ag-gift--add{color:var(--muted); border:1px dashed var(--line); background:transparent}
button.ag-gift--add:hover{color:var(--fg); border-color:var(--brand); background:var(--glass)}
@media (max-width:640px){ .ag-gift{min-height:36px} }
.ag-p__was{display:block; font-size:.72rem; color:var(--dim)}

.ag-json{margin-top:.85rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel-2)}
.ag-json summary{display:flex; justify-content:space-between; align-items:center; gap:.5rem; padding:.7rem .9rem; cursor:pointer; font-size:.84rem; font-weight:500; min-height:44px; list-style:none}
.ag-json summary::-webkit-details-marker{display:none}
.ag-json summary::before{content:""; width:7px; height:7px; border-right:1.6px solid var(--muted); border-bottom:1.6px solid var(--muted); transform:rotate(-45deg); transition:transform var(--t-fast); margin-right:.2rem}
.ag-json[open] summary::before{transform:rotate(45deg)}
.ag-json summary span:first-of-type{flex:1}
.ag-json summary:focus-visible{outline:2px solid var(--brand); outline-offset:-2px; border-radius:var(--radius-s)}
.ag-json__size{font-size:.72rem; color:var(--dim)}
.ag-json__box{position:relative}
.ag-json pre,.ag-curl pre{margin:0; padding:1rem; max-height:420px; overflow:auto; font-size:.74rem; line-height:1.6; color:var(--fg);
  background:var(--ink); border-top:1px solid var(--line); border-radius:0 0 var(--radius-s) var(--radius-s); white-space:pre}
:root[data-theme="light"] .ag-json pre,:root[data-theme="light"] .ag-curl pre{color:#E8EDE6}
.ag-curl{margin-top:.85rem}
.ag-curl pre{border:1px solid var(--line); border-radius:var(--radius-s); padding-right:6rem}
.ag-copy{position:absolute; top:.55rem; right:.55rem; display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.72rem; font-weight:500;
  padding:.35rem .6rem; min-height:32px; border-radius:8px; cursor:pointer; color:#E8EDE6; background:rgba(255,255,255,.08); border:1px solid rgba(255,255,255,.14);
  transition:background var(--t-fast)}
.ag-copy:hover{background:rgba(255,255,255,.16)}
.ag-copy .ico{width:14px; height:14px}
.ag-copy.is-done{color:var(--good)}
.ag-copy--sm{position:static; min-height:32px; padding:.3rem .45rem; color:var(--muted); background:var(--panel-2); border-color:var(--line)}
.ag-kv{margin:.85rem 0 0; display:flex; flex-direction:column; gap:.55rem}
.ag-kv div{display:grid; grid-template-columns:4.5rem minmax(0,1fr); gap:.6rem; align-items:center; font-size:.8rem}
.ag-kv dt{color:var(--muted); font-size:.72rem; text-transform:uppercase; letter-spacing:.08em}
.ag-kv dd{margin:0; display:flex; align-items:center; gap:.45rem; flex-wrap:wrap; min-width:0}
.ag-kv code{font-family:"Fira Code",ui-monospace,monospace; font-size:.76rem; word-break:break-all}

.ag-ed{border:0; padding:0; width:min(600px,calc(100% - 2rem)); max-height:calc(100dvh - 2rem); border-radius:var(--radius); color:var(--fg);
  background:var(--panel); box-shadow:0 30px 80px -30px rgba(0,0,0,.85); overflow:hidden}
.ag-ed::backdrop{background:rgba(6,10,9,.6); backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px)}
@media (prefers-reduced-motion:no-preference){ .ag-ed[open]{animation:ag-in var(--t-base) var(--ease-out)} }
@keyframes ag-in{from{opacity:0; transform:translateY(10px) scale(.985)}}
.ag-keys{padding:1.15rem 1.25rem}
.ag-keys [hidden]{display:none !important}
.ag-keys__head{display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; flex-wrap:wrap}
.ag-keys__head h3{margin:0; font-size:1rem; font-weight:600; letter-spacing:-.01em; display:flex; align-items:center; gap:.5rem}
.ag-keys__head h3 .ico{width:18px; height:18px; color:var(--brand)}
.ag-keys__head p{margin:.25rem 0 0; font-size:.78rem; line-height:1.5; color:var(--muted); max-width:34rem}
.ag-keys__head > div{flex:1 1 16rem; min-width:0}
.ag-keys__list{list-style:none; margin:.9rem 0 0; padding:0; display:flex; flex-direction:column; gap:.6rem}
.ag-key{padding:.7rem .8rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel-2); min-width:0}
.ag-key__top{display:flex; align-items:baseline; justify-content:space-between; gap:.6rem}
.ag-key__n{font-size:.84rem; font-weight:600}
.ag-key__h{font-size:.7rem; color:var(--dim)}
.ag-key__v{display:flex; align-items:center; gap:.5rem; margin-top:.45rem; min-width:0; font-size:.78rem}
.ag-key__val{flex:1; min-width:0; font-family:"Fira Code",ui-monospace,monospace; font-size:.78rem; letter-spacing:.04em; word-break:break-all; color:var(--muted); user-select:none}
.ag-key.is-open .ag-key__val{color:var(--fg); letter-spacing:.01em; user-select:all}
.ag-key__u{margin:.45rem 0 0; font-size:.72rem; color:var(--dim)}
.ag-key__t{margin-left:.15rem; color:var(--dim)}
.ag-kv--actions{margin-top:.95rem; padding-top:.85rem; border-top:1px solid var(--line)}
.ag-kv--actions div{grid-template-columns:3.2rem minmax(0,1fr); align-items:start}
.ag-kv--actions dd{flex-direction:column; align-items:flex-start; gap:.1rem}
.ag-key__tag{font-size:.68rem; padding:.1rem .45rem; border-radius:999px; border:1px solid var(--line); color:var(--muted); margin-left:.3rem; white-space:nowrap}
.ag-kv--actions dd .mono{font-size:.7rem; word-break:break-all}
.ag-dc__find{display:flex; align-items:center; gap:.75rem; margin-top:1rem}
.ag-dc__find input{flex:1; min-width:0; font:inherit; font-size:.86rem; padding:.55rem .75rem; min-height:44px; border-radius:10px; color:var(--fg); background:var(--panel-2); border:1px solid var(--line)}
.ag-dc__find input:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ag-dc__n{font-size:.74rem; color:var(--dim); white-space:nowrap}
.ag-dc__list{list-style:none; margin:.8rem 0 0; padding:0; display:flex; flex-direction:column; gap:.4rem; max-height:min(52vh,28rem); overflow:auto}
.ag-dc__opt label{display:grid; grid-template-columns:1.4rem minmax(0,1fr); gap:.7rem; align-items:start; padding:.65rem .75rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel-2); cursor:pointer}
.ag-dc__opt label:hover{border-color:var(--brand)}
.ag-dc__opt input{margin-top:.2rem; width:1.1rem; height:1.1rem; accent-color:var(--brand)}
.ag-dc__opt.is-off label{opacity:.55; cursor:not-allowed}
.ag-dc__txt{display:flex; flex-direction:column; gap:.2rem; min-width:0}
.ag-dc__top{display:flex; gap:.5rem; align-items:center; flex-wrap:wrap}
.ag-dc__who{font-size:.68rem; padding:.1rem .45rem; border-radius:999px; border:1px solid var(--line); color:var(--muted); white-space:nowrap}
.ag-dc__who.is-personal{color:var(--warn); border-color:color-mix(in srgb,var(--warn) 45%,transparent); background:color-mix(in srgb,var(--warn) 10%,transparent)}
.ag-dc__name{font-size:.84rem; font-weight:500}
.ag-dc__sum{font-size:.76rem; line-height:1.45; color:var(--muted)}
.ag-dc__sel{margin-right:auto; font-size:.78rem; color:var(--muted); align-self:center}
.ag-dcp .ag-ed__body{overflow:hidden}
.ag-dc [hidden]{display:none !important}

.ag-flow{padding:1.15rem 1.25rem}
.ag-flow__key{margin:.8rem 0 0; font-size:.78rem; display:flex; gap:.5rem; align-items:center; flex-wrap:wrap}
.ag-flow__steps{list-style:none; margin:.9rem 0 .4rem; padding:0; display:flex; flex-direction:column; gap:.65rem}
.ag-flow__steps li{display:grid; grid-template-columns:1.7rem minmax(0,1fr); gap:.7rem; align-items:start}
.ag-flow__n{width:1.7rem; height:1.7rem; border-radius:50%; display:grid; place-items:center; font-size:.75rem; font-weight:600; color:var(--brand); border:1px solid color-mix(in srgb,var(--brand) 45%,transparent); background:color-mix(in srgb,var(--brand) 10%,transparent)}
.ag-flow__steps b{font-size:.84rem; font-weight:600}
.ag-flow__steps p{margin:.15rem 0 0; font-size:.78rem; line-height:1.5; color:var(--muted)}
.ag-flow .ag-json{margin-top:.7rem}
.ag-flow__t{width:100%; border-collapse:collapse; margin:.6rem 0 0; font-size:.78rem}
.ag-flow__t th{text-align:left; font-size:.7rem; font-weight:500; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); padding:.3rem .5rem}
.ag-flow__t td{padding:.4rem .5rem; border-top:1px solid var(--line); vertical-align:top}
.ag-flow__t td:first-child{white-space:nowrap}
.ag-flow__rules{margin:.7rem 0 0; padding:0 0 0 1.1rem; display:flex; flex-direction:column; gap:.5rem; font-size:.8rem; line-height:1.55; color:var(--muted)}
.ag-flow__rules b{color:var(--fg); font-weight:600}

.ag-pw .ag-ed__body{gap:.6rem}
.ag-pw__err{margin:0; font-size:.8rem; color:var(--bad)}

.ag-ed__form{display:flex; flex-direction:column; max-height:calc(100dvh - 2rem)}
.ag-ed__head{display:flex; align-items:flex-start; gap:.85rem; padding:1.15rem 1.25rem; border-bottom:1px solid var(--line)}
.ag-ed__head div{flex:1; min-width:0}
.ag-ed__head h2{margin:0; font-size:1.05rem; font-weight:600; letter-spacing:-.01em}
.ag-ed__head p{margin:.2rem 0 0; font-size:.78rem; color:var(--muted)}
.ag-x{width:40px; height:40px; display:grid; place-items:center; border-radius:10px; border:1px solid transparent; background:transparent; color:var(--muted); cursor:pointer; flex:none}
.ag-x:hover{color:var(--fg); background:var(--glass-2)}
.ag-x .ico{width:18px; height:18px}
.ag-ed__body{padding:1.1rem 1.25rem; overflow:auto; display:flex; flex-direction:column; gap:.9rem}
.ag-ed__body textarea{resize:vertical; min-height:96px; line-height:1.5}
.ag-ed__dates{display:grid; grid-template-columns:1fr 1fr; gap:.75rem}
.ag-ed__note{margin:-.4rem 0 0}
.ag-ed__check{display:flex; gap:.5rem; align-items:flex-start; font-size:.8rem; cursor:pointer}
.ag-ed__check input{margin-top:.2rem}
.ag-ed__gift{margin:0; padding:0; border:0; display:flex; flex-direction:column; gap:.8rem}
.ag-ed [hidden]{display:none !important}
.ag-ed__gift legend{font-size:.74rem; color:var(--muted); margin-bottom:.45rem; padding:0}
.ag-ed__variant{margin:0; padding:.6rem .75rem; border-radius:8px; font-size:.84rem; font-weight:500; background:var(--panel-2); border:1px solid var(--line)}
.ag-ed__del{margin-right:auto}
.ag-ed__foot{display:flex; justify-content:flex-end; gap:.6rem; padding:.9rem 1.25rem; border-top:1px solid var(--line); background:var(--panel-2)}
.ag-ed__foot .ag-btn{min-height:44px}
@media (max-width:520px){ .ag-ed__dates{grid-template-columns:1fr} .ag-ed__foot .ag-go,.ag-ed__foot .ag-btn{flex:1} }
`;

const SCRIPT = `
(function () {
  var rupiah = function (n) { return 'Rp ' + String(Math.round(Number(n) || 0)).replace(/\\B(?=(\\d{3})+(?!\\d))/g, '.'); };

  // Free shipping: the question carries the old and the new number.
  var ship = document.getElementById('ag-ship');
  if (ship) {
    ship.addEventListener('submit', function () {
      var was = Number(ship.dataset.was);
      var now = Number(ship.querySelector('[name=min_amount]').value);
      ship.dataset.confirm = (was === now ? 'Save free shipping (minimum ' + rupiah(now) + ')?' : 'Change the free shipping threshold from ' + rupiah(was) + ' to ' + rupiah(now) + '?')
        + ' The WhatsApp bot uses this in its next answer.';
    });
  }

  // The editor: one dialog for every promo, voucher and gift, new or existing.
  var dlg = document.getElementById('ag-ed');
  if (dlg) {
    var form = document.getElementById('ag-ed-form');
    var icons = {};
    try { icons = JSON.parse(document.getElementById('ag-icons').textContent); } catch (e) {}
    var LABEL = { promos: 'promo', vouchers: 'voucher', gifts: 'gift' };
    var $ = function (id) { return document.getElementById(id); };
    var detail = $('ag-f-detail');
    var count = function () { $('ag-f-count').textContent = detail.value.length; };
    detail.addEventListener('input', count);

    var open = function (kind, item, forKey, forName) {
      form.reset();
      $('ag-ed-kind').value = kind;
      $('ag-ed-orig').value = item ? item.id : '';
      $('ag-ed-ico').innerHTML = icons[kind] || '';
      $('ag-ed-title').textContent = (item ? 'Edit ' : 'Add ') + LABEL[kind];
      $('ag-ed-go').textContent = item ? 'Save changes' : 'Add';
      $('ag-f-name').value = item ? item.name : '';
      $('ag-f-name').placeholder = { promos: 'e.g. First-purchase discount', vouchers: 'e.g. Old price voucher', gifts: 'e.g. Mystery Gift + Travel Pouch' }[kind];
      $('ag-f-code').value = item && item.code ? item.code : '';
      detail.value = item ? item.detail : '';
      $('ag-f-start').value = item && item.starts_at ? item.starts_at : '';
      $('ag-f-end').value = item && item.ends_at ? item.ends_at : '';
      $('ag-f-url').value = item && item.url ? item.url : '';
      $('ag-f-chat').checked = item ? item.chat !== false : true;
      // A gift is attached to the variant row it was opened from; an older gift that covers
      // several variants keeps all of them.
      var applies = item ? (item.applies_to || []) : (forKey ? [forKey] : []);
      $('ag-f-applies').innerHTML = applies.map(function (k) { return '<input type="hidden" name="applies_to" value="' + k.replace(/[^a-z0-9_]/g, '') + '">'; }).join('');
      $('ag-f-variant').textContent = !applies.length ? 'All products' : applies.length > 1 ? (forName + ' and ' + (applies.length - 1) + ' other variants') : (forName || applies[0]);
      form.dataset.variant = forName || '';
      if (kind === 'gifts') $('ag-ed-title').textContent = (item ? 'Edit gift' : 'Add gift') + (forName ? ' · ' + forName : '');
      var del = $('ag-ed-delbtn');
      del.hidden = !(item && kind === 'gifts');
      if (item && kind === 'gifts') {
        $('ag-ed-del-id').value = item.id;
        $('ag-ed-del').dataset.confirmText = 'Delete gift "' + item.name + '"' + (forName ? ' from ' + forName : '') + '? The bot stops mentioning it from its next answer.';
      }
      var voucher = kind === 'vouchers';
      $('ag-f-code').required = voucher;
      $('ag-f-code-opt').textContent = voucher ? '(required)' : '(optional)';
      $('ag-f-code-wrap').hidden = kind === 'gifts';
      $('ag-f-gift').hidden = kind !== 'gifts';
      count();
      if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
      $('ag-f-name').focus();
    };

    document.addEventListener('click', function (e) {
      var add = e.target.closest('[data-ag-new]');
      if (add) { open(add.getAttribute('data-ag-new'), null, add.getAttribute('data-for'), add.getAttribute('data-variant')); return; }
      var edit = e.target.closest('[data-ag-edit]');
      if (edit) {
        var item = null;
        try { item = JSON.parse(edit.getAttribute('data-item')); } catch (err) {}
        if (item) open(edit.getAttribute('data-kind'), item, edit.getAttribute('data-for'), edit.getAttribute('data-variant'));
        return;
      }
      if (e.target.closest('[data-ag-close]')) dlg.close();
    });
    dlg.addEventListener('click', function (e) { if (e.target === dlg) dlg.close(); });

    // Runs before the house confirmation reads the question, so it names what is saved.
    form.addEventListener('submit', function () {
      var kind = $('ag-ed-kind').value;
      var name = $('ag-f-name').value.trim();
      var isNew = !$('ag-ed-orig').value;
      var end = $('ag-f-end').value;
      var endText = end ? new Date(end + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
      form.dataset.confirm = (isNew ? 'Add ' : 'Save changes to ') + LABEL[kind] + ' "' + name + '"'
        + (kind === 'gifts' && form.dataset.variant ? ' for ' + form.dataset.variant : '')
        + (end ? ', valid until ' + endText : ', with no end date') + '? The WhatsApp bot uses this in its next answer.';
    });
  }

  // Discount vouchers: the picker. The list is what Shopify has; searching filters it as the
  // person types, and nothing is sent to the AI agent until they tick codes and confirm.
  var dcDialog = document.getElementById('ag-dc-pick');
  if (dcDialog) {
    var dcSearch = document.getElementById('ag-dc-search');
    var dcForm = document.getElementById('ag-dc-form');
    var dcRows = Array.prototype.slice.call(dcDialog.querySelectorAll('[data-dc]'));
    var dcNone = document.getElementById('ag-dc-none');
    var dcCount = document.getElementById('ag-dc-n');
    var dcSel = document.getElementById('ag-dc-sel');
    var dcGo = document.getElementById('ag-dc-go');
    var ticked = function () { return Array.prototype.slice.call(dcForm.querySelectorAll('input[name=id]:checked')); };
    var dcFilter = function () {
      var q = dcSearch.value.trim().toLowerCase();
      var shown = 0;
      dcRows.forEach(function (row) {
        var hit = !q || row.getAttribute('data-hay').indexOf(q) !== -1;
        row.hidden = !hit;
        if (hit) shown += 1;
      });
      dcNone.hidden = shown !== 0 || dcRows.length === 0;
      dcCount.textContent = q ? shown + ' of ' + dcRows.length : '';
    };
    var dcTally = function () {
      var n = ticked().length;
      dcSel.textContent = n + ' selected';
      dcGo.disabled = n === 0;
    };
    dcSearch.addEventListener('input', dcFilter);
    dcForm.addEventListener('change', dcTally);
    var dcOpen = document.getElementById('ag-dc-open');
    if (dcOpen) dcOpen.addEventListener('click', function () {
      dcForm.reset(); dcFilter(); dcTally();
      if (dcDialog.showModal) dcDialog.showModal(); else dcDialog.setAttribute('open', '');
      dcSearch.focus();
    });
    dcDialog.querySelectorAll('[data-dc-close]').forEach(function (b) {
      b.addEventListener('click', function () { if (dcDialog.close) dcDialog.close(); else dcDialog.removeAttribute('open'); });
    });
    // The question names the codes, and says so when one is not for everyone.
    dcForm.addEventListener('submit', function () {
      var boxes = ticked();
      var codes = boxes.map(function (b) { return b.getAttribute('data-code'); });
      var personal = boxes.filter(function (b) { return b.getAttribute('data-restricted'); });
      var text = 'Send ' + codes.join(', ') + ' to the AI agent? It can offer ' + (codes.length === 1 ? 'this code' : 'these codes') + ' to buyers from its next answer.';
      if (personal.length) text += ' Careful: ' + personal.map(function (b) { return b.getAttribute('data-code') + ' (' + b.getAttribute('data-restricted').toLowerCase() + ')'; }).join(', ') + ' is not for everyone.';
      dcForm.dataset.confirm = text;
    });
  }

  // API keys: nothing is on the page until the server has checked the person's password.
  var panel = document.getElementById('ag-keys');
  var pw = document.getElementById('ag-pw');
  if (panel && pw) {
    var openBtn = document.getElementById('ag-key-open');
    var hideBtn = document.getElementById('ag-key-hide');
    var clock = document.getElementById('ag-key-t');
    var input = document.getElementById('ag-pw-in');
    var err = document.getElementById('ag-pw-err');
    var go = document.getElementById('ag-pw-go');
    var timer = null;
    var SHOW_SECONDS = 30;
    var MASK = '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022';

    var hideKeys = function () {
      if (timer) { window.clearInterval(timer); timer = null; }
      panel.querySelectorAll('.ag-key').forEach(function (row) {
        row.classList.remove('is-open');
        var val = row.querySelector('.ag-key__val');
        if (val) { val.textContent = MASK; val.setAttribute('aria-label', 'Hidden'); }
        var copy = row.querySelector('[data-key-copy]');
        if (copy) copy.hidden = true;
      });
      if (hideBtn) hideBtn.hidden = true;
      if (openBtn) openBtn.hidden = false;
    };

    var showKeys = function (keys) {
      keys.forEach(function (k) {
        var row = panel.querySelector('.ag-key[data-key="' + k.id + '"]');
        if (!row) return;
        row.classList.add('is-open');
        var val = row.querySelector('.ag-key__val');
        val.textContent = k.value;
        val.removeAttribute('aria-label');
        var copy = row.querySelector('[data-key-copy]');
        if (copy) copy.hidden = false;
      });
      openBtn.hidden = true;
      hideBtn.hidden = false;
      var left = SHOW_SECONDS;
      clock.textContent = left + 's';
      timer = window.setInterval(function () {
        left -= 1;
        clock.textContent = left + 's';
        if (left <= 0) hideKeys();
      }, 1000);
    };

    var closePw = function () { input.value = ''; err.hidden = true; if (pw.close) pw.close(); else pw.removeAttribute('open'); };

    if (openBtn) openBtn.addEventListener('click', function () {
      err.hidden = true;
      input.value = '';
      if (pw.showModal) pw.showModal(); else pw.setAttribute('open', '');
      input.focus();
    });
    if (hideBtn) hideBtn.addEventListener('click', hideKeys);
    pw.querySelectorAll('[data-pw-close]').forEach(function (b) { b.addEventListener('click', closePw); });

    document.getElementById('ag-pw-form').addEventListener('submit', function (e) {
      e.preventDefault();
      if (!input.value) return;
      go.disabled = true;
      var body = new URLSearchParams();
      body.set('csrf', panel.dataset.csrf);
      body.set('view', 'agent');
      body.set('action', 'agent_reveal_keys');
      body.set('password', input.value);
      fetch(location.pathname, { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: body.toString() })
        .then(function (r) { return r.json().catch(function () { return { ok: false, error: 'Unexpected answer. Reload the page.' }; }); })
        .then(function (out) {
          go.disabled = false;
          if (!out.ok) {
            err.textContent = out.retryIn ? out.error + ' (' + Math.ceil(out.retryIn / 60) + ' min)' : out.error;
            err.hidden = false;
            input.select();
            return;
          }
          closePw();
          showKeys(out.keys);
        })
        .catch(function () { go.disabled = false; err.textContent = 'Could not reach the server. Try again.'; err.hidden = false; });
    });

    // A revealed key never outlives the view of it:
    // not behind a tab switch, not in a back-forward restore.
    window.addEventListener('pagehide', hideKeys);
    document.addEventListener('visibilitychange', function () { if (document.hidden) hideKeys(); });

    panel.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-key-copy]');
      if (!btn) return;
      var val = btn.closest('.ag-key').querySelector('.ag-key__val');
      if (!navigator.clipboard || !val) return;
      navigator.clipboard.writeText(val.textContent).then(function () {
        btn.classList.add('is-done');
        window.setTimeout(function () { btn.classList.remove('is-done'); }, 1600);
      });
    });
  }

  // Copy buttons: the payload, the URL and the curl line.
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('[data-copy]');
    if (!btn) return;
    var src = document.querySelector(btn.getAttribute('data-copy'));
    if (!src || !navigator.clipboard) return;
    navigator.clipboard.writeText(src.textContent).then(function () {
      var label = btn.querySelector('span');
      var was = label ? label.textContent : '';
      btn.classList.add('is-done');
      if (label) label.textContent = 'Copied';
      window.setTimeout(function () { btn.classList.remove('is-done'); if (label) label.textContent = was; }, 1600);
    });
  });
})();
`;
