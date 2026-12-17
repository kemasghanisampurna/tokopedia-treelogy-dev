import { startReset, findReset, completeReset, touchLogin } from '../src/users.js';
import { renderForgot, renderActivate, renderResetInvalid } from '../src/pages/activate.js';
import { dashboardError } from '../src/dashboard-page.js';
import { isConfigured, issueSession, sessionCookie, readFormBody, callerIp } from '../src/dashboard-auth.js';
import { sendMail, isSmtpConfigured } from '../src/mail/smtp.js';
import { resetMail } from '../src/mail/reset.js';
import { disconnectUser } from '../src/mcp/oauth.js';
import { recordActivity } from '../src/audit.js';
import { publicBaseUrl } from '../src/config.js';

/**
 * Forgot password.
 *
 *   /api/forgot   the email form; the answer is the same for every address, so the page
 *                 cannot be used to find out who has an account
 *   /api/reset    the link in the email: the new password twice, then signed in
 *
 * The link is a random token kept only as a hash, valid for an hour and for one use.
 * Setting the password ends every old session (they are signed with the password hash)
 * and every Claude connection of that person.
 */

const DASHBOARD = '/api/dashboard';
const hits = new Map();
// Six requests per quarter hour per address; the per-person cooldown is in startReset.
const tooMany = (ip) => {
  const now = Date.now();
  const list = (hits.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) hits.clear();
  return list.length > 6;
};

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const send = (status, html, headers = {}) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.end(html);
  };
  if (!isConfigured()) { send(500, dashboardError('Dashboard not configured', 'Login credentials are not set.')); return; }
  const forgot = url.pathname === '/api/forgot';
  if (req.method !== 'GET' && req.method !== 'POST') { send(405, dashboardError('Method not supported', 'This page only accepts GET and POST.')); return; }

  let form = null;
  if (req.method === 'POST') {
    try { form = await readFormBody(req); } catch { send(400, dashboardError('Invalid request', 'Form data is too large.')); return; }
  }
  const ip = callerIp(req);

  if (forgot) {
    if (!form) { send(200, renderForgot()); return; }
    const email = String(form.get('email') ?? '').trim().slice(0, 200);
    if (tooMany(ip)) { send(429, renderForgot({ email, error: 'Too many requests. Try again in a few minutes.' }), { 'Retry-After': '900' }); return; }
    try {
      const made = await startReset(email);
      if (made) {
        if (!isSmtpConfigured()) throw new Error('SMTP is not configured');
        const link = `${publicBaseUrl()}/api/reset?token=${encodeURIComponent(made.token)}`;
        await sendMail({ to: made.user.email, ...resetMail({ name: made.user.name, link }) });
        await recordActivity({ actor: made.user, ip, menu: 'auth', action: 'password_reset_request', verb: 'send', target: made.user.email, summary: `${made.user.name} asked for a password reset link` });
      }
    } catch (error) {
      console.warn(`reset: link not sent - ${error.message}`);
    }
    send(200, renderForgot({ sent: true, email }));
    return;
  }

  const token = (form ? form.get('token') : url.searchParams.get('token')) ?? '';
  const person = await findReset(token).catch(() => null);
  if (!person) { send(404, renderResetInvalid()); return; }
  if (!form) { send(200, renderActivate({ invitee: person, token, action: '/api/reset', reset: true })); return; }

  let user;
  try {
    user = await completeReset({ token, password: form.get('password'), confirm: form.get('confirm') });
  } catch (error) {
    send(400, renderActivate({ invitee: person, token, action: '/api/reset', reset: true, error: error.message }));
    return;
  }
  await disconnectUser(user.id).catch(() => {});
  await touchLogin(user.id);
  await recordActivity({ actor: user, ip, menu: 'auth', action: 'password_reset', verb: 'edit', target: user.email, summary: `${user.name} chose a new password through the reset link`, changes: [{ field: 'password', to: 'changed' }] });
  console.log(`reset: ${user.email} ganti password`);
  res.statusCode = 303;
  res.setHeader('Location', `${DASHBOARD}?done=${encodeURIComponent('Password changed. You are signed in.')}`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Set-Cookie', sessionCookie(issueSession(user)));
  res.end();
}
