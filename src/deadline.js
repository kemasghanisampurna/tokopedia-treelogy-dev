import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * A budget for the work behind one request.
 *
 * Qontak gives up on an action after a while and the bot then tells the buyer something broke.
 * The clients underneath (Shopify retries up to five times, each allowed thirty seconds) know
 * nothing of that, so one slow upstream could outlast the caller by minutes. A request now runs
 * inside a budget, and every client asks how much is left: it shortens its own timeout to fit and
 * stops retrying when a retry could no longer finish. Outside a request there is no budget and
 * nothing changes.
 */

const store = new AsyncLocalStorage();

export class DeadlineError extends Error {
  constructor() {
    super('batas waktu permintaan habis');
    this.name = 'DeadlineError';
    this.timeout = true;
  }
}

/** Run `fn` with `ms` to finish. */
export const withDeadline = (ms, fn) => store.run({ until: Date.now() + ms }, fn);

/** Milliseconds left in the current request's budget; Infinity outside one. */
export function remaining() {
  const budget = store.getStore();
  return budget ? Math.max(0, budget.until - Date.now()) : Infinity;
}

/** A per-call timeout: the usual one, cut to what is left. Throws when nothing is. */
export function timeoutFor(ms) {
  const left = remaining();
  if (left <= 0) throw new DeadlineError();
  return Math.min(ms, left);
}

/** Whether waiting `ms` and trying again could still finish. */
export const canWait = (ms) => remaining() > ms + 250;
