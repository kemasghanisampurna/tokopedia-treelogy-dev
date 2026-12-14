import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { handleRpc, SUPPORTED_VERSIONS, askError } from '../src/mcp/protocol.js';
import { validate } from '../src/mcp/schema.js';
import { maskName, dt, idr, rp, delta, ago, clip, CHARACTER_LIMIT, page, pageLine } from '../src/mcp/format.js';
import { toolsFor, mcpEligible } from '../src/mcp/access.js';
import { TOOLS, withDeps } from '../src/mcp/tools.js';
import { issueToken, revokeToken, resolveToken, listTokens, looksLikeToken, hashToken, MCP_TOKENS_DOC } from '../src/mcp/tokens.js';
import { readDoc } from '../src/store/index.js';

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

test('tokens: shown once, stored as a hash, replaced not stacked, revoked for good', async () => {
  const { token } = await issueToken('u-1', { by: 'admin@t.com' });
  assert.ok(looksLikeToken(token));
  const stored = JSON.stringify(await readDoc(MCP_TOKENS_DOC));
  assert.ok(!stored.includes(token), 'the token itself is never stored');
  assert.ok(stored.includes(hashToken(token)));
  assert.equal((await resolveToken(token)).userId, 'u-1');
  const second = await issueToken('u-1', { by: 'admin@t.com' });
  assert.equal(await resolveToken(token), null, 'the old token stops at once');
  assert.equal((await resolveToken(second.token)).userId, 'u-1');
  assert.equal((await listTokens())['u-1'].hint, second.token.slice(-4));
  assert.equal(await revokeToken('u-1'), true);
  assert.equal(await resolveToken(second.token), null);
  assert.equal(await resolveToken('tlm_short'), null);
  assert.equal(await resolveToken(undefined), null);
});

/* ---- the HTTP door ---- */
import { Readable } from 'node:stream';
import handler, { resetRateLimit } from '../api/mcp.js';

async function post(body, { headers = {}, pathToken, method = 'POST' } = {}) {
  const req = Object.assign(Readable.from([Buffer.from(typeof body === 'string' ? body : JSON.stringify(body ?? {}))]), {
    method, headers: { 'x-forwarded-for': '203.0.113.9', ...headers }, socket: {}, mcpPathToken: pathToken,
  });
  const out = { status: 0, headers: {}, body: '' };
  const res = { writeHead: (s, h) => { out.status = s; out.headers = h ?? {}; }, end: (b = '') => { out.body = b; } };
  await handler(req, res);
  return { ...out, json: out.body ? JSON.parse(out.body) : null };
}
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });

test('the connector door: no token, wrong token, wrong verb and a browser origin are all refused', async () => {
  resetRateLimit();
  assert.equal((await post(rpc('ping'))).status, 401);
  assert.equal((await post(rpc('ping'), { headers: { authorization: 'Bearer tlm_nope' } })).status, 401);
  assert.equal((await post(rpc('ping'), { method: 'GET' })).status, 405);
  assert.equal((await post(rpc('ping'), { headers: { origin: 'https://evil.example', authorization: 'Bearer x' } })).status, 403);
});

test('the owner connects by header or by path and sees every tool; a revoked token is dead at once', async () => {
  resetRateLimit();
  process.env.DASHBOARD_EMAIL = 'owner@t.com'; process.env.DASHBOARD_PASSWORD = 'pw-for-tests'; process.env.DASHBOARD_TOKEN = 'k'.repeat(32);
  const { token } = await issueToken('owner', { by: 'test' });
  const viaHeader = await post(rpc('tools/list'), { headers: { authorization: `Bearer ${token}` } });
  assert.equal(viaHeader.status, 200);
  assert.equal(viaHeader.json.result.tools.length, 9);
  const viaPath = await post(rpc('initialize', { protocolVersion: '2025-06-18' }), { pathToken: token });
  assert.equal(viaPath.json.result.serverInfo.name, 'treelogy-dashboard');
  const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, { pathToken: token });
  assert.equal(note.status, 202);
  const batch = await post([rpc('ping', undefined, 1), rpc('ping', undefined, 2)], { pathToken: token });
  assert.equal(batch.json.length, 2);
  assert.equal((await post('{not json', { pathToken: token })).status, 400);
  await revokeToken('owner');
  assert.equal((await post(rpc('ping'), { pathToken: token })).status, 401, 'a revoked token is dead on the next call');
});

/* ---- the Users page ---- */
import { renderUsers } from '../src/pages/users.js';

test('the Users page has a Claude button per eligible person, shows a token once, and explains the rest', () => {
  const common = { me: { id: 'owner', role: 'owner', name: 'Owner', email: 'o@t.com', status: 'active' }, smtpReady: true, csrf: 'c', flash: null, range: {}, errors: {}, shopeeShop: null, generatedAt: 0 };
  const users = [
    { id: 'owner', name: 'Owner', email: 'o@t.com', role: 'owner', status: 'active' },
    { id: 'a', name: 'Agas', email: 'a@t.com', role: 'viewer', status: 'active', activatedAt: 1, invitedBy: { email: 'o@t.com' } },
    { id: 'p', name: 'Rifal', email: 'r@t.com', role: 'packer', status: 'active', activatedAt: 1, invitedBy: { email: 'o@t.com' } },
    { id: 'i', name: 'Newbie', email: 'n@t.com', role: 'viewer', status: 'invited', invitedBy: { email: 'o@t.com' } },
  ];
  const html = renderUsers({ users, ...common, tokens: { a: { hint: 'ab12', lastUsedAt: null } }, base: 'https://x.test' });
  assert.match(html, /Claude \(read-only\)/);
  assert.match(html, /value="mcp_token_create"/);
  assert.match(html, /value="mcp_token_revoke"/, 'a person with a token can be revoked');
  assert.match(html, /Packers see only their own parcels/);
  assert.match(html, /Not activated yet/);
  assert.ok(!/<section class="panel um__reveal"/.test(html), 'no token panel unless one was just made');
  const shown = renderUsers({ users, ...common, tokens: {}, reveal: { userId: 'a', token: 'tlm_SECRETVALUE' }, base: 'https://x.test' });
  assert.match(shown, /https:\/\/x\.test\/api\/mcp\/tlm_SECRETVALUE/);
  assert.match(shown, /claude mcp add --transport http treelogy https:\/\/x\.test\/api\/mcp --header/);
  assert.match(shown, /Shown once/);
  assert.match(shown, /Sees: .*Search orders/);
});
