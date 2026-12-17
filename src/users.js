import crypto from 'node:crypto';
import { readDoc, updateDoc } from './store/index.js';
import { isEmail } from './mail/smtp.js';

/**
 * Who may open the dashboard, and what each of them may do.
 *
 * For a year the dashboard had one login: an email and a password in the environment.
 * That is fine for one person and wrong the moment there are two, because "who changed
 * the stock of MRS-002 to zero" then has exactly one possible answer and it is always the
 * same name. This module is what makes the answer mean something.
 *
 * The environment account stays. It is the owner, it is never stored, and it cannot be
 * locked out by anything in the store - losing Redis must not lose the front door.
 * Everyone else is a record in one small document: invited by email, activated by
 * choosing their own password on a link that only their inbox saw, and signed in with a
 * session that is bound to their own password hash, so changing or disabling it logs
 * them out everywhere at once.
 */

export const USERS_DOC = 'auth/users.json';
export const OWNER_ID = 'owner';

export const ROLES = {
  owner: { label: 'Owner', desc: 'Account from the environment. Full rights, cannot be changed from here.' },
  admin: { label: 'Admin', desc: 'Every menu, including inviting and managing users.' },
  operator: { label: 'Operator', desc: 'Changes stock, prices, shipping and the Journal. Does not manage users.' },
  viewer: { label: 'Viewer', desc: 'View only. Every save button is refused.' },
  factory: { label: 'Factory', desc: 'Sees only Warehouse stock and Forecast. Sees no orders, changes nothing.' },
  packer: { label: 'Packer', desc: 'Only the Labels menu, and only the orders assigned to them. Prints labels, changes nothing else.' },
};
/** Roles an admin may hand out. `owner` is not one of them. */
export const ASSIGNABLE_ROLES = ['admin', 'operator', 'viewer', 'factory', 'packer'];

export const STATUS = {
  invited: 'Invited',
  active: 'Active',
  disabled: 'Disabled',
};

const PERMISSIONS = {
  write: new Set(['owner', 'admin', 'operator']),
  users: new Set(['owner', 'admin']),
  // Orders carry buyers' names, phones and addresses: the factory sees none of them.
  // A packer sees the ones handed to them - a name and an address are what a parcel needs.
  orders: new Set(['owner', 'admin', 'operator', 'viewer', 'packer']),
  // Handing labels to a packer is a write, by whoever may write.
  assign: new Set(['owner', 'admin', 'operator']),
};

/**
 * Roles held to a few menus. Any other view is refused, not merely left out of the menu;
 * a role not listed here sees every menu its permissions allow.
 */
export const ROLE_VIEWS = {
  factory: new Set(['stock', 'forecast']),
  packer: new Set(['labels']),
};

/** @param {{role?: string, status?: string}|null|undefined} user */
export const can = (user, permission) =>
  Boolean(user && user.status === 'active' && PERMISSIONS[permission]?.has(user.role));

/** Whether this person may open a dashboard view at all. */
export const canView = (user, view) => {
  if (!user || user.status !== 'active') return false;
  // The Claude button's page is for everyone the connector serves: every role but the packer.
  if (view === 'claude') return user.role !== 'packer';
  const only = ROLE_VIEWS[user.role];
  return !only || only.has(view);
};

/** Where a person lands when the view they asked for is not theirs. */
export const homeView = (user) => {
  const only = ROLE_VIEWS[user?.role];
  return only ? [...only][0] : 'orders';
};

export const INVITE_TTL_SECONDS = 3 * 24 * 3600;
export const MIN_PASSWORD_LENGTH = 8;

const nowSeconds = () => Math.floor(Date.now() / 1000);
const normalizeEmail = (email) => String(email ?? '').trim().toLowerCase();

/* ---------------------------------------------------------------- passwords */

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = crypto.scryptSync(String(password), salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

export function verifyPassword(password, stored) {
  const parts = String(stored ?? '').split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, salt, expected] = parts;
  const expectedBuf = Buffer.from(expected, 'base64url');
  let key;
  try {
    key = crypto.scryptSync(String(password ?? ''), Buffer.from(salt, 'base64url'), expectedBuf.length, { N: Number(N), r: Number(r), p: Number(p) });
  } catch {
    return false;
  }
  return key.length === expectedBuf.length && crypto.timingSafeEqual(key, expectedBuf);
}

/**
 * What a chosen password must satisfy. Returned as a message rather than thrown so the
 * activation page can show it next to the field.
 */
export function passwordProblem(password, confirm, { email = '' } = {}) {
  const pw = String(password ?? '');
  if (pw.length < MIN_PASSWORD_LENGTH) return `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (pw.length > 200) return 'Password is too long.';
  if (pw !== String(confirm ?? '')) return 'Password confirmation does not match.';
  if (email && pw.toLowerCase() === normalizeEmail(email)) return 'Password must not be the same as the email.';
  if (/^(.)\1+$/.test(pw)) return 'Password must not be one repeated character.';
  return null;
}

/* ----------------------------------------------------------------- the doc */

const EMPTY = { version: 1, users: {} };

/** Everything the page may see. The hash and the invite token never leave this module. */
export function publicUser(user) {
  if (!user) return null;
  const { passwordHash, invite, reset, ...safe } = user;
  return {
    ...safe,
    inviteExpiresAt: invite?.expiresAt ?? null,
    inviteExpired: invite ? invite.expiresAt < nowSeconds() : false,
  };
}

/** The environment account, rendered as a user. */
export function ownerUser() {
  const email = normalizeEmail(process.env.DASHBOARD_EMAIL);
  if (!email) return null;
  return { id: OWNER_ID, email, name: process.env.DASHBOARD_NAME || 'Pemilik', role: 'owner', status: 'active', createdAt: null };
}

const loadDoc = async () => (await readDoc(USERS_DOC)) ?? structuredClone(EMPTY);

/** Owner first, then everyone else by name. */
export async function listUsers() {
  const doc = await loadDoc();
  const stored = Object.values(doc.users).map(publicUser).sort((a, b) => a.name.localeCompare(b.name, 'id'));
  const owner = ownerUser();
  return owner ? [owner, ...stored] : stored;
}

/** The raw record, hash and all. Internal to auth; pages get publicUser. */
export async function findUser(id) {
  if (!id) return null;
  if (id === OWNER_ID) return ownerUser();
  const doc = await loadDoc();
  return doc.users[id] ?? null;
}

export async function findByEmail(email) {
  const wanted = normalizeEmail(email);
  if (!wanted) return null;
  const owner = ownerUser();
  if (owner && owner.email === wanted) return owner;
  const doc = await loadDoc();
  return Object.values(doc.users).find((u) => u.email === wanted) ?? null;
}

/* --------------------------------------------------------------- invitations */

const tokenHash = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

const newInvite = () => {
  const token = crypto.randomBytes(32).toString('base64url');
  return { token, invite: { tokenHash: tokenHash(token), expiresAt: nowSeconds() + INVITE_TTL_SECONDS } };
};

/**
 * @param {{email: string, name: string, role: string, by: {id: string, email: string}}} input
 * @returns {Promise<{user: object, token: string}>} the stored record and the one-time token for the link
 */
export async function inviteUser({ email, name, role, by }) {
  const address = normalizeEmail(email);
  if (!isEmail(address)) throw new Error('invalid email address');
  const displayName = String(name ?? '').trim();
  if (!displayName) throw new Error('name is required');
  if (displayName.length > 80) throw new Error('name is too long');
  if (!ASSIGNABLE_ROLES.includes(role)) throw new Error('unknown role');
  const owner = ownerUser();
  if (owner && owner.email === address) throw new Error('that address belongs to the owner account');

  const { token, invite } = newInvite();
  const id = crypto.randomUUID();
  const record = {
    id, email: address, name: displayName, role, status: 'invited',
    createdAt: nowSeconds(), invitedBy: { id: by.id, email: by.email }, invitedAt: nowSeconds(),
    activatedAt: null, lastLoginAt: null, passwordHash: null, invite,
  };

  const doc = await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    if (Object.values(next.users).some((u) => u.email === address)) {
      throw new Error(`${address} is already registered`);
    }
    next.users[id] = record;
    return next;
  }, structuredClone(EMPTY));

  return { user: publicUser(doc.users[id]), token };
}

/** A fresh link for someone whose first one expired or never arrived. */
export async function renewInvite(id, by) {
  const { token, invite } = newInvite();
  let renewed = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    const user = next.users[id];
    if (!user) throw new Error('user not found');
    if (user.status !== 'invited') throw new Error(`${user.email} is already active, no new invitation needed`);
    user.invite = invite;
    user.invitedAt = nowSeconds();
    user.invitedBy = { id: by.id, email: by.email };
    renewed = user;
    return next;
  }, structuredClone(EMPTY));
  return { user: publicUser(renewed), token };
}

/** The invited user a token points at, or null when it is unknown, used or expired. */
export async function findInvite(token) {
  if (!token || String(token).length < 20) return null;
  const hash = tokenHash(token);
  const doc = await loadDoc();
  const user = Object.values(doc.users).find((u) => u.invite?.tokenHash === hash);
  if (!user || user.status !== 'invited') return null;
  if (user.invite.expiresAt < nowSeconds()) return null;
  return publicUser(user);
}

/**
 * The invitee sets their password. The token is checked again inside the transaction,
 * so two submissions of the same form cannot both succeed.
 */
export async function activateUser({ token, password, confirm }) {
  const hash = tokenHash(token ?? '');
  let activated = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    const user = Object.values(next.users).find((u) => u.invite?.tokenHash === hash);
    if (!user || user.status !== 'invited') throw new Error('invitation link is not valid');
    if (user.invite.expiresAt < nowSeconds()) throw new Error('invitation link has expired');
    const problem = passwordProblem(password, confirm, { email: user.email });
    if (problem) throw new Error(problem);
    user.passwordHash = hashPassword(password);
    user.invite = null;
    user.status = 'active';
    user.activatedAt = nowSeconds();
    activated = user;
    return next;
  }, structuredClone(EMPTY));
  return activated;
}

/* ---------------------------------------------------------- password reset */

export const RESET_TTL_SECONDS = 3600;
const RESET_COOLDOWN_SECONDS = 60;

/**
 * "Forgot password": a one-hour link for an active person with a password of their own.
 * Returns {user, token}, or null for anyone else (unknown, invited, disabled, the owner,
 * whose password lives in the environment) so the page answers the same either way. A
 * second request within a minute returns null too: the first mail is still on its way.
 */
export async function startReset(email) {
  const found = await findByEmail(email);
  if (!found || found.id === OWNER_ID || found.status !== 'active' || !found.passwordHash) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  let granted = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    const user = next.users[found.id];
    if (!user || user.status !== 'active') return next;
    if (user.reset && user.reset.requestedAt > nowSeconds() - RESET_COOLDOWN_SECONDS) return next;
    user.reset = { tokenHash: tokenHash(token), expiresAt: nowSeconds() + RESET_TTL_SECONDS, requestedAt: nowSeconds() };
    granted = user;
    return next;
  }, structuredClone(EMPTY));
  return granted ? { user: publicUser(granted), token } : null;
}

/** The person a reset link belongs to, or null when it is unknown, used or past its hour. */
export async function findReset(token) {
  if (!token || String(token).length < 20) return null;
  const hash = tokenHash(token);
  const doc = await loadDoc();
  const user = Object.values(doc.users).find((u) => u.reset?.tokenHash === hash);
  if (!user || user.status !== 'active' || user.reset.expiresAt < nowSeconds()) return null;
  return publicUser(user);
}

/**
 * Sets the new password inside one transaction, so the link works once. Every session
 * and Claude connection signed with the old password stops working: sessions are signed
 * with the credential hash, and the grants are ended by the caller.
 */
export async function completeReset({ token, password, confirm }) {
  const hash = tokenHash(token ?? '');
  let done = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    const user = Object.values(next.users).find((u) => u.reset?.tokenHash === hash);
    if (!user || user.status !== 'active' || user.reset.expiresAt < nowSeconds()) throw new Error('reset link is not valid');
    const problem = passwordProblem(password, confirm, { email: user.email });
    if (problem) throw new Error(problem);
    user.passwordHash = hashPassword(password);
    user.reset = null;
    done = user;
    return next;
  }, structuredClone(EMPTY));
  return done;
}

/* -------------------------------------------------------------- management */

/**
 * @param {string} id
 * @param {{role?: string, status?: 'active'|'disabled', name?: string}} patch
 * @returns {Promise<{before: object, after: object}>} public views, for the activity log
 */
export async function updateUser(id, patch) {
  if (id === OWNER_ID) throw new Error('the owner account is set in the environment, not from here');
  let before = null;
  let after = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    const user = next.users[id];
    if (!user) throw new Error('user not found');
    before = publicUser(structuredClone(user));
    if (patch.role !== undefined) {
      if (!ASSIGNABLE_ROLES.includes(patch.role)) throw new Error('unknown role');
      user.role = patch.role;
    }
    if (patch.status !== undefined) {
      if (patch.status !== 'active' && patch.status !== 'disabled') throw new Error('unknown status');
      if (user.status === 'invited') throw new Error(`${user.email} has not activated their account yet`);
      user.status = patch.status;
    }
    if (patch.name !== undefined) {
      const name = String(patch.name).trim();
      if (!name) throw new Error('name is required');
      user.name = name.slice(0, 80);
    }
    after = publicUser(structuredClone(user));
    return next;
  }, structuredClone(EMPTY));
  return { before, after };
}

export async function removeUser(id) {
  if (id === OWNER_ID) throw new Error('the owner account cannot be deleted');
  let removed = null;
  await updateDoc(USERS_DOC, (current) => {
    const next = current ?? structuredClone(EMPTY);
    if (!next.users[id]) throw new Error('user not found');
    removed = publicUser(next.users[id]);
    delete next.users[id];
    return next;
  }, structuredClone(EMPTY));
  return removed;
}

/* ------------------------------------------------------------------- login */

/**
 * A stored user signing in. The owner is checked by the caller against the environment;
 * this only knows about records with a hash. Returns the raw record on success.
 */
export async function verifyLogin(email, password) {
  const user = await findByEmail(email);
  if (!user || user.id === OWNER_ID) return null;
  if (user.status !== 'active' || !user.passwordHash) return null;
  return verifyPassword(password, user.passwordHash) ? user : null;
}

/** Best effort: a login is not made to fail because a timestamp could not be written. */
export async function touchLogin(id) {
  if (id === OWNER_ID) return;
  try {
    await updateDoc(USERS_DOC, (current) => {
      const next = current ?? structuredClone(EMPTY);
      if (next.users[id]) next.users[id].lastLoginAt = nowSeconds();
      return next;
    }, structuredClone(EMPTY));
  } catch { /* ignore */ }
}
