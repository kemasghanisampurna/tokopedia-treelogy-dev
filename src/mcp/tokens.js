import crypto from 'node:crypto';
import { readDoc, updateDoc } from '../store/index.js';

/**
 * Personal tokens for the read-only Claude connector.
 *
 * One token per person, shown once and never stored: the document keeps only its SHA-256.
 * The token is 256 bits of randomness, so a plain hash is enough (there is nothing to
 * brute-force) and a lookup by hash needs no comparison that could leak timing.
 *
 * A token is only a way in. What it may do is decided on every call from the person it
 * belongs to - their role, and whether they are still active - so disabling or deleting a
 * user, or changing their role, takes effect on the very next request with nothing to revoke.
 */

export const MCP_TOKENS_DOC = 'auth/mcp-tokens.json';
export const TOKEN_PREFIX = 'tlm_';
const EMPTY = { byHash: {}, byUser: {} };
const TOUCH_EVERY_SECONDS = 60;

const now = () => Math.floor(Date.now() / 1000);
export const hashToken = (token) => crypto.createHash('sha256').update(String(token ?? '')).digest('hex');
export const looksLikeToken = (value) => /^tlm_[A-Za-z0-9_-]{43}$/.test(String(value ?? ''));
const mint = () => `${TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;

const publicOf = (hash, rec) => rec && ({
  userId: rec.userId,
  hint: rec.hint,
  createdAt: rec.createdAt,
  createdBy: rec.createdBy ?? '',
  lastUsedAt: rec.lastUsedAt ?? null,
  id: hash.slice(0, 8),
});

/** Every person's token status, {userId: {...}}, without anything that opens a door. */
export async function listTokens() {
  const doc = (await readDoc(MCP_TOKENS_DOC).catch(() => null)) ?? EMPTY;
  return Object.fromEntries(Object.entries(doc.byUser ?? {}).map(([userId, hash]) => [userId, publicOf(hash, doc.byHash?.[hash])]).filter(([, v]) => v));
}

/** A new token for this person, replacing any they had. The token is returned once. */
export async function issueToken(userId, { by = '' } = {}) {
  const token = mint();
  const hash = hashToken(token);
  await updateDoc(MCP_TOKENS_DOC, (doc) => {
    const next = doc ?? structuredClone(EMPTY);
    next.byHash ??= {}; next.byUser ??= {};
    const old = next.byUser[userId];
    if (old) delete next.byHash[old];
    next.byHash[hash] = { userId, hint: token.slice(-4), createdAt: now(), createdBy: by, lastUsedAt: null };
    next.byUser[userId] = hash;
    return next;
  }, structuredClone(EMPTY));
  return { token, hint: token.slice(-4) };
}

export async function revokeToken(userId) {
  let had = false;
  await updateDoc(MCP_TOKENS_DOC, (doc) => {
    const next = doc ?? structuredClone(EMPTY);
    const hash = next.byUser?.[userId];
    if (hash) { had = true; delete next.byHash[hash]; delete next.byUser[userId]; }
    return next;
  }, structuredClone(EMPTY));
  return had;
}

/** Who a token belongs to, or null. Never throws: an unreadable store means no. */
export async function resolveToken(raw) {
  if (!looksLikeToken(raw)) return null;
  const hash = hashToken(raw);
  const doc = await readDoc(MCP_TOKENS_DOC).catch(() => null);
  const rec = doc?.byHash?.[hash];
  return rec ? { userId: rec.userId, hash, lastUsedAt: rec.lastUsedAt ?? null } : null;
}

/** Note a use, at most once a minute per token: a busy conversation must not be a write storm. */
export async function touchToken(hash, lastUsedAt) {
  if (lastUsedAt && now() - lastUsedAt < TOUCH_EVERY_SECONDS) return;
  await updateDoc(MCP_TOKENS_DOC, (doc) => {
    const rec = doc?.byHash?.[hash];
    if (!rec) return doc;
    rec.lastUsedAt = now();
    return doc;
  }, structuredClone(EMPTY)).catch(() => {});
}

/** Drop the token of a deleted user. */
export const dropTokenOf = (userId) => revokeToken(userId).catch(() => false);
