const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * "Connect Claude to Treelogy": the email an admin sends from the Users menu. It carries
 * one link, to that person's own Claude page in the dashboard; nothing secret, nothing to
 * paste. The person signs in as themselves and presses the orange button there.
 */
export function claudeLinkMail({ name, link, sender }) {
  const by = sender?.name || sender?.email || 'An admin';
  const subject = 'Connect Claude to Treelogy';
  const text = [
    `Hello ${name},`,
    '',
    `${by} set up Claude for you: ask Claude about orders, stock and labels using your own Treelogy login. It can only look, never change anything.`,
    '',
    'Open this link, sign in, and press "Connect to Claude" (about 30 seconds):',
    link,
    '',
    'Treelogy Moringa',
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px 16px;background:#f4f5f0;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#1e2a24">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e1e4da;border-radius:16px">
<tr><td style="padding:28px 32px 0;font-size:20px;font-weight:600">Hello ${escape(name)},</td></tr>
<tr><td style="padding:12px 32px 0;font-size:15px;line-height:1.6"><b>${escape(by)}</b> set up Claude for you: ask Claude about orders, stock and labels using your own Treelogy login. It can only look, never change anything.</td></tr>
<tr><td style="padding:22px 32px 0"><a href="${escape(link)}" style="display:inline-block;padding:13px 22px;border-radius:10px;background:#b9491a;color:#fff;text-decoration:none;font-weight:600;font-size:15px">Connect to Claude</a></td></tr>
<tr><td style="padding:14px 32px 28px;font-size:13px;color:#57655a">Sign in with your Treelogy account, then press the orange button. About 30 seconds.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
