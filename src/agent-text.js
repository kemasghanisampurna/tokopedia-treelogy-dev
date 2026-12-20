import { rupiahText, AGENT_ZONE } from './agent/catalog.js';

/**
 * Sentences the bot may send as they are.
 *
 * The QA rounds showed one thing again and again: whatever the server writes the bot repeats, and
 * whatever the bot has to compose it varies. So the words a buyer reads - an amount, a deadline, a
 * list of lines - are made here, once, and handed over ready.
 */

export const rp = (amount) => rupiahText(amount);

const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const WITA_MS = 8 * 3_600_000;

/** "Sabtu, 21 Des 2026 14:05 WITA" - an ISO time or epoch ms, in the shop's own clock; '' when it is not a time. */
export function witaText(value) {
  const ms = typeof value === 'number' ? value : Date.parse(value ?? '');
  if (!Number.isFinite(ms)) return '';
  const d = new Date(ms + WITA_MS);
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${d.toISOString().slice(11, 16)} WITA`;
}

/** What the buyer calls the shipping: Shopify's "Domestic Shipping" is nothing they have heard of. */
export function shippingLabel(title, method = 'regular') {
  const text = String(title ?? '');
  if (method === 'instant') return 'Ongkir (instan)';
  if (method === 'same_day') return 'Ongkir (same day)';
  if (!text || /domestic|regular|reguler|standard/i.test(text)) return 'Ongkir (reguler)';
  return `Ongkir (${text})`;
}

/** Words that tell a buyer something broke. The tests keep every customer_message free of them. */
export const TECHNICAL_WORDS = /\b(error|kendala|gangguan|sistem|gagal|teknis|server|timeout)\b/i;

export { AGENT_ZONE };
