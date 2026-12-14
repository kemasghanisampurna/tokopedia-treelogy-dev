import { handleRpc, SERVER_INFO } from '../src/mcp/protocol.js';
import { TOOLS } from '../src/mcp/tools.js';
import { toolsFor, mcpEligible, mcpWhyNot } from '../src/mcp/access.js';
import { resolveToken, touchToken, looksLikeToken } from '../src/mcp/tokens.js';
import { findUser } from '../src/users.js';
import { callerIp, attemptState, isLockedOut, recordFailure } from '../src/dashboard-auth.js';
import { recordActivity } from '../src/audit.js';

/**
 * POST /api/mcp - the read-only Claude connector.
 *
 * Two ways to present the personal token, because the two Claude front doors differ:
 * Claude Code sends `Authorization: Bearer tlm_...`; the claude.ai connector form has no
 * header field, so the same token may ride in the path (/api/mcp/tlm_...). server.js
 * takes it out of the path before anything can log it. Either way the token only says
 * who is asking; what they may see is decided here, per call, from their live account.
 */

const BODY_LIMIT = 64 * 1024;
const BATCH_LIMIT = 10;
const RATE_PER_MINUTE = 60;
const ORIGIN_OK = /^https:\/\/([a-z0-9-]+\.)*(claude\.ai|claude\.com|anthropic\.com)$/i;

/** token -> [timestamps] of the last minute. Memory only: a restart forgives, which is fine. */
const recent = new Map();
export const resetRateLimit = () => recent.clear();
function overRate(key, now = Date.now()) {
  const hits = (recent.get(key) ?? []).filter((t) => now - t < 60_000);
  if (hits.length >= RATE_PER_MINUTE) { recent.set(key, hits); return true; }
  hits.push(now); recent.set(key, hits);
  return false;
}

const reply = (res, status, body, headers = {}) => {
  const text = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(text);
};
const rpcError = (res, status, code, message, headers) => reply(res, status, { jsonrpc: '2.0', id: null, error: { code, message } }, headers);

async function readBody(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new Error('too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

const argSummary = (args) => Object.entries(args ?? {}).filter(([k, v]) => v !== '' && k !== 'response_format' && k !== 'limit' && k !== 'offset').map(([k, v]) => `${k}=${v}`).join(' ').slice(0, 160);

export default async function handler(req, res) {
  if (req.headers.origin && !ORIGIN_OK.test(req.headers.origin)) return rpcError(res, 403, -32600, 'Origin not allowed');
  if (req.method !== 'POST') {
    return rpcError(res, 405, -32600, 'POST JSON-RPC messages to this endpoint; there is no event stream.', { Allow: 'POST' });
  }

  const ip = callerIp(req);
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  const raw = req.mcpPathToken || bearer || '';
  if (!raw) return rpcError(res, 401, -32001, 'Missing token. Send "Authorization: Bearer <token>" or use the connector URL from the Users page.', { 'WWW-Authenticate': 'Bearer realm="treelogy"' });

  const bucket = `mcp:${ip}`;
  if (isLockedOut(await attemptState(bucket))) return rpcError(res, 429, -32002, 'Too many wrong tokens from this address. Wait 15 minutes.');
  const found = looksLikeToken(raw) ? await resolveToken(raw) : null;
  if (!found) {
    await recordFailure(bucket);
    return rpcError(res, 401, -32001, 'That token is not valid or was revoked. Ask an admin for a new one on the Users page.', { 'WWW-Authenticate': 'Bearer realm="treelogy", error="invalid_token"' });
  }
  const user = await findUser(found.userId).catch(() => null);
  if (!mcpEligible(user)) return rpcError(res, 403, -32003, `This account cannot use the connector. ${mcpWhyNot(user)}`.trim());
  if (overRate(found.hash)) return rpcError(res, 429, -32004, `Slow down: at most ${RATE_PER_MINUTE} calls a minute per token.`, { 'Retry-After': '30' });

  let body;
  try { body = JSON.parse(await readBody(req)); } catch { return rpcError(res, 400, -32700, 'Parse error: the body must be one JSON-RPC message.'); }
  const batch = Array.isArray(body);
  if (batch && (body.length === 0 || body.length > BATCH_LIMIT)) return rpcError(res, 400, -32600, `A batch holds 1 to ${BATCH_LIMIT} messages.`);

  void touchToken(found.hash, found.lastUsedAt);
  const env = {
    tools: toolsFor(user, TOOLS),
    ctx: { user },
    // Every read is on the record, next to every write: who asked Claude what, and when.
    onCall: ({ tool, args, ok, error }) => recordActivity({
      actor: user, ip, menu: 'agent', action: `mcp_${tool}`, verb: 'read', target: tool,
      summary: `Claude (read-only) ${tool.replace('treelogy_', '')}${argSummary(args) ? ` ${argSummary(args)}` : ''}`,
      status: ok ? 'ok' : 'failed', error: ok ? undefined : error,
    }).catch(() => {}),
  };

  const responses = (await Promise.all((batch ? body : [body]).map((m) => handleRpc(m, env)))).filter(Boolean);
  if (!responses.length) { res.writeHead(202, { 'Cache-Control': 'no-store' }); res.end(); return; }
  reply(res, 200, batch ? responses : responses[0], { 'X-Server': `${SERVER_INFO.name}/${SERVER_INFO.version}` });
}
