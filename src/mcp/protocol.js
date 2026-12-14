import { validate } from './schema.js';
import { clip } from './format.js';

/**
 * The Model Context Protocol, the part a read-only tool server needs.
 *
 * Stateless Streamable HTTP: every POST carries one JSON-RPC message and is answered
 * with one JSON body. There is no session to hijack, nothing to clean up, and nothing
 * that survives a restart. A server that only ever answers questions has no use for
 * server-initiated messages, so there is no event stream either.
 */

export const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
export const SERVER_INFO = { name: 'treelogy-dashboard', title: 'Treelogy Dashboard (read-only)', version: '1.0.0' };

export const INSTRUCTIONS = [
  'Read-only Treelogy dashboard: orders, stock, label queue, 12.12 offer, consignment, activity.',
  'Buyers are first name + initial; no phone, email or address. Times WITA, money rupiah.',
  'Overview first (sales_summary, label_queue, stock_levels), then drill into search_orders / get_order.',
].join(' ');

const ok = (id, result) => ({ jsonrpc: '2.0', id, result });
const fail = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, ...(data ? { data } : {}) } });

const toolView = (t) => ({
  name: t.name,
  title: t.title,
  description: t.description,
  inputSchema: { type: 'object', additionalProperties: false, ...t.inputSchema },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false, title: t.title },
});

/**
 * @param {object} message one JSON-RPC message
 * @param {{tools: object[], ctx: object, onCall?: Function}} env tools already filtered to what this person may use
 * @returns {Promise<object|null>} null for a notification: nothing is sent back
 */
export async function handleRpc(message, { tools, ctx, onCall = async () => {} }) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return fail(message?.id ?? null, -32600, 'Invalid Request: expected a JSON-RPC 2.0 message with a method');
  }
  const { id, method, params } = message;
  const isNotification = id === undefined;

  if (method.startsWith('notifications/')) return null;
  if (isNotification) return null;

  switch (method) {
    case 'initialize': {
      const wanted = params?.protocolVersion;
      return ok(id, {
        protocolVersion: SUPPORTED_VERSIONS.includes(wanted) ? wanted : SUPPORTED_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok(id, {});
    case 'tools/list':
      return ok(id, { tools: tools.map(toolView) });
    case 'resources/list':
      return ok(id, { resources: [] });
    case 'resources/templates/list':
      return ok(id, { resourceTemplates: [] });
    case 'prompts/list':
      return ok(id, { prompts: [] });
    case 'tools/call': {
      const tool = tools.find((t) => t.name === params?.name);
      if (!tool) {
        return fail(id, -32602, `Unknown tool "${params?.name}". Available: ${tools.map((t) => t.name).join(', ')}`);
      }
      const { value, errors } = validate(tool.inputSchema, params?.arguments);
      if (errors.length) {
        return ok(id, { isError: true, content: [{ type: 'text', text: `Invalid arguments for ${tool.name}: ${errors.join('; ')}.` }] });
      }
      const started = Date.now();
      try {
        const out = await tool.run(value, ctx);
        await onCall({ tool: tool.name, args: value, ok: true, ms: Date.now() - started });
        const text = clip(out.text);
        return ok(id, { content: [{ type: 'text', text }] });
      } catch (error) {
        await onCall({ tool: tool.name, args: value, ok: false, ms: Date.now() - started, error: error.message });
        // An expected refusal (a bad id, a range too wide) is the tool's own words; anything
        // else is ours and says only that it failed, never what is inside.
        const text = error.expose ? error.message : 'The dashboard could not read that right now. Try again in a moment; if it keeps failing, tell the Treelogy team.';
        return ok(id, { isError: true, content: [{ type: 'text', text }] });
      }
    }
    default:
      return fail(id, -32601, `Method not found: ${method}`);
  }
}

/** An error whose message is meant for the model to read and act on. */
export const askError = (message) => Object.assign(new Error(message), { expose: true });
