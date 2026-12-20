import { readDoc, updateDoc } from '../store/index.js';
import { loadDiscounts } from './discounts.js';

/**
 * Which of Shopify's discount codes the AI agent is allowed to offer.
 *
 * Nothing is offered until a person chooses it: the list of every code Shopify has is for
 * choosing from, not for sending. A choice is only the code's Shopify id (plus the code and name
 * as they were, for the activity log and for showing a code Shopify has since ended). Whether the
 * bot can actually use it today is still Shopify's word - ended, scheduled or used-up codes are
 * not sent even when chosen (see buildCatalog).
 */

export const PICKS_DOC = 'agent/discount-picks.json';
const EMPTY = { version: 1, picks: [] };

/** Never rejects: a choice that cannot be read sends nothing, which is the safe way to be wrong. */
export async function loadPicks({ read = readDoc } = {}) {
  try {
    const doc = await read(PICKS_DOC);
    return Array.isArray(doc?.picks) ? doc.picks : [];
  } catch (error) {
    console.warn(`agent: pilihan diskon tidak terbaca - ${error.message}`);
    return [];
  }
}

/**
 * @param {string[]} ids Shopify discount ids as listed on the dashboard
 * @returns {Promise<{added: object[]}>} the ones newly chosen (one already chosen is left alone)
 */
export async function addPicks(ids, by, { discounts = loadDiscounts, update = updateDoc, now = () => Math.floor(Date.now() / 1000) } = {}) {
  const wanted = [...new Set((ids ?? []).map((id) => String(id ?? '').trim()).filter(Boolean))];
  if (wanted.length === 0) throw new Error('choose at least one discount to add');

  const live = await discounts();
  if (live.status !== 'ok') throw new Error('Shopify discounts could not be read right now, so nothing was added');
  const chosen = wanted.map((id) => {
    const row = live.items.find((d) => d.id === id);
    if (!row) throw new Error(`discount ${id} is not in Shopify any more - reload the page`);
    if (row.status !== 'active') throw new Error(`discount ${row.code} is not active in Shopify, so it cannot be sent to the AI agent`);
    return row;
  });

  let added = [];
  await update(PICKS_DOC, (doc) => {
    const picks = Array.isArray(doc?.picks) ? [...doc.picks] : [];
    added = [];
    for (const row of chosen) {
      if (picks.some((p) => p.id === row.id)) continue;
      const pick = { id: row.id, code: row.code, name: row.name, added_by: { id: by.id, name: by.name, email: by.email }, added_at: now() };
      picks.push(pick);
      added.push(pick);
    }
    return { version: 1, picks };
  }, EMPTY);
  return { added };
}

export async function removePick(id, by, { update = updateDoc } = {}) {
  let removed = null;
  await update(PICKS_DOC, (doc) => {
    const picks = Array.isArray(doc?.picks) ? [...doc.picks] : [];
    const index = picks.findIndex((p) => p.id === String(id));
    removed = index === -1 ? null : picks.splice(index, 1)[0];
    return { version: 1, picks };
  }, EMPTY);
  if (!removed) throw new Error('that discount is no longer chosen - reload the page');
  return { removed, by };
}
