/**
 * Maintenance mode: the dashboard is closed to people, the machinery keeps running.
 *
 * Closed on 1 Dec 2026 after the VPS went down on 30 Nov. Flip MAINTENANCE_ON to false and
 * push to reopen. MAINTENANCE=0 or MAINTENANCE=1 in /etc/treelogy/env overrides it.
 *
 * Only the pages a person opens are closed. Marketplace webhooks, OAuth callbacks, the
 * Jurnal sync, the print agent, the AI Agent catalogue and the health check stay open, so
 * no order or invoice is lost while the screens are dark. /api/deploy stays open too: SSH
 * to this box can be blocked, and a push is then the only way to undo this.
 *
 * A request counts as "from outside" when nginx forwarded it (it sets X-Real-IP). Port
 * 3000 is bound to 127.0.0.1, so nothing else carries that header. The deploy's smoke test
 * calls 127.0.0.1:3000 directly without it, so a deploy can still prove the pages work.
 */

export const MAINTENANCE_ON = false;

/** The pages people open. Everything else is a machine's door and stays open. */
export const CLOSED_PATHS = new Set([
  '/',
  '/index.html',
  '/api/dashboard',
  '/api/activate',
  '/api/invoice',
  '/api/labels',
  '/api/export',
  '/api/events',
  '/api/alert-test',
]);

export function maintenanceActive(env = process.env) {
  if (env.MAINTENANCE === '0') return false;
  if (env.MAINTENANCE === '1') return true;
  return MAINTENANCE_ON;
}

export function shouldServeMaintenance(req, pathname, env = process.env) {
  if (!maintenanceActive(env)) return false;
  if (!req.headers?.['x-real-ip']) return false;
  return CLOSED_PATHS.has(pathname);
}

export const MAINTENANCE_HTML = `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Sedang dalam pemeliharaan - Treelogy</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: #141a17; color: #e8ede9;
    font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  }
  main { max-width: 440px; text-align: center; }
  .mark {
    width: 56px; height: 56px; margin: 0 auto 24px; border-radius: 50%;
    display: grid; place-items: center; background: #2c3a32; color: #e8ede9;
    font-weight: 600; font-size: 22px;
  }
  h1 { margin: 0 0 12px; font-size: 26px; font-weight: 600; letter-spacing: -0.01em; }
  p { margin: 0 0 8px; color: #a9b5ad; }
  small { display: block; margin-top: 28px; color: #6f7c74; font-size: 13px; }
</style>
</head>
<body>
<main>
  <div class="mark" aria-hidden="true">T</div>
  <h1>Sedang dalam pemeliharaan</h1>
  <p>Layanan Omnichannel Treelogy sedang dalam perbaikan dan untuk sementara tidak bisa diakses.</p>
  <p>Silakan coba lagi nanti.</p>
  <small>Under maintenance - Treelogy Omnichannel</small>
</main>
</body>
</html>
`;

/**
 * What a dashboard that is already open hears when it reconnects to its event stream.
 *
 * Every open tab reconnects within seconds of the deploy that closes the dashboard, but
 * a tab loaded before this change runs old JavaScript that cannot be told to navigate.
 * It does draw any `alert` it receives, so it gets one card saying the page is closed.
 * Pages built from this version also listen for `maintenance` and go straight to the
 * closed page, so next time an open tab moves on its own.
 *
 * `retry` is a day, so the tab does not reconnect and draw the card again every three
 * seconds. The card carries no id, so it is not remembered as a real alert.
 */
export const MAINTENANCE_ALERT = {
  id: 0,
  kind: 'maintenance',
  tone: 'warn',
  title: 'Sedang dalam pemeliharaan - halaman ini sudah tidak aktif. Data di layar tidak diperbarui dan perubahan tidak disimpan.',
  data: { channelName: 'Sistem', id: 'Maintenance' },
};

export function sendMaintenanceStream(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 86400000\n\n');
  res.write('event: maintenance\ndata: {}\n\n');
  res.write(`event: alert\ndata: ${JSON.stringify(MAINTENANCE_ALERT)}\n\n`);
  res.end();
}

export function sendMaintenance(req, res, pathname = '') {
  if (pathname === '/api/events') {
    sendMaintenanceStream(res);
    return;
  }
  res.writeHead(503, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Retry-After': '3600',
  });
  res.end(req.method === 'HEAD' ? undefined : MAINTENANCE_HTML);
}
