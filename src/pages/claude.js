import { shell, svg, escape } from '../dashboard-page.js';
import { ROLES } from '../users.js';
import { toolsFor } from '../mcp/access.js';
import { TOOLS } from '../mcp/tools.js';

/**
 * Two pages for the same thing: the button inside the dashboard, and the screen where a
 * person says Allow when Claude asks. Both say in plain words what Claude can see and that
 * it cannot change anything, and neither mentions a token, a URL to paste or a command.
 */

const relative = (epochSeconds, now = Math.floor(Date.now() / 1000)) => {
  if (!epochSeconds) return 'not yet';
  const diff = now - epochSeconds;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} h ago`;
  return `${Math.floor(diff / 86400)} d ago`;
};

/** What Claude can read, in the words a person uses (not tool names). */
export function seesList(user) {
  const names = new Set(toolsFor(user, TOOLS).map((t) => t.name));
  const has = (...n) => n.some((x) => names.has(`treelogy_${x}`));
  return [
    has('search_orders', 'sales_summary') && 'Orders and sales, with buyers as first name and initial only',
    has('label_queue') && 'The label queue and who holds which parcel',
    has('stock_levels') && 'Warehouse stock, movements and consignment shops',
    has('promo_1212') && 'The 12.12 offer: quota, pace, sell-out',
    has('activity_log') && 'The activity log (admins only)',
  ].filter(Boolean);
}

export const claudeLink = (base) => `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent('Treelogy')}&connectorUrl=${encodeURIComponent(`${base}/api/mcp`)}`;

/** The screen where Claude's request lands after the person has signed in. */
export function renderConsent({ user, client, redirectHost, csrf, action }) {
  const sees = seesList(user);
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Connect Claude &mdash; Treelogy</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>
:root{--bg:#121A18;--bg-2:#1E2A27;--glow:#526547;--accent:#3FB8A4;--panel-2:#222D29;--line:#2C3934;--glass:rgba(255,255,255,.06);--glass-line:rgba(255,255,255,.1);
  --fg:#F1F3EE;--muted:#A7B3A6;--dim:#839187;--brand:#8FA97F;--fill-a:#5E7352;--fill-b:#3C4C36;--cta-a:#C2531C;--cta-b:#9E4216;--good:#8FA97F;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#E8EBE4;--bg-2:#F3F4EF;--glow:#8FA97F;--accent:#0E7A6B;--panel-2:#F3F5EF;--line:#DADFD3;--glass:rgba(255,255,255,.7);--glass-line:rgba(30,42,36,.1);
  --fg:#1B2621;--muted:#4F5D53;--dim:#66746A;--brand:#526547;--cta-a:#B9491A;--cta-b:#8F3812;--good:#526547;color-scheme:light}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;color:var(--fg);background:linear-gradient(180deg,var(--bg-2),var(--bg));
  font:400 15px/1.55 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.card{width:100%;max-width:27rem;padding:2rem;background:var(--glass);border:1px solid var(--glass-line);border-radius:22px;box-shadow:0 30px 60px -30px rgba(0,0,0,.6)}
.mark{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;margin:0 auto 1rem;background:linear-gradient(155deg,var(--fill-a),var(--fill-b));color:#fff}
.mark svg{width:22px;height:22px}
h1{margin:0 0 .25rem;font-size:1.3rem;font-weight:600;text-align:center;letter-spacing:-.02em}
.lead{margin:0 0 1.25rem;font-size:.85rem;color:var(--muted);text-align:center}
.box{padding:1rem 1.1rem;border:1px solid var(--line);border-radius:14px;background:var(--panel-2);margin-bottom:1.1rem}
.box h2{margin:0 0 .5rem;font-size:.78rem;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.box ul{margin:0;padding:0;list-style:none;display:grid;gap:.4rem;font-size:.88rem}
.box li{display:flex;gap:.55rem;align-items:flex-start}.box li svg{width:16px;height:16px;flex:none;margin-top:.2rem;color:var(--good)}
.safe{font-size:.8rem;color:var(--muted);margin:0 0 1.25rem}
.row{display:grid;grid-template-columns:1fr 1fr;gap:.6rem}
button{font:inherit;font-size:.92rem;font-weight:600;min-height:46px;border-radius:999px;cursor:pointer;border:1px solid var(--line);color:var(--fg);background:transparent}
button.go{color:#fff;border-color:transparent;background:linear-gradient(155deg,var(--cta-a),var(--cta-b))}
button:hover{filter:brightness(1.1)}button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
.fine{margin:1rem 0 0;font-size:.74rem;color:var(--dim);text-align:center}
</style></head><body><main class="card">
<div class="mark" aria-hidden="true">${svg('check')}</div>
<h1>Connect ${escape(client.name)} to Treelogy</h1>
<p class="lead">Signed in as <b>${escape(user.name)}</b> &middot; ${escape(ROLES[user.role]?.label ?? user.role)}</p>
<div class="box"><h2>${escape(client.name)} will be able to read</h2><ul>${sees.map((s) => `<li>${svg('check')}<span>${escape(s)}</span></li>`).join('')}</ul></div>
<p class="safe"><b>It can only look, never change anything.</b> No buyer phones, emails or addresses are ever shown. Every question is recorded in Activity, and you can disconnect any time from the Claude button in Treelogy.</p>
<form method="post" action="${escape(action)}">
  <input type="hidden" name="csrf" value="${escape(csrf)}">
  <div class="row"><button type="submit" name="decision" value="deny">Cancel</button><button class="go" type="submit" name="decision" value="allow">Allow</button></div>
</form>
<p class="fine">You will return to ${escape(redirectHost)}.</p>
</main></body></html>`;
}

const STYLE = `
.cl{max-width:44rem; margin:0 auto; padding:1.5rem; display:grid; gap:1.25rem}
.cl__h{display:flex; align-items:center; gap:.8rem}
.cl__ico{width:42px; height:42px; border-radius:12px; display:grid; place-items:center; color:#fff; flex:none; background:linear-gradient(155deg,var(--fill-a),var(--fill-b))}
.cl__ico .ico{width:20px; height:20px}
.cl h2{margin:0; font-size:1.1rem; font-weight:600; letter-spacing:-.01em}
.cl__lead{margin:0; color:var(--muted); font-size:.9rem}
.cl__steps{margin:0; padding:0; list-style:none; display:grid; grid-template-columns:repeat(3,1fr); gap:.6rem}
.cl__steps li{padding:.8rem .9rem; border:1px solid var(--line); border-radius:12px; background:var(--panel-2); font-size:.82rem; color:var(--muted); display:grid; gap:.2rem}
.cl__steps b{color:var(--fg); font-size:.86rem}
.cl__n{font-size:.68rem; font-weight:700; letter-spacing:.08em; color:var(--brand)}
@media (max-width:640px){ .cl__steps{grid-template-columns:1fr} }
.cl__cta{display:inline-flex; align-items:center; justify-content:center; gap:.55rem; font:inherit; font-size:.95rem; font-weight:600; padding:.75rem 1.4rem; min-height:48px;
  border-radius:999px; cursor:pointer; color:#fff; text-decoration:none; border:1px solid transparent; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent); justify-self:start}
.cl__cta:hover{filter:brightness(1.08)} .cl__cta:focus-visible{outline:2px solid var(--brand); outline-offset:2px} .cl__cta .ico{width:18px; height:18px}
.cl__state{display:flex; align-items:center; gap:.7rem; flex-wrap:wrap; font-size:.85rem; color:var(--muted)}
.cl__see{margin:0; padding:0; list-style:none; display:grid; gap:.35rem; font-size:.86rem}
.cl__see li{display:flex; gap:.5rem}.cl__see .ico{width:16px; height:16px; color:var(--good); margin-top:.2rem; flex:none}
.cl__fine{margin:0; font-size:.76rem; color:var(--dim)}
`;

/** The Claude button's page: one big button, three plain steps, and the way out. */
export function renderClaudePage({ user, conn, base, csrf, flash, ...common }) {
  const connected = Boolean(conn?.count);
  const sees = seesList(user);
  const body = `<section class="panel cl" aria-labelledby="cl-h">
    <div class="cl__h"><span class="cl__ico" aria-hidden="true">${svg('spark')}</span>
      <div><h2 id="cl-h">Ask Claude about Treelogy</h2>
      <p class="cl__lead">Claude reads orders, stock and labels with your own Treelogy login. It can look, never change anything.</p></div></div>
    <ol class="cl__steps">
      <li><span class="cl__n">1</span><b>Open Claude</b>Press the orange button. Claude opens with Treelogy filled in.</li>
      <li><span class="cl__n">2</span><b>Press Add</b>Then Connect, in the box Claude shows.</li>
      <li><span class="cl__n">3</span><b>Press Allow</b>You come back here and sign in as yourself. That is all.</li>
    </ol>
    <a class="cl__cta" href="${escape(claudeLink(base))}" target="_blank" rel="noopener">${svg('send')}${connected ? 'Connect another Claude' : 'Connect to Claude'}</a>
    ${connected ? `<div class="cl__state"><span class="pill pill--good">Connected</span>
      <span>${conn.count} ${conn.count === 1 ? 'device' : 'devices'} &middot; last used ${escape(relative(conn.lastUsedAt))}</span>
      <form method="post" data-confirm-text="Disconnect Claude from your Treelogy account? You can connect again any time.">
        <input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="view" value="claude"><input type="hidden" name="action" value="mcp_disconnect">
        <button class="um__act um__act--bad" type="submit">${svg('ban')}<span>Disconnect</span></button></form></div>`
    : '<div class="cl__state"><span class="pill pill--info">Not connected</span></div>'}
    <div><b>Claude can read</b><ul class="cl__see">${sees.map((s) => `<li>${svg('check')}<span>${escape(s)}</span></li>`).join('')}</ul></div>
    <p class="cl__fine">Buyers appear as first name and initial only; no phones, emails or addresses. Your questions are recorded in Activity. What Claude can see follows your role, so it never sees more than you do here.</p>
  </section>`;
  return shell({
    csrf, ...common, flash, title: 'Claude', view: 'claude', body, hideRangeControls: true, user, style: STYLE, kpis: '',
  });
}
