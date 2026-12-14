import { can, canView } from '../users.js';

/**
 * Who may hold a token, and which tools each of them sees.
 *
 * The connector is a window onto what the person could already read in the dashboard,
 * never wider: a tool is offered only when the same permission that opens the matching
 * menu says yes. A packer has no use for it (their one menu is their own parcels) and a
 * factory login sees stock and nothing else, so those limits carry over exactly.
 */

const ROLES = new Set(['owner', 'admin', 'operator', 'viewer', 'factory']);

export const mcpEligible = (user) => Boolean(user && user.status === 'active' && ROLES.has(user.role));

/** The sentence the Users page shows when the button is off. */
export function mcpWhyNot(user) {
  if (!user) return 'No such user.';
  if (user.status === 'invited') return 'Not activated yet.';
  if (user.status === 'disabled') return 'The account is disabled.';
  if (!ROLES.has(user.role)) return 'Packers see only their own parcels in the dashboard, so there is nothing for Claude to read.';
  return '';
}

/** Permission names a tool can ask for, and how each is answered. */
export const ACCESS = {
  orders: (user) => can(user, 'orders'),
  stock: (user) => canView(user, 'stock'),
  users: (user) => can(user, 'users'),
};

export const toolsFor = (user, tools) => (mcpEligible(user) ? tools.filter((t) => ACCESS[t.needs]?.(user)) : []);
