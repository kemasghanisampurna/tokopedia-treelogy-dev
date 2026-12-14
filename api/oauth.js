import { publicBaseUrl } from '../src/config.js';
import {
  SCOPE, OAuthError, registerClient, readClient, redirectMatches, issueCode, redeemCode, createGrant, rotateGrant, disconnectUser,
  ACCESS_TTL,
} from '../src/mcp/oauth.js';
import { mcpEligible, mcpWhyNot } from '../src/mcp/access.js';
import { renderConsent } from '../src/pages/claude.js';
import { renderLogin, dashboardError } from '../src/dashboard-page.js';
import {
  COOKIE_NAME, parseCookies, authenticate, login, sessionCookie, issueSession, csrfToken, csrfValid, readFormBody,
  callerIp, attemptState, isLockedOut, recordFailure, clearFailures,
} from '../src/dashboard-auth.js';
import { touchLogin, findUser } from '../src/users.js';
import { recordActivity } from '../src/audit.js';

/**
 * The sign-in half of the Claude connector: discovery documents, client registration,
 * the page where a person says Allow, and the token endpoint. See src/mcp/oauth.js for
 * what is kept and why. Claude gives these endpoints ten seconds each, so nothing here
 * waits on anything slow.
 */

const PATHS = { authorize: '/api/oauth/authorize', token: '/api/oauth/token', register: '/api/oauth/register' };
const send = (res, status, body, headers = {}) => {
  const isString = typeof body === 'string';
  res.writeHead(status, { 'Content-Type': isString ? 'text/html; charset=utf-8' : 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body === undefined ? '' : isString ? body : JSON.stringify(body));
};
const redirect = (res, location, headers = {}) => { res.writeHead(302, { Location: location, 'Cache-Control': 'no-store', ...headers }); res.end(); };
const page = (res, status, html, extra = {}) => send(res, status, html, { 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'", ...extra });

/** A little breathing room per address; the secrets are long enough that this is about noise, not guessing. */
const seen = new Map();
const busy = (ip, limit = 120) => {
  const t = Date.now();
  const hits = (seen.get(ip) ?? []).filter((x) => t - x < 60_000);
  hits.push(t); seen.set(ip, hits);
  return hits.length > limit;
};

export const resourceUrl = () => `${publicBaseUrl()}/api/mcp`;

const protectedResource = () => ({
  resource: resourceUrl(),
  authorization_servers: [publicBaseUrl()],
  scopes_supported: [SCOPE],
  bearer_methods_supported: ['header'],
  resource_name: 'Treelogy dashboard (read-only)',
});
const serverMetadata = () => {
  const base = publicBaseUrl();
  return {
    issuer: base,
    authorization_endpoint: `${base}${PATHS.authorize}`,
    token_endpoint: `${base}${PATHS.token}`,
    registration_endpoint: `${base}${PATHS.register}`,
    scopes_supported: [SCOPE],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    token_endpoint_auth_methods_supported: ['none'],
    code_challenge_methods_supported: ['S256'],
    authorization_response_iss_parameter_supported: true,
  };
};

async function readJson(req, limit = 8192) {
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > limit) throw new Error('too large'); chunks.push(c); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

const tokenError = (res, error) => {
  const status = error instanceof OAuthError ? error.status : 500;
  send(res, status, { error: error instanceof OAuthError ? error.code : 'server_error', error_description: error instanceof OAuthError ? error.message : 'try again' }, { Pragma: 'no-cache' });
};

/* ---------------------------------------------------------------- authorize */

/** What the request asks for, validated. An unknown client or address is shown to the person, never redirected to. */
function readAuthRequest(params) {
  const client = readClient(params.get('client_id'));
  const redirectUri = params.get('redirect_uri') ?? '';
  if (!client) throw Object.assign(new Error('This Claude connection request is not recognised. Start again from the Claude button in Treelogy.'), { show: true });
  if (!redirectUri || !redirectMatches(client.redirectUris, redirectUri)) throw Object.assign(new Error('The return address does not match what Claude registered.'), { show: true });
  const fail = (error, description) => Object.assign(new Error(description), { redirectError: error });
  if (params.get('response_type') !== 'code') throw fail('unsupported_response_type', 'response_type must be code');
  const challenge = params.get('code_challenge') ?? '';
  if (params.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) throw fail('invalid_request', 'PKCE with S256 is required');
  const resource = params.get('resource');
  if (resource && resource.replace(/\/$/, '') !== resourceUrl()) throw fail('invalid_target', 'unknown resource');
  return { client, redirectUri, challenge, state: params.get('state') ?? '' };
}

const back = (redirectUri, pairs) => {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries({ ...pairs, iss: publicBaseUrl() })) if (v !== '' && v !== undefined) u.searchParams.set(k, v);
  return u.toString();
};

async function authorize(req, res, url) {
  res.setHeader('Referrer-Policy', 'no-referrer');
  let ask;
  try { ask = readAuthRequest(url.searchParams); } catch (error) {
    if (error.redirectError) {
      // Client and address are known good (checked first), so a refusal can go back to Claude.
      const client = readClient(url.searchParams.get('client_id'));
      return redirect(res, back(url.searchParams.get('redirect_uri'), { error: error.redirectError, error_description: error.message, state: url.searchParams.get('state') ?? '' }), { 'X-Client': client?.name ?? '' });
    }
    return page(res, 400, dashboardError('Cannot connect', error.message));
  }
  const here = `${url.pathname}${url.search}`;
  const ip = callerIp(req);
  const session = parseCookies(req.headers.cookie)[COOKIE_NAME];
  const user = await authenticate(session);
  const form = req.method === 'POST' ? await readFormBody(req, 8192).catch(() => null) : null;
  if (req.method === 'POST' && !form) return page(res, 400, dashboardError('Cannot connect', 'The form could not be read.'));

  // Not signed in: the ordinary Treelogy sign-in, then straight back here.
  if (!user) {
    if (!form) return page(res, 200, renderLogin({ redirectTo: here }));
    const state = await attemptState(ip);
    if (isLockedOut(state)) return page(res, 429, renderLogin({ lockedFor: state.lockedUntil - Math.floor(Date.now() / 1000), redirectTo: here }));
    const email = form.get('email') ?? '';
    const account = await login(email, form.get('password'));
    if (!account) {
      const next = await recordFailure(ip);
      return page(res, 401, renderLogin({ failed: true, email, lockedFor: next.lockedUntil ? next.lockedUntil - Math.floor(Date.now() / 1000) : 0, redirectTo: here }));
    }
    await clearFailures(ip);
    await touchLogin(account.id);
    await recordActivity({ actor: account, ip, menu: 'auth', action: 'login', verb: 'login', summary: `${account.name} signed in (to connect Claude)` });
    return redirect(res, here, { 'Set-Cookie': sessionCookie(issueSession(account)) });
  }

  if (!mcpEligible(user)) return page(res, 403, dashboardError('Claude is not available for your account', mcpWhyNot(user) || 'Ask an admin.'));

  if (!form) return page(res, 200, renderConsent({ user, client: ask.client, redirectHost: new URL(ask.redirectUri).host, csrf: csrfToken(session), action: here }));

  if (!csrfValid(session, form.get('csrf'))) return page(res, 403, dashboardError('Request rejected', 'The form token does not match. Go back and try again.'));
  if (form.get('decision') !== 'allow') {
    return redirect(res, back(ask.redirectUri, { error: 'access_denied', error_description: 'The person chose not to connect', state: ask.state }));
  }
  const code = issueCode({ client: ask.client, redirectUri: ask.redirectUri, challenge: ask.challenge, userId: user.id });
  await recordActivity({ actor: user, ip, menu: 'agent', action: 'mcp_connect', verb: 'activate', target: ask.client.name, summary: `Connected ${ask.client.name} (read-only) with their own login` });
  return redirect(res, back(ask.redirectUri, { code, state: ask.state }));
}

/* -------------------------------------------------------------------- token */

async function token(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'invalid_request', error_description: 'POST only' }, { Allow: 'POST' });
  let p;
  try {
    p = /json/i.test(req.headers['content-type'] ?? '') ? new Map(Object.entries(await readJson(req))) : await readFormBody(req, 8192);
  } catch { return tokenError(res, new OAuthError('invalid_request', 'The body could not be read')); }
  const get = (k) => String(p.get(k) ?? '');
  try {
    if (get('grant_type') === 'authorization_code') {
      const client = readClient(get('client_id'));
      if (!client) throw new OAuthError('invalid_client', 'Unknown client', 401);
      const rec = redeemCode(get('code'), { clientId: client.id, redirectUri: get('redirect_uri'), verifier: get('code_verifier') });
      const user = await findUser(rec.userId).catch(() => null);
      if (!mcpEligible(user)) throw new OAuthError('invalid_grant', 'This account can no longer use the connector');
      return send(res, 200, await createGrant({ userId: user.id, clientName: rec.clientName }), { Pragma: 'no-cache' });
    }
    if (get('grant_type') === 'refresh_token') {
      const out = await rotateGrant(get('refresh_token'));
      const user = await findUser(out.userId).catch(() => null);
      if (!mcpEligible(user)) { await disconnectUser(out.userId); throw new OAuthError('invalid_grant', 'This account can no longer use the connector'); }
      const { userId, ...bundle } = out;
      return send(res, 200, bundle, { Pragma: 'no-cache' });
    }
    throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token');
  } catch (error) {
    if (!(error instanceof OAuthError)) console.error(`oauth/token: ${error.message}`);
    return tokenError(res, error);
  }
}

/* ------------------------------------------------------------------ register */

async function register(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'invalid_request' }, { Allow: 'POST' });
  try {
    const c = registerClient(await readJson(req));
    return send(res, 201, {
      client_id: c.client_id, client_name: c.client_name, redirect_uris: c.redirect_uris,
      token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: SCOPE,
    });
  } catch (error) {
    if (error instanceof OAuthError) return send(res, 400, { error: error.code, error_description: error.message });
    return send(res, 400, { error: 'invalid_client_metadata', error_description: 'Send a JSON body with redirect_uris' });
  }
}

export default async function handler(req, res) {
  const url = new URL(req.url, 'https://local');
  const path = url.pathname;
  if (busy(callerIp(req))) return send(res, 429, { error: 'slow_down', error_description: 'Too many requests, wait a minute' }, { 'Retry-After': '30' });
  if (path.startsWith('/.well-known/oauth-protected-resource')) return send(res, 200, protectedResource(), { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' });
  if (path.startsWith('/.well-known/oauth-authorization-server')) return send(res, 200, serverMetadata(), { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=300' });
  if (path === PATHS.register) return register(req, res);
  if (path === PATHS.token) return token(req, res);
  if (path === PATHS.authorize) return authorize(req, res, url);
  return send(res, 404, { error: 'not_found' });
}
export { ACCESS_TTL };
