import { can } from '../users.js';
import { login, attemptState, isLockedOut, recordFailure, clearFailures } from '../dashboard-auth.js';
import { recordActivity } from '../audit.js';

/**
 * "Show key" on the AI Agent menu.
 *
 * The keys are the passwords of the endpoints the WhatsApp bot calls, one of which makes
 * Xendit invoices. So the page itself never carries them - it only says whether each is
 * set - and showing one is a separate request that:
 *   - is for people who manage users (owner, admin), not for every role that can edit offers;
 *   - needs the asker's own password again, so a session left open on a screen is not enough;
 *   - counts wrong passwords per person and locks after five, like the sign-in does;
 *   - writes who looked and when to the activity log - never the key.
 */

/** Each key the bot's actions send in the `x-api-key` header. */
export const KEYS = [
  { id: 'payment', env: 'PAYMENT_API_KEY', label: 'Payment & order key', header: 'x-api-key', used: 'check_shipping, create_payment_link, check_payment, get_order_status, change_order, create_support_ticket' },
  { id: 'catalog', env: 'CATALOG_API_KEY', label: 'Catalog key', header: 'x-api-key', used: 'get_catalog' },
];

/** What the page may know without asking: whether each key is set. No value. */
export const keyStatus = (env = process.env) =>
  KEYS.map(({ id, label, header, used, env: name }) => ({ id, label, header, used, name, set: Boolean(env[name]) }));

/** Failed attempts are counted per person, not per address: a new IP does not reset it. */
const counterFor = (user) => `reveal:${user.id}`;

const defaults = () => ({
  env: process.env,
  verify: login,
  attempts: attemptState,
  fail: recordFailure,
  clear: clearFailures,
  record: recordActivity,
});

/**
 * @returns {Promise<{ok: true, keys: {id: string, label: string, header: string, value: string}[]}
 *   | {ok: false, status: number, error: string, retryIn?: number}>}
 */
export async function revealKeys({ user, password, ip }, deps = {}) {
  const { env, verify, attempts, fail, clear, record } = { ...defaults(), ...deps };
  const counter = counterFor(user ?? {});
  const note = (status, summary, error) =>
    record({ actor: user, ip, menu: 'agent', action: 'agent_reveal_keys', verb: 'read', status, target: 'API keys', summary, ...(error ? { error } : {}) });

  if (!can(user, 'users')) return { ok: false, status: 403, error: 'Only an admin or the owner can show the API keys.' };
  if (!password) return { ok: false, status: 400, error: 'Enter your password to show the keys.' };

  const state = await attempts(counter);
  if (isLockedOut(state)) {
    return { ok: false, status: 429, error: 'Too many wrong passwords. Try again later.', retryIn: state.lockedUntil - Math.floor(Date.now() / 1000) };
  }

  const account = await verify(user.email, password);
  if (!account || account.id !== user.id) {
    const next = await fail(counter);
    await note('failed', `${user.name} tried to show the API keys with a wrong password`, 'wrong password');
    return next.lockedUntil > Math.floor(Date.now() / 1000)
      ? { ok: false, status: 429, error: 'Too many wrong passwords. Try again later.', retryIn: next.lockedUntil - Math.floor(Date.now() / 1000) }
      : { ok: false, status: 401, error: 'That password is not right.' };
  }

  await clear(counter);
  const keys = KEYS.filter((k) => env[k.env]).map((k) => ({ id: k.id, label: k.label, header: k.header, value: env[k.env] }));
  await note('ok', `${user.name} showed the API keys (${keys.map((k) => k.label).join(', ') || 'none set'})`);
  return { ok: true, keys };
}
