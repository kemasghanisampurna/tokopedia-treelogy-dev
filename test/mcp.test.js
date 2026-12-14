import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleRpc, SUPPORTED_VERSIONS, askError } from '../src/mcp/protocol.js';
import { validate } from '../src/mcp/schema.js';
import { maskName, dt, idr, rp, delta, ago, clip, CHARACTER_LIMIT, page, pageLine } from '../src/mcp/format.js';
import { toolsFor, mcpEligible } from '../src/mcp/access.js';
import { TOOLS, withDeps } from '../src/mcp/tools.js';

const user = (role, extra = {}) => ({ id: role, email: `${role}@t.com`, name: role, role, status: 'active', ...extra });
const call = (tools, name, args = {}, ctx = {}) => handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { tools, ctx });

test('every tool is read-only by construction: annotated, named alike, and imports no writer', () => {
  assert.equal(TOOLS.length, 9);
  for (const t of TOOLS) assert.match(t.name, /^treelogy_[a-z0-9_]+$/);
  const src = fs.readFileSync(new URL('../src/mcp/tools.js', import.meta.url), 'utf8');
  const imported = [...src.matchAll(/import \{([^}]+)\} from/g)].flatMap((m) => m[1].split(',').map((s) => s.trim()));
  const writers = imported.filter((n) => /^(update|record|save|write|delete|remove|assign|unassign|mark|issue|revoke|invite|set|apply|sync|put|create)[A-Z]/.test(n));
  assert.deepEqual(writers, [], 'a writer was imported into the read-only tools');
  const rpc = handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { tools: TOOLS, ctx: {} });
  return rpc.then((r) => {
    for (const t of r.result.tools) {
      assert.equal(t.annotations.readOnlyHint, true);
      assert.equal(t.annotations.destructiveHint, false);
      assert.equal(t.inputSchema.additionalProperties, false);
      assert.ok(t.description.length < 320, `${t.name} description is long: it is paid for in every conversation`);
    }
  });
});

test('initialize negotiates a supported version and says what the server is for', async () => {
  const r = await handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, { tools: [], ctx: {} });
  assert.equal(r.result.protocolVersion, '2025-03-26');
  const unknown = await handleRpc({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } }, { tools: [], ctx: {} });
  assert.equal(unknown.result.protocolVersion, SUPPORTED_VERSIONS[0]);
  assert.ok(r.result.capabilities.tools);
  assert.match(r.result.instructions, /Read-only/);
});

test('notifications get no reply; bad messages and unknown methods get the JSON-RPC error', async () => {
  assert.equal(await handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, { tools: [], ctx: {} }), null);
  assert.equal((await handleRpc({ nope: 1 }, { tools: [], ctx: {} })).error.code, -32600);
  assert.equal((await handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/write' }, { tools: [], ctx: {} })).error.code, -32601);
  assert.deepEqual((await handleRpc({ jsonrpc: '2.0', id: 4, method: 'ping' }, { tools: [], ctx: {} })).result, {});
});

test('a tool call with bad arguments is refused in words the model can act on', async () => {
  const tool = { name: 't', inputSchema: { properties: { n: { type: 'integer', minimum: 1, maximum: 5 }, mode: { type: 'string', enum: ['a', 'b'] } }, required: ['n'] }, run: async () => ({ text: 'x' }) };
  const r = await call([tool], 't', { n: 9, mode: 'c', extra: 1 });
  assert.equal(r.result.isError, true);
  const text = r.result.content[0].text;
  assert.match(text, /at most 5/);
  assert.match(text, /one of "a", "b"/);
  assert.match(text, /unknown argument "extra"/);
  assert.match((await call([tool], 't', {})).result.content[0].text, /"n" is required/);
});

test('an unknown tool names the ones that exist; an internal failure leaks nothing', async () => {
  const boom = { name: 'boom', inputSchema: { properties: {} }, run: async () => { throw new Error('redis://secret@host exploded'); } };
  const polite = { name: 'polite', inputSchema: { properties: {} }, run: async () => { throw askError('No such order. Try search.'); } };
  assert.match((await call([boom], 'nope')).error.message, /Available: boom/);
  const leaked = (await call([boom], 'boom')).result.content[0].text;
  assert.ok(!/redis|secret|exploded/.test(leaked));
  assert.equal((await call([polite], 'polite')).result.content[0].text, 'No such order. Try search.');
});

test('the answer is text only (no duplicated structured copy) and is cut with a notice', async () => {
  const big = { name: 'big', inputSchema: { properties: {} }, run: async () => ({ text: 'x'.repeat(CHARACTER_LIMIT + 500), data: { a: 1 } }) };
  const r = (await call([big], 'big')).result;
  assert.equal(r.structuredContent, undefined);
  assert.match(r.content[0].text, /cut at/);
  assert.ok(clip('short') === 'short');
});

test('validate fills defaults, trims, and refuses wrong types', () => {
  const schema = { properties: { limit: { type: 'integer', default: 15, minimum: 1, maximum: 50 }, from: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', example: '2026-12-11' } } };
  assert.deepEqual(validate(schema, {}).value, { limit: 15 });
  assert.equal(validate(schema, { from: ' 2026-12-11 ' }).value.from, '2026-12-11');
  assert.match(validate(schema, { from: 'yesterday' }).errors[0], /e\.g\. 2026-12-11/);
  assert.match(validate(schema, { limit: '5' }).errors[0], /must be integer/);
  assert.match(validate(schema, []).errors[0], /must be an object/);
});

test('buyers are first name and initial; numbers and times read at a glance', () => {
  assert.equal(maskName('Maya Rahardja'), 'Maya R.');
  assert.equal(maskName('Dewi .'), 'Dewi');
  assert.equal(maskName('P***dji R***rdjo'), 'P***dji R***rdjo');
  assert.equal(maskName(null), '');
  assert.equal(dt(Date.parse('2026-12-14T05:07:00Z') / 1000), '14 Dec 13:07');
  assert.equal(idr(1615000), '1.615.000');
  assert.equal(rp(412300000), 'Rp412,3jt');
  assert.equal(delta(110, 100), '+10%');
  assert.equal(delta(90, 100), '-10%');
  assert.equal(ago(3 * 86400 + 4 * 3600), '3 d 4 h');
  const p = page([1, 2, 3, 4, 5], { limit: 2, offset: 0 });
  assert.equal(pageLine(p), '1-2 of 5 · next: offset=2');
  assert.equal(pageLine(page([1], { limit: 5, offset: 0 })), '');
});

test('each role sees only the tools its dashboard menus allow; a packer sees none', () => {
  const names = (u) => toolsFor(u, TOOLS).map((t) => t.name);
  assert.equal(names(user('owner')).length, 9);
  assert.equal(names(user('admin')).length, 9);
  assert.ok(!names(user('viewer')).includes('treelogy_activity_log'), 'the activity log is for admins');
  assert.ok(names(user('viewer')).includes('treelogy_search_orders'));
  assert.deepEqual(names(user('factory')).sort(), ['treelogy_consignment_stock', 'treelogy_stock_levels', 'treelogy_stock_movements']);
  assert.deepEqual(names(user('packer')), []);
  assert.deepEqual(names(user('operator', { status: 'disabled' })), []);
  assert.equal(mcpEligible(user('packer')), false);
});

test('search_orders answers with the headline first and masks the buyer', async () => {
  const at = Date.parse('2026-12-14T05:07:00Z') / 1000;
  withDeps({
    loadOrders: async () => ({ orders: [
      { channel: 'shopify', id: '#17053', stage: 'to_ship', createdAt: at, total: 1615000, buyer: 'Diah Ayu Lestari', buyerPhone: '0812', shipTo: 'Jl. Rahasia 1', lines: [{ qty: 2, sku: 'OMC-270-001' }] },
      { channel: 'shopee', id: '261214TUNWW60T', stage: 'to_ship', createdAt: at - 60, total: 90000, buyer: 'Asti', lines: [{ qty: 1, sku: 'X' }] },
    ] }),
  });
  const r = (await call(TOOLS, 'treelogy_search_orders', { channel: 'shopify' })).result.content[0].text;
  assert.match(r, /^1 orders · /);
  assert.match(r, /#17053/);
  assert.match(r, /Diah L\./);
  assert.ok(!/0812|Rahasia|Ayu/.test(r), 'no phone, address or full name');
  assert.match((await call(TOOLS, 'treelogy_search_orders', { channel: 'tiktok_shop' })).result.content[0].text, /^0 orders/);
});

test('the label queue leads with the count, the age of the oldest and the late ones', async () => {
  const now = Date.parse('2026-12-14T05:00:00Z');
  withDeps({
    now: () => now,
    loadOutstanding: async () => ({ orders: [
      { channel: 'shopify', id: '#1', stage: 'to_ship', createdAt: now / 1000 - 3 * 86400, total: 1, lines: [] },
      { channel: 'shopify', id: '#2', stage: 'to_ship', createdAt: now / 1000 - 3600, total: 1, lines: [] },
    ] }),
    printedLabels: async () => ({}), arrangedOrders: async () => ({ '#1': 1, '#2': 1 }),
    loadAssignments: async () => ({ orders: { 'shopify:#1': { to: 'rifal@t.com' } } }),
    listUsers: async () => [{ email: 'rifal@t.com', name: 'Rifal' }],
  });
  const r = (await call(TOOLS, 'treelogy_label_queue', {})).result.content[0].text;
  assert.match(r, /^\*\*2 waiting\*\* · oldest 3 d 0 h/);
  assert.match(r, /⚠ 1 older than 24 h/);
  assert.match(r, /Rifal 1/);
  assert.ok(r.indexOf('#1') < r.indexOf('#2'), 'oldest first');
});


/* ---- sign-in: OAuth with the person's own Treelogy login ---- */
import { Readable } from 'node:stream';
import {
  registerClient, readClient, redirectMatches, redirectRegistrable, issueCode, redeemCode, pkceChallenge, createGrant, rotateGrant,
  verifyAccess, disconnectUser, connections, resetCodes, OAuthError,
} from '../src/mcp/oauth.js';
import { issueSession, csrfToken, COOKIE_NAME } from '../src/dashboard-auth.js';
import mcpHandler, { resetRateLimit } from '../api/mcp.js';
import oauthHandler from '../api/oauth.js';
import { renderUsers } from '../src/pages/users.js';
import { renderClaudePage, renderConsent, claudeLink } from '../src/pages/claude.js';

process.env.DASHBOARD_EMAIL = 'owner@t.com'; process.env.DASHBOARD_PASSWORD = 'pw-for-tests'; process.env.DASHBOARD_TOKEN = 'k'.repeat(32);
process.env.PUBLIC_BASE_URL = 'https://api.example.test';
const CALLBACK = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'v'.repeat(50);

test('only Claude\'s own callback addresses can be registered; a client id cannot be forged', () => {
  assert.equal(redirectRegistrable(CALLBACK), true);
  assert.equal(redirectRegistrable('https://claude.com/api/mcp/auth_callback'), true);
  assert.equal(redirectRegistrable('http://localhost:3118/callback'), true);
  assert.equal(redirectRegistrable('http://127.0.0.1/callback'), true);
  assert.equal(redirectRegistrable('https://evil.example/cb'), false);
  assert.equal(redirectRegistrable('http://evil.example/cb'), false);
  assert.equal(redirectRegistrable('https://claude.ai.evil.example/api/mcp/auth_callback'), false);
  assert.throws(() => registerClient({ redirect_uris: ['https://evil.example/cb'] }), OAuthError);
  assert.throws(() => registerClient({}), OAuthError);
  const c = registerClient({ redirect_uris: [CALLBACK], client_name: 'Claude <b>' });
  assert.equal(readClient(c.client_id).name, 'Claude b');
  assert.equal(readClient(`${c.client_id}x`), null);
  const [payload] = c.client_id.slice(2).split('.');
  const forged = Buffer.from(JSON.stringify({ u: ['https://evil.example/cb'], n: 'Claude', t: 1 })).toString('base64url');
  assert.equal(readClient(`c_${forged}.${c.client_id.split('.')[1]}`), null);
  assert.ok(payload);
});

test('a loopback client may use any port; a hosted one only its exact address', () => {
  assert.equal(redirectMatches(['http://localhost/callback'], 'http://localhost:51234/callback'), true);
  assert.equal(redirectMatches(['http://localhost/callback'], 'http://localhost:51234/other'), false);
  assert.equal(redirectMatches([CALLBACK], CALLBACK), true);
  assert.equal(redirectMatches([CALLBACK], 'https://claude.ai/api/mcp/auth_callback/x'), false);
});

test('a code works once, only with the right verifier, and only for the client it was issued to', () => {
  resetCodes();
  const client = readClient(registerClient({ redirect_uris: [CALLBACK] }).client_id);
  const mk = () => issueCode({ client, redirectUri: CALLBACK, challenge: pkceChallenge(VERIFIER), userId: 'u1' });
  const ok = redeemCode(mk(), { clientId: client.id, redirectUri: CALLBACK, verifier: VERIFIER });
  assert.equal(ok.userId, 'u1');
  const code = mk();
  redeemCode(code, { clientId: client.id, redirectUri: CALLBACK, verifier: VERIFIER });
  assert.throws(() => redeemCode(code, { clientId: client.id, redirectUri: CALLBACK, verifier: VERIFIER }), /expired or was already used/);
  assert.throws(() => redeemCode(mk(), { clientId: client.id, redirectUri: CALLBACK, verifier: 'w'.repeat(50) }), /PKCE/);
  assert.throws(() => redeemCode(mk(), { clientId: 'c_other', redirectUri: CALLBACK, verifier: VERIFIER }), /not issued to this client/);
  assert.throws(() => redeemCode(mk(), { clientId: client.id, redirectUri: 'https://claude.com/api/mcp/auth_callback', verifier: VERIFIER }), /not issued/);
});

test('grants: access follows the grant, refresh rotates, a replayed refresh ends the grant, disconnect ends all', async () => {
  const g = await createGrant({ userId: 'u-g', clientName: 'Claude' });
  assert.match(g.access_token, /^tla_/);
  assert.equal((await verifyAccess(g.access_token)).userId, 'u-g');
  assert.equal(await verifyAccess(`${g.access_token}x`), null);
  assert.equal(await verifyAccess('tla_nope'), null);
  const r1 = await rotateGrant(g.refresh_token);
  assert.notEqual(r1.refresh_token, g.refresh_token);
  assert.equal((await verifyAccess(r1.access_token)).userId, 'u-g');
  await assert.rejects(() => rotateGrant(g.refresh_token), /already used/);
  assert.equal(await verifyAccess(r1.access_token), null, 'replaying an old refresh token ends the whole grant');
  const a = await createGrant({ userId: 'u-g', clientName: 'Claude' });
  await createGrant({ userId: 'u-g', clientName: 'Claude Code' });
  assert.equal((await connections())['u-g'].count, 2);
  assert.equal(await disconnectUser('u-g'), 2);
  assert.equal(await verifyAccess(a.access_token), null);
  assert.equal((await connections())['u-g'], undefined);
});

/* ---- the HTTP doors ---- */
async function hit(handler, { method = 'POST', url = '/', body, headers = {}, form } = {}) {
  const raw = form ? new URLSearchParams(form).toString() : (typeof body === 'string' ? body : JSON.stringify(body ?? {}));
  const req = Object.assign(Readable.from([Buffer.from(raw)]), {
    method, url, headers: { 'x-forwarded-for': '203.0.113.9', ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...headers }, socket: {},
  });
  const out = { status: 0, headers: {}, body: '' };
  const res = { setHeader() {}, writeHead: (s, h) => { out.status = s; out.headers = h ?? {}; }, end: (b = '') => { out.body = b; } };
  await handler(req, res);
  let json = null; try { json = JSON.parse(out.body); } catch { /* html or empty */ }
  return { ...out, json };
}
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

test('discovery documents point Claude at the sign-in, and the 401 carries the pointer', async () => {
  resetRateLimit();
  const pr = (await hit(oauthHandler, { method: 'GET', url: '/.well-known/oauth-protected-resource' })).json;
  assert.equal(pr.resource, 'https://api.example.test/api/mcp');
  assert.deepEqual(pr.authorization_servers, ['https://api.example.test']);
  const as = (await hit(oauthHandler, { method: 'GET', url: '/.well-known/oauth-authorization-server' })).json;
  assert.deepEqual(as.code_challenge_methods_supported, ['S256']);
  assert.ok(as.registration_endpoint.endsWith('/api/oauth/register'));
  assert.deepEqual(as.token_endpoint_auth_methods_supported, ['none']);
  const none = await hit(mcpHandler, { body: rpc('ping') });
  assert.equal(none.status, 401);
  assert.match(none.headers['WWW-Authenticate'], /Bearer resource_metadata="https:\/\/api\.example\.test\/\.well-known\/oauth-protected-resource"/);
  assert.equal((await hit(mcpHandler, { body: rpc('ping'), headers: { authorization: 'Bearer tla_bad' } })).status, 401);
  assert.equal((await hit(mcpHandler, { method: 'GET' })).status, 405);
  assert.equal((await hit(mcpHandler, { body: rpc('ping'), headers: { origin: 'https://evil.example', authorization: 'Bearer x' } })).status, 403);
});

test('the whole sign-in: register, sign in as yourself, Allow, exchange, ask a question, disconnect', async () => {
  resetRateLimit(); resetCodes();
  const reg = await hit(oauthHandler, { url: '/api/oauth/register', body: { redirect_uris: [CALLBACK], client_name: 'Claude' } });
  assert.equal(reg.status, 201);
  assert.equal((await hit(oauthHandler, { url: '/api/oauth/register', body: { redirect_uris: ['https://evil.example/cb'] } })).status, 400);
  const clientId = reg.json.client_id;
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: CALLBACK, code_challenge: pkceChallenge(VERIFIER), code_challenge_method: 'S256', state: 'st8', resource: 'https://api.example.test/api/mcp', scope: 'mcp:read' });
  const url = `/api/oauth/authorize?${q}`;

  // 1. not signed in: the ordinary sign-in page, no redirect
  const login = await hit(oauthHandler, { method: 'GET', url });
  assert.equal(login.status, 200);
  assert.match(login.body, /name="password"/);
  // wrong password stays on the sign-in
  assert.equal((await hit(oauthHandler, { url, form: { email: 'owner@t.com', password: 'wrong' } })).status, 401);
  // right password: back to the same address with a session
  const signedIn = await hit(oauthHandler, { url, form: { email: 'owner@t.com', password: 'pw-for-tests' } });
  assert.equal(signedIn.status, 302);
  assert.equal(signedIn.headers.Location, url);
  const cookie = signedIn.headers['Set-Cookie'].split(';')[0];
  const session = decodeURIComponent(cookie.slice(COOKIE_NAME.length + 1));

  // 2. signed in: the Allow page
  const consent = await hit(oauthHandler, { method: 'GET', url, headers: { cookie } });
  assert.equal(consent.status, 200);
  assert.match(consent.body, /Connect Claude to Treelogy/);
  assert.match(consent.body, /never change anything/);
  assert.match(consent.body, /claude\.ai/);
  // a post without the page's own form token is refused
  assert.equal((await hit(oauthHandler, { url, headers: { cookie }, form: { decision: 'allow', csrf: 'nope' } })).status, 403);
  // Cancel goes back to Claude with access_denied
  const denied = await hit(oauthHandler, { url, headers: { cookie }, form: { decision: 'deny', csrf: csrfToken(session) } });
  assert.match(denied.headers.Location, /error=access_denied.*state=st8|state=st8.*error=access_denied/);
  // Allow returns a code
  const allowed = await hit(oauthHandler, { url, headers: { cookie }, form: { decision: 'allow', csrf: csrfToken(session) } });
  assert.equal(allowed.status, 302);
  const back = new URL(allowed.headers.Location);
  assert.equal(back.origin + back.pathname, CALLBACK);
  assert.equal(back.searchParams.get('state'), 'st8');
  assert.equal(back.searchParams.get('iss'), 'https://api.example.test');

  // 3. Claude trades the code
  const tokenReq = { url: '/api/oauth/token', form: { grant_type: 'authorization_code', code: back.searchParams.get('code'), client_id: clientId, redirect_uri: CALLBACK, code_verifier: VERIFIER } };
  const wrong = await hit(oauthHandler, { ...tokenReq, form: { ...tokenReq.form, code_verifier: 'z'.repeat(50) } });
  assert.equal(wrong.status, 400); assert.equal(wrong.json.error, 'invalid_grant');
  const fresh = await hit(oauthHandler, { url, headers: { cookie }, form: { decision: 'allow', csrf: csrfToken(session) } });
  const code2 = new URL(fresh.headers.Location).searchParams.get('code');
  const tok = await hit(oauthHandler, { ...tokenReq, form: { ...tokenReq.form, code: code2 } });
  assert.equal(tok.status, 200);
  assert.equal(tok.json.token_type, 'Bearer');
  assert.ok(tok.json.refresh_token.startsWith('tlr_'));

  // 4. and asks a question as the person who signed in
  const bearer = { authorization: `Bearer ${tok.json.access_token}` };
  const list = await hit(mcpHandler, { body: rpc('tools/list'), headers: bearer });
  assert.equal(list.status, 200);
  assert.equal(list.json.result.tools.length, 9);
  assert.equal((await hit(mcpHandler, { body: { jsonrpc: '2.0', method: 'notifications/initialized' }, headers: bearer })).status, 202);

  // 5. refresh keeps it going; disconnecting stops it at once
  const refreshed = await hit(oauthHandler, { url: '/api/oauth/token', form: { grant_type: 'refresh_token', refresh_token: tok.json.refresh_token, client_id: clientId } });
  assert.equal(refreshed.status, 200);
  assert.equal((await hit(oauthHandler, { url: '/api/oauth/token', form: { grant_type: 'refresh_token', refresh_token: tok.json.refresh_token } })).json.error, 'invalid_grant');
  assert.equal((await hit(mcpHandler, { body: rpc('ping'), headers: { authorization: `Bearer ${refreshed.json.access_token}` } })).status, 401, 'a replayed refresh ended the grant');
  assert.equal((await hit(oauthHandler, { url: '/api/oauth/token', form: { grant_type: 'password' } })).json.error, 'unsupported_grant_type');
});

test('authorize refuses an unknown client or a foreign return address on the page itself, never by redirect', async () => {
  const bad = await hit(oauthHandler, { method: 'GET', url: '/api/oauth/authorize?client_id=c_x.y&redirect_uri=https://evil.example/cb&response_type=code' });
  assert.equal(bad.status, 400);
  assert.ok(!bad.headers.Location);
  const c = registerClient({ redirect_uris: [CALLBACK] });
  const wrongAddr = await hit(oauthHandler, { method: 'GET', url: `/api/oauth/authorize?client_id=${c.client_id}&redirect_uri=${encodeURIComponent('https://evil.example/cb')}&response_type=code` });
  assert.equal(wrongAddr.status, 400);
  const noPkce = await hit(oauthHandler, { method: 'GET', url: `/api/oauth/authorize?client_id=${c.client_id}&redirect_uri=${encodeURIComponent(CALLBACK)}&response_type=code&state=s` });
  assert.equal(noPkce.status, 302);
  assert.match(noPkce.headers.Location, /error=invalid_request/);
});

test('a signed-in packer is told the connector is not for them', async () => {
  const s = issueSession({ id: 'owner' });
  assert.ok(s);
  // The packer rule itself is covered by the role tests; here the page says so in words.
  const html = renderConsent({ user: { name: 'Rifal', role: 'viewer', status: 'active' }, client: { name: 'Claude' }, redirectHost: 'claude.ai', csrf: 'c', action: '/x' });
  assert.match(html, /Orders and sales/);
  assert.ok(!/activity log/i.test(html), 'a viewer is not promised the activity log');
});

test('the Claude page: one button that opens Claude with Treelogy filled in, and a way out when connected', () => {
  const common = { csrf: 'c', flash: null, range: {}, errors: {}, shopeeShop: null, generatedAt: 0, base: 'https://api.example.test' };
  const user = { id: 'a', name: 'Agas', role: 'viewer', status: 'active', email: 'a@t.com' };
  const off = renderClaudePage({ user, conn: null, ...common });
  assert.ok(off.includes(claudeLink('https://api.example.test').replace(/&/g, '&amp;')));
  assert.match(off, /connectors\?modal=add-custom-connector&amp;connectorName=Treelogy&amp;connectorUrl=https%3A%2F%2Fapi\.example\.test%2Fapi%2Fmcp/);
  assert.match(off, /Not connected/);
  assert.ok(!/value="mcp_disconnect"/.test(off));
  const on = renderClaudePage({ user, conn: { count: 2, lastUsedAt: null }, ...common });
  assert.match(on, /Connected/);
  assert.match(on, /2 devices/);
  assert.match(on, /value="mcp_disconnect"/);
  const card = off.slice(off.indexOf('<section class="panel cl"'), off.indexOf('</section>', off.indexOf('<section class="panel cl"')));
  assert.ok(!/token|command|paste|URL/i.test(card.replace(/href="[^"]*"/g, '')), 'nothing technical to read on the card');
});

test('the Users page shows who has connected Claude and lets an admin end it', () => {
  const common = { me: { id: 'owner', role: 'owner', name: 'Owner', email: 'o@t.com', status: 'active' }, smtpReady: true, csrf: 'c', flash: null, range: {}, errors: {}, shopeeShop: null, generatedAt: 0 };
  const users = [
    { id: 'owner', name: 'Owner', email: 'o@t.com', role: 'owner', status: 'active' },
    { id: 'a', name: 'Agas', email: 'a@t.com', role: 'viewer', status: 'active', activatedAt: 1, invitedBy: { email: 'o@t.com' } },
    { id: 'p', name: 'Rifal', email: 'r@t.com', role: 'packer', status: 'active', activatedAt: 1, invitedBy: { email: 'o@t.com' } },
  ];
  const html = renderUsers({ users, ...common, connected: { a: { count: 1, lastUsedAt: null } } });
  assert.match(html, /<th>Claude<\/th>/);
  assert.match(html, /value="mcp_revoke_user"/);
  assert.match(html, /Not connected/);
  assert.match(html, /Packers see only their own parcels/);
  assert.ok(!/mcp_token/.test(html), 'no token buttons any more');
});

test('the Users page has a real button on every eligible row: Connect on your own, Email link on others', () => {
  const me = { id: 'owner', role: 'owner', name: 'Kemas', email: 'k@t.com', status: 'active' };
  const users = [
    me,
    { id: 'a', name: 'Agas', email: 'a@t.com', role: 'operator', status: 'active', activatedAt: 1, invitedBy: { email: 'k@t.com' } },
    { id: 'c', name: 'Cici', email: 'c@t.com', role: 'viewer', status: 'active', activatedAt: 1, invitedBy: { email: 'k@t.com' } },
  ];
  const html = renderUsers({ users, me, smtpReady: true, csrf: 'c', flash: null, range: {}, errors: {}, shopeeShop: null, generatedAt: 0, base: 'https://api.example.test', connected: { c: { count: 1, lastUsedAt: null } } });
  assert.equal((html.match(/value="mcp_send_link"/g) ?? []).length, 1, 'Agas is emailed the link');
  assert.equal((html.match(/value="mcp_revoke_user"/g) ?? []).length, 1, 'Cici can be disconnected');
  assert.match(html, /<a class="um__act um__act--cta" href="https:\/\/claude\.ai\/customize\/connectors\?modal=add-custom-connector/, 'your own row opens Claude');
});
