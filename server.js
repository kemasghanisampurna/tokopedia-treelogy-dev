import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The same handlers Vercel ran, on a machine we own.
 *
 * Each file under api/ exports a `(req, res)` handler in Node's own shape, which is why
 * moving off Vercel is a router and not a rewrite. What Vercel used to provide - the
 * route table, static files, a process that stays up - is here. What it used to impose -
 * a 120-second ceiling, a function per request, a state store with a quota - is not.
 */

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(process.cwd(), 'public');

/** Route → module, resolved lazily so a broken handler does not stop the others booting. */
const ROUTES = {
  '/api/dashboard': './api/dashboard.js',
  '/api/mcp': './api/mcp.js',
  '/api/oauth/register': './api/oauth.js',
  '/api/oauth/authorize': './api/oauth.js',
  '/api/oauth/token': './api/oauth.js',
  '/.well-known/oauth-protected-resource': './api/oauth.js',
  '/.well-known/oauth-protected-resource/api/mcp': './api/oauth.js',
  '/.well-known/oauth-authorization-server': './api/oauth.js',
  '/.well-known/oauth-authorization-server/api/mcp': './api/oauth.js',
  '/api/activate': './api/activate.js',
  '/api/forgot': './api/reset.js',
  '/api/reset': './api/reset.js',
  '/api/invoice': './api/invoice.js',
  '/api/labels': './api/labels.js',
  '/api/print-agent': './api/print-agent.js',
  '/api/export': './api/export.js',
  '/api/status': './api/status.js',
  // Read by the Qontak WhatsApp AI agent (action get_catalog); edited on the AI Agent menu.
  '/api/catalog': './api/catalog.js',
  '/api/events': './api/events.js',
  '/api/alert-test': './api/alert-test.js',
  '/api/callback': './api/callback.js',
  '/api/shopee/callback': './api/shopee/callback.js',
  '/api/shopee/status': './api/shopee/status.js',
  '/api/tokopedia/reviews': './api/tokopedia/reviews.js',
  '/api/tokopedia/media': './api/tokopedia/media.js',
  '/api/webhook/shopee': './api/webhook/shopee.js',
  '/api/webhook/tiktok': './api/webhook/tiktok.js',
  '/api/webhook/shopify': './api/webhook/shopify.js',
  '/api/webhook/xendit': './api/webhook/xendit.js',
  '/api/payment-link': './api/payment-link.js',
  '/api/checkout-quote': './api/checkout-quote.js',
  '/api/order-status': './api/order-status.js',
  '/api/order-change-request': './api/order-change-request.js',
  '/api/support-ticket': './api/support-ticket.js',
  '/api/deploy': './api/deploy.js',
  // Machine-to-machine, loopback only: the buyer-facing order editor on this VPS.
  '/api/internal/order-edit': './api/internal/order-edit.js',
  // Machine-to-machine, its own key: which WhatsApp template a payment would get, without sending it.
  '/api/internal/paid-notify/preview': './api/internal/paid-notify-preview.js',
  // Machine-to-machine, bearer token: waybills for WhatsApp parcels from Receipt Sales (HR app).
  '/api/manual-tracking': './api/manual-tracking.js',
};

const handlers = new Map();
async function handlerFor(pathname) {
  const file = ROUTES[pathname];
  if (!file) return null;
  if (!handlers.has(file)) handlers.set(file, import(file).then((m) => m.default));
  return handlers.get(file);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain' };

function serveStatic(pathname, res) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return false;
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'public, max-age=300' });
  fs.createReadStream(file).pipe(res);
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  // The same headers vercel.json set on every API response.
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  if (url.pathname.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  // The event stream is held open on purpose and sets its own timeout; the ten-minute
  // ceiling meant for a label print would cut the doorbell off mid-afternoon.
  if (url.pathname === '/api/events') req.setTimeout(0);

  try {
    // Maintenance: the pages people open answer 503; webhooks, deploy and health stay up.
    const maintenance = await import('./src/maintenance.js');
    if (maintenance.shouldServeMaintenance(req, url.pathname)) {
      maintenance.sendMaintenance(req, res, url.pathname);
      return;
    }
    // Hashed stylesheet and typefaces: cached by the browser for a year (src/assets.js).
    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/assets/')) {
      const { serveAsset } = await import('./src/assets.js');
      if (serveAsset(req, res, url.pathname)) return;
    }
    const handler = await handlerFor(url.pathname);
    if (handler) {
      await handler(req, res);
      /*
       * A handler that returns has usually finished; one that streams has not.
       *
       * This used to end every response the moment its handler returned, which is right
       * for all of them but one. The event stream sets itself up - headers, backlog,
       * subscription, timers - and then returns with the socket deliberately open. The
       * line below closed it immediately, so a dashboard connected, received whatever was
       * already waiting, and went silent for ever. It looked like it worked, which is why
       * it survived a production test: the backlog arriving was mistaken for delivery.
       */
      if (!res.writableEnded && !res.streaming) res.end();
      return;
    }
    if (req.method === 'GET' && serveStatic(url.pathname, res)) return;
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  } catch (error) {
    console.error(`${req.method} ${url.pathname} gagal: ${error.stack ?? error.message}`);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
    if (!res.writableEnded) res.end('internal error');
  }
});

// Generous, but finite: a label print can take a minute; nothing should take ten.
server.requestTimeout = 10 * 60 * 1000;
server.headersTimeout = 65 * 1000;

// The catalogue edited from the dashboard is laid over the base list before the first
// request, and refreshed every minute so a change made elsewhere reaches this process.
await import('./src/master-store.js').then(async (m) => { await m.loadMasterOverlay(); m.watchMasterOverlay(); })
  .catch((error) => console.warn(`master: perubahan katalog tidak dimuat - ${error.message}`));

// The catalogue, mirrored into Supabase for the Finance app: once now that the overlay is
// laid on, and every ten minutes after (src/db/catalog.js). Not awaited - a slow database
// must not hold the server's first request - and it reads the warehouse document itself.
import('./src/db/catalog.js').then((m) => m.startCatalogPublisher())
  .catch((error) => console.warn(`katalog: penerbit tidak jalan - ${error.message}`));

// The 12.12 offer runs on its own clock: names on treelogy.com, order tags, Telegram reports
// (src/promo-run.js). The warehouse counts offer orders by when they were placed either way.
import('./src/promo-run.js').then((m) => m.startPromoRunner())
  .catch((error) => console.warn(`promo: runner tidak jalan - ${error.message}`));

// The label renderer warms up off the critical path, so the first print of the day is
// as quick as the hundredth.
setTimeout(() => import('./src/label-raster.js').then((m) => m.warm()).catch((error) => console.warn(`labels: pemanasan render gagal - ${error.message}`)), 4000).unref();

server.listen(PORT, HOST, () => {
  console.log(`treelogy siap di http://${HOST}:${PORT} (state: ${process.env.STATE_BACKEND || 'auto'})`);
  warmDashboard();
});

/**
 * The two order ranges everybody opens are kept warm behind the scenes, so the first
 * click after a quiet spell is as quick as any other. Every four minutes is inside the
 * cache's stale window, which means a reader is never the one who pays for the refresh.
 */
function warmDashboard() {
  if (process.env.DASHBOARD_WARM === '0') return;
  import('./api/dashboard.js').then((m) => {
    const run = () => m.warmOrders().catch((error) => console.warn(`dashboard: pemanasan gagal - ${error.message}`));
    setTimeout(run, 2_000).unref();
    setInterval(run, 4 * 60_000).unref();
  }).catch((error) => console.warn(`dashboard: pemanasan tidak jalan - ${error.message}`));
}

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, async () => {
    console.log(`${signal}: berhenti setelah request berjalan selesai`);
    /*
     * Let go of the event streams first.
     *
     * server.close() waits for every open connection, and those are held open on purpose
     * and indefinitely - so the first deploy after they existed sat through the whole
     * fifteen-second fallback, and the new process cannot start until the old one has
     * stopped. Every deploy had become a fifteen-second outage.
     *
     * The browsers are told to come back in three seconds and the new process is
     * listening by then, so nobody at a bench sees anything.
     */
    const streams = await import('./api/events.js').then((m) => m.closeStreams()).catch(() => 0);
    if (streams > 0) console.log(`  ${streams} event stream ditutup`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 15_000).unref();
  });
}
