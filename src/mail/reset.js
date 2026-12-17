const escape = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The reset email: one link, valid for an hour, and a line for the person who did not ask. */
export function resetMail({ name, link }) {
  const subject = 'Reset your Treelogy password';
  const text = [
    `Hello ${name},`,
    '',
    'Someone asked to reset the password of your Treelogy dashboard account. Open this link to choose a new one (valid for 1 hour, works once):',
    link,
    '',
    'If it was not you, ignore this email: your password stays as it is.',
    '',
    'Treelogy Moringa',
  ].join('\n');
  const html = `<!doctype html><html lang="en"><body style="margin:0;padding:24px 16px;background:#f4f5f0;font-family:Inter,-apple-system,Segoe UI,Roboto,sans-serif;color:#1e2a24">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#fff;border:1px solid #e1e4da;border-radius:16px">
<tr><td style="padding:28px 32px 0;font-size:20px;font-weight:600">Hello ${escape(name)},</td></tr>
<tr><td style="padding:12px 32px 0;font-size:15px;line-height:1.6">Someone asked to reset the password of your Treelogy dashboard account.</td></tr>
<tr><td style="padding:22px 32px 0"><a href="${escape(link)}" style="display:inline-block;padding:13px 22px;border-radius:10px;background:#b9491a;color:#fff;text-decoration:none;font-weight:600;font-size:15px">Choose a new password</a></td></tr>
<tr><td style="padding:14px 32px 0;font-size:13px;color:#57655a">Valid for 1 hour and works once.</td></tr>
<tr><td style="padding:10px 32px 28px;font-size:13px;color:#57655a">If it was not you, ignore this email: your password stays as it is.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
