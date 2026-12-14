import crypto from 'node:crypto';
import { readDoc, updateDoc } from '../store/index.js';
import { credentials } from '../dashboard-auth.js';

/**
 * Sign in to the Claude connector with your own Treelogy login.
 *
 * OAuth 2.1 as Claude's connector client speaks it: authorization code with PKCE (S256),
 * public clients registered on the fly, short access tokens, rotating refresh tokens.
 * Nobody copies a token anywhere: Claude opens the Treelogy sign-in, the person signs in
 * as themselves and presses Allow, and Claude holds a grant that belongs to that person.
 *
 * What is kept, and what is not:
 *  - A client id is a signed statement of its own redirect addresses. Registering a
 *    client stores nothing, so a stranger registering ten thousand of them costs nothing.
 *  - An authorization code lives two minutes, in memory, and works once.
 *  - A grant (one per connected Claude: claude.ai, Claude Code ...) is a small record
 *    holding only the hash of its refresh token. An access token is a signed statement
 *    "grant X until T" and is honoured only while the grant still exists, so revoking
 *    ends access at once; a person's role and status are read live on every call.
 */

export const SCOPE = 'mcp:read';
export const ACCESS_TTL = 3600;
export const REFRESH_TTL = 30 * 24 * 3600;
export const CODE_TTL = 120;
export const GRANTS_DOC = 'auth/mcp-grants.json';
export const MAX_GRANTS_PER_USER = 5;
const EMPTY = { grants: {} };

const now = () => Math.floor(Date.now() / 1000);
const b64 = (v) => Buffer.from(v, 'utf8').toString('base64url');
const unb64 = (v) => Buffer.from(v, 'base64url').toString('utf8');
const sha = (v) => crypto.createHash('sha256').update(String(v ?? '')).digest();
const sameString = (a, b) => { const x = sha(a); const y = sha(b); return crypto.timingSafeEqual(x, y); };

const signingKey = () => {
  const { signingKey: key } = credentials();
  if (!key) throw Object.assign(new Error('signing key not configured'), { oauth: 'server_error' });
  return key;
};
const mac = (domain, payload) => crypto.createHmac('sha256', signingKey()).update(`${domain}:${payload}`).digest('base64url').slice(0, 32);

export class OAuthError extends Error {
  constructor(code, description, status = 400) { super(description); this.code = code; this.status = status; }
}

/* ---- clients: registered by Claude on the fly, stateless -------------------------------- */

const HOSTED = new Set(['https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback']);
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Only Claude's own callbacks. A client that wants any other address is refused, so the consent page can never be pointed at a stranger. */
export function redirectRegistrable(uri) {
  if (HOSTED.has(uri)) return true;
  try {
    const u = new URL(uri);
    return u.protocol === 'http:' && LOOPBACK.has(u.hostname) && u.pathname.startsWith('/') && !u.username && !u.hash;
  } catch { return false; }
}

/** The exact address, or - for a loopback client - the same address on any port (RFC 8252). */
export function redirectMatches(registered, asked) {
  if (registered.includes(asked)) return true;
  try {
    const a = new URL(asked);
    if (a.protocol !== 'http:' || !LOOPBACK.has(a.hostname)) return false;
    return registered.some((r) => { const u = new URL(r); return u.protocol === 'http:' && u.hostname === a.hostname && u.pathname === a.pathname; });
  } catch { return false; }
}

export function registerClient(body) {
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris.map(String) : [];
  if (!uris.length || uris.length > 5) throw new OAuthError('invalid_redirect_uri', 'redirect_uris must list 1 to 5 addresses');
  const bad = uris.find((u) => !redirectRegistrable(u));
  if (bad) throw new OAuthError('invalid_redirect_uri', 'only Claude\'s own callback addresses can be registered');
  const name = String(body?.client_name ?? 'Claude').replace(/[^\p{L}\p{N} ._()-]/gu, '').slice(0, 60) || 'Claude';
  const payload = b64(JSON.stringify({ u: uris, n: name, t: now() }));
  return { client_id: `c_${payload}.${mac('client', payload)}`, client_name: name, redirect_uris: uris };
}

/** The registered client behind an id, or null. */
export function readClient(clientId) {
  const m = /^c_([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(String(clientId ?? ''));
  if (!m || !sameString(m[2], mac('client', m[1]))) return null;
  try {
    const { u, n } = JSON.parse(unb64(m[1]));
    return Array.isArray(u) ? { id: clientId, redirectUris: u, name: String(n ?? 'Claude') } : null;
  } catch { return null; }
}

/* ---- authorization codes: two minutes, once, in memory ----------------------------------- */

const codes = new Map();
export const resetCodes = () => codes.clear();

export function issueCode({ client, redirectUri, challenge, userId }) {
  const t = now();
  for (const [k, v] of codes) if (v.exp < t) codes.delete(k);
  const code = crypto.randomBytes(32).toString('base64url');
  codes.set(sha(code).toString('hex'), { clientId: client.id, clientName: client.name, redirectUri, challenge, userId, exp: t + CODE_TTL });
  return code;
}

export const pkceChallenge = (verifier) => crypto.createHash('sha256').update(String(verifier)).digest('base64url');

/** Spend a code. A code used twice, or with the wrong verifier, is gone either way. */
export function redeemCode(code, { clientId, redirectUri, verifier }) {
  const key = sha(code ?? '').toString('hex');
  const rec = codes.get(key);
  codes.delete(key);
  if (!rec || rec.exp < now()) throw new OAuthError('invalid_grant', 'That code is expired or was already used');
  if (rec.clientId !== clientId || rec.redirectUri !== redirectUri) throw new OAuthError('invalid_grant', 'The code was not issued to this client');
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier ?? '') || !sameString(pkceChallenge(verifier), rec.challenge)) throw new OAuthError('invalid_grant', 'PKCE verification failed');
  return rec;
}

/* ---- grants and tokens ------------------------------------------------------------------- */

const mintRefresh = () => `tlr_${crypto.randomBytes(32).toString('base64url')}`;
const refreshHash = (r) => sha(r).toString('hex');
const mintAccess = (gid) => {
  const payload = b64(`${gid}|${now() + ACCESS_TTL}`);
  return `tla_${payload}.${mac('access', payload)}`;
};
const bundle = (gid, refresh) => ({
  access_token: mintAccess(gid), token_type: 'Bearer', expires_in: ACCESS_TTL, refresh_token: refresh, scope: SCOPE,
});

/** A new grant for this person, from a spent code. */
export async function createGrant({ userId, clientName }) {
  const gid = crypto.randomBytes(9).toString('base64url');
  const refresh = mintRefresh();
  await updateDoc(GRANTS_DOC, (doc) => {
    const next = doc ?? structuredClone(EMPTY);
    next.grants ??= {};
    const mine = Object.entries(next.grants).filter(([, g]) => g.userId === userId).sort((a, b) => a[1].createdAt - b[1].createdAt);
    while (mine.length >= MAX_GRANTS_PER_USER) delete next.grants[mine.shift()[0]];
    next.grants[gid] = { userId, client: clientName, createdAt: now(), lastUsedAt: null, refresh: refreshHash(refresh), prev: null, refreshExp: now() + REFRESH_TTL };
    return next;
  }, structuredClone(EMPTY));
  return bundle(gid, refresh);
}

/** Trade a refresh token for a fresh pair. The old one dies; showing it again ends the whole grant. */
export async function rotateGrant(refresh) {
  const h = refreshHash(refresh ?? '');
  let result = null; let reused = false;
  await updateDoc(GRANTS_DOC, (doc) => {
    const next = doc ?? structuredClone(EMPTY);
    const entry = Object.entries(next.grants ?? {}).find(([, g]) => g.refresh === h || g.prev === h);
    if (!entry) return next;
    const [gid, g] = entry;
    if (g.prev === h) { delete next.grants[gid]; reused = true; return next; }
    if (g.refreshExp < now()) { delete next.grants[gid]; return next; }
    const fresh = mintRefresh();
    g.prev = g.refresh; g.refresh = refreshHash(fresh); g.refreshExp = now() + REFRESH_TTL; g.lastUsedAt = now();
    result = { gid, userId: g.userId, fresh };
    return next;
  }, structuredClone(EMPTY));
  if (!result) throw new OAuthError('invalid_grant', reused ? 'That refresh token was already used, so the connection was ended. Connect again.' : 'The refresh token is not valid. Connect again.');
  return { userId: result.userId, ...bundle(result.gid, result.fresh) };
}

/** Who an access token speaks for, or null: signature, expiry, and the grant still standing. */
export async function verifyAccess(token) {
  const m = /^tla_([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]{32})$/.exec(String(token ?? ''));
  if (!m) return null;
  let ok = false;
  try { ok = sameString(m[2], mac('access', m[1])); } catch { return null; }
  if (!ok) return null;
  const [gid, exp] = unb64(m[1]).split('|');
  if (Number(exp) < now()) return null;
  const doc = await readDoc(GRANTS_DOC).catch(() => null);
  const g = doc?.grants?.[gid];
  return g ? { gid, userId: g.userId, lastUsedAt: g.lastUsedAt ?? null } : null;
}

/** Note a use, at most once a minute per grant. */
export async function touchGrant(gid, lastUsedAt) {
  if (lastUsedAt && now() - lastUsedAt < 60) return;
  await updateDoc(GRANTS_DOC, (doc) => { const g = doc?.grants?.[gid]; if (g) g.lastUsedAt = now(); return doc; }, structuredClone(EMPTY)).catch(() => {});
}

/** End every connection of this person. Returns how many there were. */
export async function disconnectUser(userId) {
  let n = 0;
  await updateDoc(GRANTS_DOC, (doc) => {
    const next = doc ?? structuredClone(EMPTY);
    for (const [gid, g] of Object.entries(next.grants ?? {})) if (g.userId === userId) { delete next.grants[gid]; n += 1; }
    return next;
  }, structuredClone(EMPTY));
  return n;
}

/** Per person: how many Claudes are connected and when one last asked, {userId: {count, lastUsedAt, since}}. */
export async function connections() {
  const doc = await readDoc(GRANTS_DOC).catch(() => null);
  const out = {};
  for (const g of Object.values(doc?.grants ?? {})) {
    const c = out[g.userId] ??= { count: 0, lastUsedAt: null, since: g.createdAt };
    c.count += 1; c.since = Math.min(c.since, g.createdAt);
    if (g.lastUsedAt && g.lastUsedAt > (c.lastUsedAt ?? 0)) c.lastUsedAt = g.lastUsedAt;
  }
  return out;
}
