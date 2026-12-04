import { randomUUID } from 'node:crypto';
import { collectOrders, summarize } from '../src/omni.js';
import { loadOrders, loadOutstanding, rememberOrders } from '../src/orders-source.js';
import { ordersForPrinting } from '../src/orders-by-id.js';
import { isSupabaseConfigured } from '../src/db/client.js';
import { saveOrders } from '../src/db/orders.js';
import { renderDashboard, renderProducts, renderLabels, renderLabelLookup, renderProcess, renderStock, renderJurnal, renderManual, renderForecast, renderReviews, renderExpressLog, renderLogin, dashboardError, renderOrderPicks, VALID_VIEWS } from '../src/dashboard-page.js';
import { renderUsers } from '../src/pages/users.js';
import { renderActivity } from '../src/pages/activity.js';
import { renderAgent } from '../src/pages/agent.js';
import { loadCatalog, forgetStorefront } from '../src/agent/service.js';
import { loadAgentConfig, saveShipping, saveItem, deleteItem } from '../src/agent/config-store.js';
import { KINDS as AGENT_KINDS, witaToday, rupiahText as agentRupiah } from '../src/agent/catalog.js';
import { can, canView, homeView, listUsers, inviteUser, renewInvite, updateUser, removeUser, touchLogin, ROLES, STATUS } from '../src/users.js';
import { recordActivity, readActivity, actorsIn, MENUS } from '../src/audit.js';
import { sendMail, isSmtpConfigured } from '../src/mail/smtp.js';
import { invitationMail } from '../src/mail/invitation.js';
import { publicBaseUrl } from '../src/config.js';
import { selectReviews, reviewStats, syncReviews as syncTokopediaReviews } from '../src/tokopedia/reviews.js';
import { syncShopeeReviews } from '../src/shopee/reviews.js';
import { toKlaviyoCsv, klaviyoSummary } from '../src/klaviyo/reviews.js';
import { unmaskerFor } from '../src/reviews/unmask.js';
import { loadExported, notExported, recordExport } from '../src/klaviyo/exported.js';
import { loadAllReviews, REVIEW_CHANNELS } from '../src/reviews/combined.js';
import { parsePaging, withoutPaging } from '../src/paging.js';
import { filterOrders } from '../src/omni.js';
import { confirmCatalog, confirmListing, confirmPublished, editAndConfirm } from '../src/confirm-writes.js';
import { runAction, massArrange, planArrangement, needsSettling, settleable, oldestRead, needsSellerCentre, RETRY_REFUSAL, arrangeSummary } from '../src/fulfillment.js';
import { needsPickupTime } from '../src/shopee/pickup.js';
import { fetchOrdersByIds } from '../src/omni.js';
import { LABEL_SIZES, DEFAULT_SIZE, printedEntry } from '../src/labels.js';
import { printedLabels, markPrinted, markLabelStale, arrangedOrders } from '../src/shopify/label.js';
import { heldOrders, withHolds } from '../src/shopify/hold.js';
import { directPrinterFor, directPrintHostPage } from '../src/direct-print.js';
import { compressionLab } from '../src/print-lab.js';

// Who may run the compression test from the printer bar.
const PRINT_LAB_ROLES = new Set(['owner', 'admin']);
import { benchSnapshot } from '../src/print-queue.js';
import { prefetchLabels } from '../src/label-prefetch.js';
import { loadAssignments, assignLabels, unassignLabels, assignmentFor, assignedTo, splitPrintable, heldText } from '../src/label-assign.js';
import { boardSnapshot, boardUnknown, shelfNames } from '../src/label-board.js';
import { reserveFor, shelfPulse, shortagesInTurn } from '../src/warehouse-reserve.js';
import { shelfShortages, shortRefusal, handedOutShortages } from '../src/shelf-gate.js';
import { labelReadiness } from '../src/labels.js';
import { ringExpressBacklog } from '../src/alerts-express.js';
import { refreshOrders, refreshOneOrder, RESHIPS, diffOrder } from '../src/orders-refresh.js';
import { discardManual } from '../src/mekari/discard.js';
import { refundOrder, loadRefunds, withoutRefunds } from '../src/mekari/refund.js';
import { markRearranged } from '../src/shopee/retry.js';
import { amendManualInvoice } from '../src/mekari/amend.js';
import { orderById, ordersByIds, ordersMatchingId, ID_SEARCH_MIN } from '../src/db/orders.js';

/**
 * Which typed-in sources can be corrected in place rather than deleted and re-entered:
 * every one that is a sale (19 Oct, widened from WhatsApp alone). The edit rewrites the
 * Jurnal invoice in the same step, and Jurnal refuses once a payment is recorded on it.
 * A resend is not here - it has no invoice, and is tied to the order it replaces.
 */
const EDITABLE_SOURCES = new Set(SELLING_SOURCES);

/** One Shopee detail call takes fifty ids; a worklist never needs more than a handful. */
const SETTLE_MAX = 20;
/**
 * A floor between settlings, so reloading a page twice does not read twice.
 *
 * Shared by every worklist because they are drawn from one set of rows: settling for the
 * process view settles the picklist and the labels with it.
 */
const SETTLE_COOLDOWN_MS = 45_000;
let settledAt = 0;

/**
 * Bring the rows somebody is about to act on back in line with their platforms.
 *
 * Every screen here is drawn from our own table, which is what makes it fast and what
 * lets it survive a marketplace being down. The price is that a row describes the moment
 * it was read - and Shopee's pushes, which cannot be verified and are rate limited per
 * shop, are missed often enough for that moment to be hours ago.
 *
 * 2609287GUBMJ7N is what that costs. Stored as arrangeable with no courier; Shopee had
 * it CANCELLED with GrabExpress Instant and a dead package. It sat at the top of the
 * worklist, pre-ticked, counted in "Atur pengiriman 54 pesanan" - one click from being
 * arranged, and it no longer existed.
 *
 * Bounded three ways: only rows that are actionable, only the oldest of those, and at
 * most once every forty-five seconds however many times the page is opened. Marketplace
 * budget, never Jurnal's.
 */
async function settleWorklist(data, arranged, { now = Date.now() } = {}) {
  /*
   * The age reported is the age of the rows this page acts on, not of everything it
   * loaded. The first cut took the oldest of all 216 outstanding orders and announced
   * "baris tertua dibaca 5 jam lalu" on a page whose every actionable row was minutes
   * old - a warning about parcels already in transit, which are as stale as they like.
   * A banner that cries wolf is a banner that gets ignored, which is the failure mode
   * this whole change exists to avoid.
   */
  const done = (orders) => oldestRead(settleable(orders, arranged));

  const due = now - settledAt > SETTLE_COOLDOWN_MS;
  const wanted = due ? needsSettling(data.orders, arranged, { now, max: SETTLE_MAX }) : [];
  if (wanted.length === 0) return { data, settled: 0, failed: false, readAt: done(data.orders) };

  settledAt = now;
  const result = await refreshOrders(wanted.map((o) => ({ channel: o.channel, id: o.id })));
  if (result.orders.length === 0) {
    // Nothing came back. The page is still drawn from what we have; it simply stays as
    // stale as it was, and says so rather than looking freshly read.
    return { data, settled: 0, failed: Boolean(result.error), readAt: done(data.orders) };
  }

  const byKey = new Map(result.orders.map((o) => [`${o.channel}:${o.id}`, o]));
  const orders = data.orders.map((o) => byKey.get(`${o.channel}:${o.id}`) ?? o);
  console.log(`dashboard: ${result.orders.length} dari ${wanted.length} baris kerja dibaca ulang dari platform`);
  return {
    data: { ...data, orders },
    settled: result.orders.length,
    failed: result.orders.length < wanted.length,
    readAt: done(orders),
  };
}
import { priceBySku } from '../src/shopify/prices.js';
import { movementsByDay, FIRST_DAY } from '../src/export/inventory.js';
import { readCatalog } from '../src/inventory.js';
import { LISTING_CHANNELS, refOf, diffPatch, isManaged, UNMANAGED_MESSAGE } from '../src/listing.js';
import { findProduct, isBaseProduct } from '../src/master.js';
import { loadShopifyConfig } from '../src/shopify/config.js';
import { cleanProduct, saveMasterProduct, setMasterRemoved } from '../src/master-store.js';
import { CREATORS, templateAttributes } from '../src/listing-create.js';
import { suggestCategories, categoryAttributes, attributesFromForm, houseDefaults } from '../src/listing-category.js';
import { loadLedger, setSku, emptyLedger, LEDGER_PATHNAME } from '../src/ledger.js';
import { updateDoc } from '../src/store/index.js';
import { planSync, applySync, applyPrice, writeAudit, CHANNEL_LABEL } from '../src/stock-sync.js';
import { followAfterOrder, followStock } from '../src/stock-watch.js';
import { warehouseAfterOrder, warehouseSweep, loadWarehouse, recordMove, recordReceipt, recordSwap, saveRecipe, holdRefundFor, decideRefund, recordConsignSend, recordConsignMove, recordConsignStore, unsellConsign } from '../src/warehouse-run.js';
import { openConsign, storeList, CONSIGN_KINDS } from '../src/consignment.js';
import { renderConsignment } from '../src/pages/consignment.js';
import { batchOf, resendSwap } from '../src/warehouse.js';
import { goodsLinesOf } from '../src/gift-lines.js';
import { saveGift, giftEligibility, giftStock, giftCatalog } from '../src/order-gifts.js';
import { loadReceived, applyReceived } from '../src/received.js';
import { renderWarehouse } from '../src/pages/warehouse.js';
import { resolveRange } from '../src/range.js';
import { cached, invalidate } from '../src/cache.js';
import { runSync, loadSyncLedger, syncOverview, postManual, manualCodes, isOutage } from '../src/mekari/sync.js';
import { queueForRetry, forgetRetry } from '../src/mekari/retry.js';
import { postingAccounts } from '../src/mekari/accounts.js';

/**
 * How the screen describes where a settled marketplace sale lands.
 *
 * Not an account name any more: each channel has its own pooling account, so there is no
 * single one to name. The detail belongs in Jurnal; what the operator needs here is that
 * it is not the bank.
 */
const POOLED_LABEL = 'pooling account per channel';
import { buildManualOrder, buildResend, formatManualCode, encodeSequence, manualOutcome } from '../src/mekari/manual.js';
import { reserveManualSequence } from '../src/mekari/sequence.js';
import { buildInvoice, verifyInvoice, customIdFor } from '../src/mekari/invoice.js';
import { listContacts, ensureProductsFor } from '../src/mekari/setup.js';
import { wibDate } from '../src/range.js';
import { channelToday, channelDate, businessToday } from '../src/clock.js';
import { loadHeartbeat } from '../src/mekari/heartbeat.js';
import { loadImageManifest } from '../src/mekari/images.js';
import { loadForecast } from '../src/forecast/engine.js';
import { notifySyncFailures } from '../src/notify/telegram.js';
import { ensureReady } from '../src/mekari/setup.js';
import { isMekariConfigured } from '../src/mekari/client.js';
import { withFallback } from '../src/snapshot.js';
import { sendBody } from '../src/compress.js';
import { speculationRulesHeader } from '../src/assets.js';
import { SELLING_SOURCES } from '../src/mekari/prefix.js';
import {
  COOKIE_NAME, isConfigured, login, tokenMatches, parseCookies,
  issueSession, authenticate, sessionCookie, clearedCookie, safeRedirect, readFormBody,
  callerIp, attemptState, isLockedOut, recordFailure, clearFailures, csrfValid, csrfToken,
} from '../src/dashboard-auth.js';

/**
 * Hosted omnichannel dashboard: https://<deployment>/api/dashboard
 *
 * Access is a login form backed by an auto-generated, HMAC-signed session cookie, so the
 * access key is typed once instead of living in every URL and in browser history. A
 * ?key= link still works for bookmarks: it logs in and immediately redirects to a clean
 * URL so the key does not linger in the address bar.
 *
 * The page renders real order data - buyer names, totals, tracking numbers - so it
 * refuses to serve at all when DASHBOARD_TOKEN is unset. A missing secret must never
 * mean "open to the internet".
 */

const PATH = '/api/dashboard';

// How long somebody at the counter waits on Jurnal before the sale is saved without it.
const MANUAL_POST_MS = 25_000;

// Orders churn fastest, the catalogue slower, the ledger only when we write it.
const ORDERS_TTL_MS = 45_000;
/**
 * With a database in front, this cache is no longer hiding three marketplace round trips
 * - it is hiding one indexed query. Forty-five seconds of staleness was a fair price for
 * the former and an absurd one for the latter: a webhook writes the new stage within
 * seconds of the buyer paying, and the whole point is that the screen shows it. Five
 * seconds still collapses the burst of requests a single page load makes.
 */
const DB_ORDERS_TTL_MS = 15_000;
const ordersTtl = () => (isSupabaseConfigured() ? DB_ORDERS_TTL_MS : ORDERS_TTL_MS);
/**
 * How long past fresh a value is still handed out while a refresh runs behind it.
 *
 * Fifteen seconds of fresh is the price of a screen that shows a webhook's write
 * promptly. Ten minutes of stale-while-refreshing is what keeps a click from ever
 * waiting on Sydney: the reader gets the last answer at once and the next reader gets
 * the newer one. A write still invalidates outright, so what somebody just changed is
 * read afresh, not served from before the change.
 */
const STALE_MS = 10 * 60_000;
const SWR = { staleMs: STALE_MS };
const CATALOG_TTL_MS = 60_000;
const LEDGER_TTL_MS = 60_000;
// Pictures change when somebody edits a listing, which is rarely; five minutes is plenty.
const IMAGES_TTL_MS = 5 * 60_000;
/**
 * Put an existing product on a channel that does not sell it yet, from what it already
 * says elsewhere: the live listing's content and pictures, the master stock, the price it
 * sells for. The example listing is the one given, or one of the same kind.
 */
async function publishProduct(catalog, sku, channel, { templateId = null, draft = false, dims = null, weightGram = null, title = null, description = null, price: setPrice = null, uploads = [], categoryId = null, attributes = null } = {}) {
  const product = findProduct(sku);
  if (!product || !Object.hasOwn(CREATORS, channel)) throw new Error('invalid SKU or channel');
  if (!isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
  const entry = catalog.skus.find((e) => e.sku === product.sku);
  if (entry?.[channel]?.rows?.length) throw new Error(`already live on ${LISTING_CHANNELS[channel].label}`);
  // A draft or switched-off listing is the same product already there: publishing again
  // would put a second listing beside it. It is shown live with Tayangkan instead.
  if ((entry?.[`${channel}_ignored`] ?? []).some((r) => r.status !== 'DELETED')) {
    throw new Error(`already exists as a draft/inactive listing on ${LISTING_CHANNELS[channel].label} - use Go live, not Publish`);
  }
  const content = await listingContent(catalog, product.sku);
  if (!content?.data) throw new Error('not live on any channel yet - create it through Add product');
  // What the operator typed in for a box or weight the source does not have wins.
  // What the operator typed into the publish form wins over the source listing.
  const L = { ...content.data, ...(dims ? { dims } : {}), ...(weightGram ? { weightGram } : {}), ...(title ? { title } : {}), ...(description ? { description } : {}) };
  if (!L.weightGram) throw new Error('the source listing weight is unreadable - enter the weight in the publish form');
  if (channel !== 'shopify' && !L.dims) throw new Error('package dimensions are missing - enter them in the publish form');
  let template = /^\d+$/.test(String(templateId ?? '')) ? String(templateId) : null;
  if (channel !== 'shopify' && !template) {
    // One of the same kind if there is one; the first live listing otherwise.
    const pool = [];
    for (const e of catalog.skus) for (const row of e[channel]?.rows ?? []) pool.push({ id: channel === 'tiktok' ? row.productId : row.itemId, category: findProduct(e.sku)?.category });
    template = (pool.find((x) => x.category === product.category) ?? pool[0])?.id;
    if (!template) throw new Error(`no example listing on ${LISTING_CHANNELS[channel].label} yet`);
  }
  const ledger = await loadLedger().catch(() => null);
  const price = setPrice ?? Math.round(Number(entry?.tiktok?.price || entry?.shopee?.price || entry?.shopify?.price || 0));
  if (!(price >= 100)) throw new Error('the source price is unreadable');
  const stock = Math.max(1, Math.min(99999, Number(ledger?.skus?.[product.sku]?.qty) || entry?.tiktok?.qty || entry?.shopee?.qty || entry?.shopify?.qty || 1));
  const images = uploads.length ? uploads : await downloadImages(L.images);
  if (images.length === 0) throw new Error('could not fetch the source listing photos');
  const out = await CREATORS[channel]({
    sku: product.sku, title: L.title, description: L.description, price, stock, weightGram: L.weightGram, dims: L.dims ?? { l: 1, w: 1, h: 1 },
  }, images, { templateId: template, draft, categoryId, attributes });
  return { ...out, price, stock };
}

/**
 * Forget the catalogue now and twice more within the minute. A listing just created or
 * switched takes Shopee a few seconds to show in its own item list, and the page opened
 * right after the write read that list too early and kept the answer (7 Oct, Bamboo Whisk).
 */
function settleCatalog() {
  invalidate('catalog');
  for (const ms of [15_000, 45_000]) setTimeout(() => invalidate('catalog'), ms).unref?.();
}

/**
 * The catalogue with one SKU's not-yet-live listings standing in as its rows, on a channel
 * where nothing of it is live: a draft created from here, or a listing switched off. What
 * the editor changes there is what will show when it goes live. Never on a channel that
 * is live already - an old switched-off duplicate beside the live listing stays alone.
 */
export function withDrafts(catalog, sku) {
  return {
    ...catalog,
    skus: (catalog?.skus ?? []).map((entry) => {
      if (entry.sku !== sku) return entry;
      const next = { ...entry };
      for (const channel of ['tiktok', 'shopee']) {
        if (entry[channel]?.rows?.length) continue;
        const drafts = (entry[`${channel}_ignored`] ?? []).filter((r) => r.status !== 'DELETED');
        if (drafts.length) next[channel] = { qty: drafts[0].qty ?? 0, price: drafts[0].price ?? 0, rows: drafts, ignored: [], conflict: false, draft: true };
      }
      return next;
    }),
  };
}

/** Pictures sent with a form, checked the same way everywhere. */
async function imagesFrom(form) {
  const files = form.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0);
  if (files.length > 9) throw new Error('at most 9 photos');
  const out = [];
  for (const f of files) {
    if (!/^image\/(jpeg|png)$/i.test(f.type)) throw new Error(`${f.name}: JPG or PNG only`);
    if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name}: larger than 10 MB`);
    out.push({ buffer: Buffer.from(await f.arrayBuffer()), name: f.name, type: f.type });
  }
  return out;
}

/**
 * A live listing's pictures, fetched so another channel can be given the same ones.
 * Only JPEG and PNG are kept - what every channel's upload takes - and at most nine.
 */
async function downloadImages(urls = []) {
  const out = [];
  for (const [i, url] of urls.slice(0, 9).entries()) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      let type = String(res.headers.get('content-type') ?? '').split(';')[0];
      const buffer = Buffer.from(await res.arrayBuffer());
      // CDNs answer webp to a client that did not ask for it; sniff rather than trust.
      if (buffer[0] === 0xff && buffer[1] === 0xd8) type = 'image/jpeg';
      else if (buffer[0] === 0x89 && buffer[1] === 0x50) type = 'image/png';
      if (!/^image\/(jpeg|png)$/.test(type) || buffer.length > 10 * 1024 * 1024) continue;
      out.push({ buffer, name: `foto-${i + 1}.${type === 'image/png' ? 'png' : 'jpg'}`, type });
    } catch { /* one picture that will not come is not a reason to stop */ }
  }
  return out;
}

/**
 * What a listing says now, to fill the edit form: read from the first channel that sells
 * the SKU live, a minute at a time. Never fatal - a page that cannot read the listing
 * still shows everything else, and says the form could not be filled.
 */
async function listingContent(catalog, sku) {
  const master = findProduct(sku)?.sku ?? sku;
  const entry = catalog.skus.find((e) => e.sku === master);
  const source = ['tiktok', 'shopee', 'shopify'].find((c) => entry?.[c]?.rows?.length);
  if (!source) return null;
  try {
    const data = await cached(`listing:${master}`, 60_000, () => LISTING_CHANNELS[source].read(refOf(source, entry[source].rows[0])));
    return { source, data };
  } catch (error) {
    return { source, error: error.message };
  }
}

const imagesByKey = () => cached('images', IMAGES_TTL_MS, () => loadImageManifest().then((m) => m.images ?? {}).catch(() => ({})), SWR);

/**
 * The orders behind one range, from the cache when it has them and refreshed behind the
 * reader when it is time.
 *
 * Exported so the spreadsheet route reads through the same entry rather than a second
 * one beside it: an export of the range somebody is looking at should cost nothing, and
 * two caches of the same window would only disagree.
 */
export const ordersFor = (range) => cached(
  // Keyed by the range's identity, not its computed bounds: a rolling preset recomputes
  // `since`/`until` from Date.now() on every request, so timestamps would make the key
  // unique each time and the cache would never hit.
  `orders:${range.preset ?? `${range.from}:${range.to}`}`,
  ordersTtl(),
  () => loadOrders({ range, tracking: true }),
  SWR,
);

/**
 * The worklists - what is still to arrange, to pick, to print - regardless of the day it
 * was ordered. The three pages that exist to empty a queue must never be filtered by
 * date, or Friday's unarranged order is invisible on Monday.
 */
const OUTSTANDING_VIEWS = new Set(['process', 'labels']);
const outstandingOrders = () => cached('orders:outstanding', ordersTtl(), loadOutstanding, SWR);

/*
 * Buyers of handed-out parcels that have left the worklist (the courier took them), so
 * the board's printed column can still name who the parcel is for. Filled from the
 * worklist as it is read, and read back by id at most once per order.
 */
const boardBuyers = new Map();
async function readLabelBoard() {
  const [assignments, printed, arranged, open, roster] = await Promise.all([
    loadAssignments().catch(() => ({ orders: {} })),
    printedLabels().catch(() => ({})),
    arrangedOrders().catch(() => ({})),
    outstandingOrders().catch(() => ({ orders: [] })),
    cached('users:roster', 30_000, () => listUsers().catch(() => [])),
  ]);
  const [holds, refunds] = await Promise.all([heldOrders().catch(() => ({})), loadRefunds().catch(() => null)]);
  const outstanding = withHolds(refunds ? withoutRefunds(open, refunds) : open, holds).orders ?? [];
  // Buyer and goods of every parcel the board may show, kept for when it has left the
  // worklist (printed, then shipped) and the card still wants to say what was in it.
  const slim = (o) => ({ buyer: o?.buyer ?? null, source: o?.source ?? null, lines: (o ? goodsLinesOf(o) : []).map((l) => ({ sku: l.sku ?? '', name: l.name ?? '', variant: l.variant ?? '', qty: l.qty, ...(l.gift ? { gift: true } : {}) })) });
  for (const o of outstanding) boardBuyers.set(`${o.channel}:${o.id}`, slim(o));
  const now = Math.floor(Date.now() / 1000);
  const known = Object.fromEntries(boardBuyers);
  const missing = boardUnknown({ assignments, printed, outstanding, known, now }).slice(0, 60);
  if (missing.length) {
    const found = await ordersByIds(missing.map((k) => ({ channel: k.slice(0, k.indexOf(':')), id: k.slice(k.indexOf(':') + 1) }))).catch(() => []);
    const byKey = new Map((Array.isArray(found) ? found : []).map((o) => [`${o.channel}:${o.id}`, o]));
    // Remembered even when not found, so a parcel the database cannot answer for is not
    // asked about again every three seconds.
    for (const k of missing) {
      const o = byKey.get(k);
      boardBuyers.set(k, slim(o));
      known[k] = boardBuyers.get(k);
    }
  }
  const people = Object.fromEntries(roster.map((u) => [u.email, u.name || u.email]));
  const images = await imagesByKey().catch(() => ({}));
  return boardSnapshot({ assignments, printed, outstanding, arranged, known, people, images, now });
}

/**
 * Keep what everybody opens warm, so the first click of the morning is as quick as the
 * tenth. Called by the server on a timer shorter than the stale window, which means the
 * entries never fall out of it and are refreshed behind the scenes.
 */
export async function warmOrders() {
  for (const preset of ['7d', 'today']) {
    await ordersFor(resolveRange({ preset })).catch((error) => console.warn(`dashboard: pemanasan ${preset} gagal - ${error.message}`));
  }
  const work = await outstandingOrders().catch((error) => {
    console.warn(`dashboard: pemanasan daftar pekerjaan gagal - ${error.message}`);
    return null;
  });

  // The safety net behind the webhook. Shopee's pushes cannot be verified and are rate
  // limited per shop, so a missed one is ordinary - and a missed push for an instant
  // order is the exact case the doorbell exists for. Nothing the webhook already rang is
  // rung again; the feed refuses a repeated key.
  if (work?.orders?.length) {
    await ringExpressBacklog(work.orders).catch((error) => console.warn(`alerts: sapuan express gagal - ${error.message}`));
  }
}

/**
 * What the order popup needs to offer gifts: every product the shelf can measure, with
 * what it can still give ("tersedia" divided by the recipe), and the ledgers that say
 * which orders may still take one. Only for someone who may write; a page that cannot
 * read it simply offers no gifts (the write checks everything again anyway).
 */
async function giftContext() {
  const [warehouse, open, images, printed] = await Promise.all([
    cached('warehouse', 15_000, () => loadWarehouse(), SWR),
    outstandingOrders(),
    imagesByKey().catch(() => ({})),
    printedLabels(),
  ]);
  return { catalog: giftCatalog(giftStock(warehouse, open.orders ?? []), images), printed, warehouse, token: randomUUID() };
}

const catalogComplete = (catalog) => Object.keys(catalog.errors ?? {}).length === 0;
const readCatalogSafely = () =>
  withFallback('catalog', readCatalog, { isComplete: catalogComplete });

/**
 * The consignment shop a CS slip names, read from the shop list (never from the form's own
 * name, phone or address fields). Null for any other source.
 */
async function consigneeFrom(form, source) {
  if (String(source ?? '').trim().toUpperCase() !== 'CS') return null;
  const id = String(form.get('consignee') ?? '').trim();
  if (!id) throw new Error('select a consignment shop');
  const store = openConsign(await loadWarehouse()).stores[id];
  if (!store) throw new Error('unknown consignment shop - reload the form');
  return store;
}

/** Shops for the Transaksi manual dropdown, each with what it holds now. */
async function consigneesForForm() {
  const warehouse = await cached('warehouse', 15_000, () => loadWarehouse(), SWR).catch(() => null);
  if (!warehouse) return [];
  const consign = openConsign(warehouse);
  return storeList(consign).map((s) => ({
    ...s,
    stock: Object.entries(consign.stock[s.id] ?? {}).filter(([, q]) => q !== 0)
      .map(([code, qty]) => ({ code, qty, name: warehouse.items?.[code]?.name ?? code })),
  }));
}

/** Which menu each action belongs to, for the activity log and the redirect after a failure. */
const ACTION_MENU = {
  ledger: 'products', apply: 'products', price: 'products', ledger_batch: 'stock',
  listing_edit: 'products', listing_active: 'products', product_create: 'products',
  product_save: 'products', product_publish: 'products',
  wh_move: 'stock', wh_receive: 'stock', wh_recipe: 'stock', wh_refund: 'stock', wh_swap: 'orders',
  cs_send: 'stock', cs_move: 'stock', cs_store: 'stock',
  bulk_price: 'products', bulk_stock: 'products', bulk_active: 'products', bulk_publish: 'products', bulk_remove: 'products',
  product_master: 'products', product_remove: 'products',
  mass_arrange: 'process', fulfil: 'process', mekari_sync: 'jurnal', manual_invoice: 'jurnal',
  label_printed: 'labels', label_assign: 'labels', label_unassign: 'labels', reviews_sync: 'reviews', refresh_order: 'orders', refund_order: 'orders', gift_add: 'orders', gift_remove: 'orders', discard_manual: 'jurnal',
  manual_update: 'jurnal',
  agent_shipping: 'agent', agent_item_save: 'agent', agent_item_delete: 'agent',
  user_invite: 'users', user_resend: 'users', user_role: 'users', user_status: 'users', user_delete: 'users',
};
const USER_ACTIONS = new Set(['user_invite', 'user_resend', 'user_role', 'user_status', 'user_delete']);

/**
 * Where a write sends the operator back to.
 *
 * A form may carry `back`, the query string the page was showing when it was submitted,
 * and then the answer lands on that same filter, range and search rather than on a bare
 * view. Parsed rather than concatenated: `view` and `done` have to win over whatever the
 * old string said, and a duplicated `view=` is read as the first one, which would be the
 * stale one. Anything the form sends is only ever read as query parameters, so it cannot
 * redirect anybody off this host.
 */
export function afterWrite(outcome, form) {
  // An outcome may name where it should land (a product just created has its own page);
  // otherwise the form says where it came from.
  const params = new URLSearchParams(String(outcome.back ?? form?.get('back') ?? '').replace(/^\?/, '').slice(0, 400));
  params.delete('done');
  params.delete('error');
  params.delete('yay');
  params.set('view', outcome.view);
  params.set(outcome.kind === 'error' ? 'error' : 'done', outcome.message);
  if (outcome.celebrate) params.set('yay', outcome.celebrate);
  return `${PATH}?${params.toString()}`;
}

/** Longest a save waits for the channels to follow the master stock before saying so. */
const FOLLOW_WAIT_MS = 25_000;

/**
 * Write the master stock to the channels and read it back, for a person waiting on the
 * answer. Takes the master already saved; what comes back says what the channels did.
 *
 * @returns {Promise<{ok: boolean, text: string}>}
 */
async function followAndConfirm() {
  const run = followStock({ only: 'all' })
    .then(async (out) => ({ ...out, results: await confirmCatalog((out.results ?? []).map((r) => ({ ...r, field: 'qty' }))) }))
    .catch((error) => ({ error: error.message }));
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve({ pending: true }), FOLLOW_WAIT_MS); });
  const out = await Promise.race([run, late]);
  clearTimeout(timer);
  if (out.pending) return { ok: false, text: 'the write to the channel is still running, not yet confirmed' };
  if (out.error) return { ok: false, text: `the write to the channel failed: ${out.error}` };
  if (out.reason) return { ok: false, text: `channel not updated: ${out.reason}` };
  const bad = out.results.filter((r) => r.status !== 'ok');
  const fine = out.results.length - bad.length;
  if (bad.length) return { ok: false, text: `${fine} listings confirmed, ${bad.length} not - ${bad[0].sku}: ${bad[0].error}` };
  return { ok: true, text: fine ? `${fine} listings confirmed on the channel` : 'the channel already matches, nothing to write' };
}

/** The stock swap to offer after a resend, or null. Never the reason the page fails. */
async function swapOffer(resendId, user) {
  if (!resendId || !can(user, 'write')) return null;
  try {
    const [resend] = await ordersByIds([{ channel: 'manual', id: resendId }]);
    if (!resend?.resendFor?.id) return null;
    const plan = resendSwap(await loadWarehouse(), resend.resendFor, resend);
    if (plan.done || !(plan.back.length || plan.out.length)) return null;
    return { ...plan, resendId, orderId: resend.resendFor.id };
  } catch (error) {
    console.warn(`dashboard: penyesuaian stok ${resendId} tidak terbaca - ${error.message}`);
    return null;
  }
}

/** The activation link that goes in the email. */
const activationLink = (token) => `${publicBaseUrl()}/api/activate?token=${encodeURIComponent(token)}`;

/**
 * Send the invitation. A failure here does not undo the record: the person exists as
 * "diundang" and the operator gets a "kirim ulang" button next to the error, which is
 * more useful than a form that has to be typed again.
 */
async function deliverInvitation({ user, token, by }) {
  const link = activationLink(token);
  if (!isSmtpConfigured()) {
    // Local development without a mail server: the link goes to the console instead of
    // nowhere. In production SMTP is configured, so no invitation link is ever logged.
    if (process.env.NODE_ENV !== 'production') console.log(`invite: SMTP belum disetel; tautan untuk ${user.email}: ${link}`);
    throw new Error('SMTP is not configured, the invitation email was not sent');
  }
  const mail = invitationMail({ name: user.name, role: user.role, link, expiresAt: user.inviteExpiresAt, inviter: by });
  await sendMail({ to: user.email, ...mail });
}

/**
 * The write actions, each returning where to go, what to say - and what to record.
 *
 * `audit` is the activity-log entry: menu, verb, target, a one-line summary and, for
 * anything that had a previous value, the list of before/after pairs. The actor and the
 * address are added by the caller from the session, never from the form.
 *
 * `ledger` only touches our own master record - it never reaches a marketplace, so an
 * operator can correct a number and see the resulting plan before anything is pushed.
 * `apply` and `price` do write to the shops, and both go through the same guarded paths
 * the CLI uses, including the audit trail.
 */
/**
 * The page that asks when the driver should come, for the orders that need it asked.
 *
 * It is the process page with a dialog over it, carrying the whole selection forward in
 * hidden fields, so answering the question arranges the drop-off parcels in the same
 * batch and nothing is half-committed while the operator decides.
 */
async function pickupStep({ user, csrf, eligible, waiting, plans, chosen }) {
  const [data, arranged] = await Promise.all([
    outstandingOrders(),
    arrangedOrders().catch(() => ({})),
  ]);
  return renderProcess({
    user,
    ...data,
    range: resolveRange({ preset: '7d' }),
    csrf,
    flash: null,
    arranged,
    pickup: {
      waiting: waiting.map((order) => ({ order, plan: plans[order.id] })),
      selection: eligible.map((o) => `${o.channel}:${o.id}`),
      chosen,
      total: eligible.length,
    },
  });
}

/** Field names as the activity log shows them. */
const AGENT_FIELDS = { name: 'name', code: 'code', detail: 'details', starts_at: 'starts', ends_at: 'ends', applies_to: 'products', url: 'link' };
const agentValue = (value) => (Array.isArray(value) ? value.join(', ') || 'all products' : value ?? '—');

/**
 * The AI Agent menu's three writes. They only ever touch our own store - never Shopify,
 * never a marketplace - and what they change is what the WhatsApp bot says next.
 */
async function handleAgentWrite(action, form, user) {
  const by = { id: user.id, name: user.name, email: user.email };
  if (action === 'agent_shipping') {
    const out = await saveShipping({ min_amount: form.get('min_amount'), scope: form.get('scope') }, by);
    if (!out.changed) return { view: 'agent', message: 'Free shipping unchanged' };
    const changes = [];
    if (out.before.min_amount !== out.after.min_amount) changes.push({ field: 'minimum spend', from: agentRupiah(out.before.min_amount), to: agentRupiah(out.after.min_amount) });
    if (out.before.scope !== out.after.scope) changes.push({ field: 'applies to', from: out.before.scope, to: out.after.scope });
    return {
      view: 'agent', message: `Free shipping saved: minimum ${agentRupiah(out.after.min_amount)}`,
      audit: { menu: 'agent', verb: 'edit', target: 'free shipping', summary: `Bot free shipping: minimum ${agentRupiah(out.after.min_amount)}`, changes },
    };
  }

  const kind = String(form.get('kind') ?? '');
  if (!Object.hasOwn(AGENT_KINDS, kind)) throw new Error('unknown offer type');
  const one = AGENT_KINDS[kind].one;

  if (action === 'agent_item_delete') {
    const id = String(form.get('id') ?? '');
    const out = await deleteItem(kind, id, by);
    return {
      view: 'agent', message: `${AGENT_KINDS[kind].label} "${out.before.name}" deleted`,
      audit: { menu: 'agent', verb: 'delete', target: `${one} ${out.before.id}`, summary: `Deleted ${one} "${out.before.name}" from the bot`,
        changes: Object.entries(AGENT_FIELDS).filter(([key]) => key in out.before).map(([key, field]) => ({ field, from: agentValue(out.before[key]) })) },
    };
  }

  const raw = {
    name: form.get('name'), code: form.get('code'), detail: form.get('detail'),
    starts_at: form.get('starts_at'), ends_at: form.get('ends_at'),
    applies_to: form.getAll('applies_to'), url: form.get('url'),
  };
  const originalId = String(form.get('original_id') ?? '').trim();
  const out = await saveItem(kind, raw, originalId, by);
  if (!out.changed) return { view: 'agent', message: `${AGENT_KINDS[kind].label} "${out.after.name}" unchanged` };
  const changes = Object.entries(AGENT_FIELDS)
    .filter(([key]) => key in out.after && JSON.stringify(out.before?.[key] ?? null) !== JSON.stringify(out.after[key] ?? null))
    .map(([key, field]) => ({ field, ...(out.before ? { from: agentValue(out.before[key]) } : {}), to: agentValue(out.after[key]) }));
  return {
    view: 'agent',
    message: `${AGENT_KINDS[kind].label} "${out.after.name}" ${out.before ? 'saved' : 'added'}`,
    audit: {
      menu: 'agent', verb: out.before ? 'edit' : 'add', target: `${one} ${out.after.id}`,
      summary: `${out.before ? 'Changed' : 'Added'} ${one} "${out.after.name}" for the bot`, changes,
    },
  };
}

export async function handleWrite(form, ip, user, csrf) {
  // The row's own "lepas" button carries its order instead of an action.
  const action = form.get('unassign') ? 'label_unassign' : form.get('action');

  // Permission first, before any field is read: a viewer's POST is refused whatever it says.
  if (USER_ACTIONS.has(action)) {
    if (!can(user, 'users')) throw new Error('only an admin can manage users');
  } else if (!can(user, 'write')) {
    throw new Error(`the ${ROLES[user.role]?.label ?? user.role} role can only view, not change`);
  }

  if (action === 'agent_shipping' || action === 'agent_item_save' || action === 'agent_item_delete') {
    return handleAgentWrite(action, form, user);
  }

  if (action === 'ledger') {
    const sku = String(form.get('sku') ?? '').trim();
    const qty = Number(form.get('qty'));
    if (!sku) throw new Error('SKU is empty');
    if (!Number.isInteger(qty) || qty < 0) throw new Error('quantity must be a whole number >= 0');

    // A transaction on the one document the stock follower also writes: rewriting it whole
    // from a copy read a moment ago could drop an order the follower had just counted.
    let before = null;
    await updateDoc(LEDGER_PATHNAME, (current) => {
      const ledger = current ?? emptyLedger();
      before = ledger.skus?.[sku]?.qty ?? null;
      return setSku(ledger, sku, { qty, needs_review: false, source: `manual:${user.email}` });
    }, emptyLedger());
    // The stock view must show the number that was just saved, not a cached one.
    invalidate('catalog');
    invalidate('ledger');
    // And every channel follows it now rather than at the next order or half hour.
    const channels = await followAndConfirm();
    console.log(`dashboard: ledger ${sku} -> ${qty} - ${channels.text}`);
    return {
      view: 'products', back: `?view=products&sku=${encodeURIComponent(sku)}`, ...(channels.ok ? {} : { kind: 'error' }), message: `Master stock ${sku} set to ${qty}, ${channels.text}`,
      audit: { menu: 'products', verb: 'edit', target: sku, summary: `Changed ledger stock ${sku} from ${before ?? '—'} to ${qty}`, changes: [{ field: `stock ${sku}`, from: before, to: qty }] },
    };
  }

  if (action === 'apply') {
    const [catalog, ledger] = await Promise.all([readCatalog(), loadLedger()]);
    if (!ledger) throw new Error('no ledger yet');
    if (Object.keys(catalog.errors).length > 0) {
      // Half a catalogue means half the picture; writing from it could zero live SKUs.
      throw new Error('catalogue incomplete, sync cancelled');
    }
    const plan = planSync({ ledger, catalog });
    if (plan.changes.length === 0) return { view: 'products', message: 'Nothing to write' };

    const written = await applySync(plan, { dryRun: false });
    invalidate('catalog');
    const results = await confirmCatalog(written.results.map((r) => ({ ...r, field: 'qty' })));
    const bad = results.filter((r) => r.status !== 'ok');
    const result = { ...written, results, succeeded: results.length - bad.length, failed: bad.length };
    console.log(`dashboard: applied ${result.succeeded}/${result.attempted} stock writes`);
    return {
      view: 'products',
      ...(bad.length ? { kind: 'error' } : {}),
      message: `${result.succeeded} confirmed, ${result.failed} not, of ${result.attempted} stock writes${bad.length ? ` - ${bad[0].sku}: ${bad[0].error}` : ''}`,
      audit: {
        menu: 'products', verb: 'sync', target: `${result.attempted} listings`,
        summary: `Wrote ledger stock to the marketplaces: ${result.succeeded} succeeded, ${result.failed} failed`,
        changes: result.results.map((r) => ({ field: `${r.sku} @ ${CHANNEL_LABEL[r.channel] ?? r.channel}`, from: r.from, to: r.to, note: r.status !== 'ok' ? r.error : '' })),
      },
    };
  }

  if (action === 'ledger_batch') {
    // One submit can carry every edited SKU; untouched fields are simply absent from
    // the form, so nothing is written that the operator did not change.
    // A vouch re-writes a seeded row as manually set without changing its number - the
    // guardrail holds increases from a seed, and this is how a human releases one.
    const vouched = new Set();
    for (const [key] of form.entries()) {
      if (key.startsWith('vouch:')) vouched.add(key.slice(6).trim());
    }

    const edits = [];
    for (const [key, value] of form.entries()) {
      if (!key.startsWith('qty:')) continue;
      const sku = key.slice(4).trim();
      const raw = String(value).trim();
      if (!sku || raw === '') continue;
      const qty = Number(raw);
      if (!Number.isInteger(qty) || qty < 0) throw new Error(`${sku}: quantity must be a whole number >= 0`);
      edits.push({ sku, qty });
    }
    if (edits.length === 0 && vouched.size === 0) throw new Error('no changes to save');
    if (edits.length > 200) throw new Error('too many changes at once');

    // One transaction, for the same reason as a single edit: the stock follower writes
    // this document too, and a whole-document rewrite could drop an order it had counted.
    let written = 0;
    let changes = [];
    await updateDoc(LEDGER_PATHNAME, (current) => {
      let ledger = current ?? emptyLedger();
      written = 0;
      changes = [];
      for (const { sku, qty } of edits) {
        // Only write what actually moved - unless the operator vouched for it, which is
        // itself the change: the row stops being a seed and becomes a deliberate number.
        const before = ledger.skus?.[sku]?.qty ?? null;
        if (before === qty && !vouched.has(sku)) continue;
        ledger = setSku(ledger, sku, { qty, needs_review: false, source: `manual:${user.email}` });
        changes.push({ field: sku, from: before, to: qty, note: before === qty ? 'dikonfirmasi manual' : '' });
        written += 1;
      }
      return ledger;
    }, emptyLedger());
    if (written === 0) return { view: 'stock', message: 'No values changed' };

    invalidate('ledger');
    invalidate('catalog');
    const channels = await followAndConfirm();
    console.log(`dashboard: ledger_batch ${written} skus - ${channels.text}`);
    return {
      view: 'stock', ...(channels.ok ? {} : { kind: 'error' }), message: `${written} master stock saved, ${channels.text}`,
      audit: { menu: 'stock', verb: 'edit', target: `${written} SKU`, summary: `Changed ledger stock for ${written} SKUs: ${changes.slice(0, 3).map((c) => `${c.field} ${c.from ?? '—'}→${c.to}`).join(', ')}${changes.length > 3 ? ', …' : ''}`, changes },
    };
  }

  if (action === 'mass_arrange') {
    // `manual` belongs here too: a WhatsApp parcel and a resend are arranged from this
    // page like any other, and leaving the channel out of the pattern dropped their
    // checkboxes silently - ticked, submitted, and never seen again.
    const SELECTION = /^(tokopedia|tiktok_shop|shopee|shopify|manual):([A-Za-z0-9_#-]{1,64})$/;
    const wanted = [];
    for (const value of form.getAll('order')) {
      const match = SELECTION.exec(String(value));
      if (match) wanted.push({ channel: match[1], id: match[2] });
    }
    if (wanted.length === 0) throw new Error('no orders selected');
    // High enough to be no limit in practice - a day's queue is tens, not hundreds - and
    // low enough that a malformed post cannot ask for ten thousand round trips.
    if (wanted.length > 1000) throw new Error('at most 1000 orders per arrange');

    /*
     * Orders are re-read before anything is booked: the form carries ids, never package
     * numbers, so a tampered field cannot ship a parcel that is not the seller's.
     *
     * From the platform for the four that have one, and from our own table for the typed-in
     * ones, which have none - asking TikTok about a code we invented returns nothing, and
     * "nothing" would have read as "not the seller's". The guard is the same either way:
     * an id that is not ours is simply not found.
     */
    const typed = wanted.filter((w) => w.channel === 'manual');
    const online = wanted.filter((w) => w.channel !== 'manual');
    const [fromPlatform, fromTable] = await Promise.all([
      online.length > 0 ? fetchOrdersByIds(online) : Promise.resolve({ orders: [], errors: {} }),
      typed.length > 0 ? ordersByIds(typed).catch(() => []) : Promise.resolve([]),
    ]);
    const { errors: readErrors = {} } = fromPlatform;
    const orders = [...fromPlatform.orders, ...fromTable];
    const eligible = orders.filter((o) => wanted.some((w) => w.id === o.id && w.channel === o.channel));

    // A selection the platform would not hand back used to be dropped here without a
    // word: the batch reported on the smaller number as though that had been the whole
    // job, and the orders sat in the queue with nothing said about them. Whatever cannot
    // be read is carried through as a failure so the count and the message agree with
    // what was actually ticked.
    const found = new Set(eligible.map((o) => `${o.channel}:${o.id}`));
    const unreadable = wanted
      .filter((w) => !found.has(`${w.channel}:${w.id}`))
      .map((w) => ({
        channel: w.channel,
        id: w.id,
        status: 'failed',
        error: readErrors[w.channel] ?? readErrors.all ?? 'order could not be read from the platform',
      }));
    if (eligible.length === 0) throw new Error('the selected orders were not found');

    // What Shopee needs per parcel, read before anything is booked. An instant courier
    // dispatches a driver, and Shopee will not take the order until it is told when -
    // so the operator is asked, once, for the whole batch.
    const refused = eligible.filter(needsSellerCentre)
      .map((o) => ({ channel: o.channel, id: o.id, status: 'failed', error: RETRY_REFUSAL }));
    const bookable = eligible.filter((o) => !needsSellerCentre(o));
    const plans = bookable.length > 0 ? await planArrangement(bookable) : {};
    const chosen = {};
    for (const [key, value] of form) {
      if (key.startsWith('slot:')) chosen[key.slice('slot:'.length)] = String(value).trim();
    }
    const waiting = bookable.filter((o) => needsPickupTime(plans[o.id]) && !chosen[o.id]);
    if (waiting.length > 0) {
      console.log(`dashboard: mass_arrange menunggu waktu jemput untuk ${waiting.length} pesanan`);
      return { view: 'process', html: await pickupStep({ user, csrf, eligible: bookable, waiting, plans, chosen }) };
    }

    // massArrange reconciles our copy itself and invalidates the cache on the way out;
    // the router does not have to remember, which is the point of it living there.
    // massArrange reconciles our copy itself and invalidates the cache on the way out;
    // the router does not have to remember, which is the point of it living there.
    const result = bookable.length > 0 ? await massArrange(bookable, { pickupTimes: chosen, methods: plans }) : { results: [] };
    const results = [...result.results, ...refused, ...unreadable];
    const succeeded = results.filter((r) => r.status === 'ok').length;
    const failed = results.filter((r) => r.status !== 'ok');
    const summary = arrangeSummary(results);
    console.log(`dashboard: mass_arrange ${succeeded} ok, ${failed.length} tidak terkonfirmasi of ${wanted.length} selected${failed.length ? ` - ${failed[0].id}: ${failed[0].error}` : ''}`);
    // Arranged is on the picklist, and on the picklist is off the shelf - counted now.
    if (succeeded) void warehouseSweep();

    return {
      view: 'process',
      ...(summary.ok ? {} : { kind: 'error' }),
      message: summary.message,
      audit: {
        menu: 'process', verb: 'send', target: `${wanted.length} orders`,
        summary: `Arranged shipping for ${wanted.length} orders: ${summary.message}`,
        changes: results.map((r) => ({ field: `${r.channel} ${r.id}`, to: { ok: 'shipping arranged', unconfirmed: 'not yet confirmed' }[r.status] ?? 'failed', note: r.error ?? '' })),
      },
    };
  }

  if (action === 'fulfil') {
    const op = String(form.get('op') ?? '');
    const channel = String(form.get('channel') ?? '');
    const id = String(form.get('order') ?? '').trim();
    if (!id || !channel) throw new Error('incomplete order');

    // The order is re-read from the platform rather than trusted from the form: a
    // tampered field must not be able to ship someone else's parcel.
    const { orders } = await fetchOrdersByIds([{ channel, id }]);
    const order = orders.find((o) => o.id === id && o.channel === channel);
    if (!order) throw new Error(`order ${id} not found`);

    const result = await runAction({
      action: op,
      order,
      trackingNumber: String(form.get('tracking') ?? '').trim(),
      company: String(form.get('company') ?? '').trim(),
    });

    if (result.status !== 'ok') throw new Error(`${id}: ${result.error ?? result.status}`);
    console.log(`dashboard: ${op} ${channel}/${id} ok`);
    void warehouseSweep();
    const tracking = String(form.get('tracking') ?? '').trim();
    return {
      view: 'process', message: `${id} processed`,
      audit: {
        menu: 'process', verb: 'send', target: `${channel} ${id}`,
        summary: `Processed order ${id} (${op})${tracking ? ` with waybill ${tracking}` : ''}`,
        changes: [
          { field: 'tindakan', to: op },
          ...(tracking ? [{ field: 'waybill', from: order.tracking || null, to: tracking }] : []),
          ...(form.get('company') ? [{ field: 'courier', from: order.carrier || null, to: String(form.get('company')).trim() }] : []),
        ],
      },
    };
  }

  if (action === 'refresh_order') {
    const channel = String(form.get('channel') ?? '').trim();
    const id = String(form.get('order') ?? '').trim();
    if (!channel || !id) throw new Error('incomplete order');

    const { changes } = await refreshOneOrder({ channel, id });

    /*
     * A label already on paper is not brought back into line by a re-read.
     *
     * The picklist, the order list and the invoice are all drawn from the stored row, so
     * they are correct the moment it is saved. A sheet that came out of the printer
     * before the edit is the one thing that cannot be, and the operator is the only one
     * who can fix it - so they are told, rather than left to find out at the bench.
     */
    const stale = changes.some((c) => RESHIPS.has(c.field))
      && Boolean(printedEntry(await printedLabels().catch(() => ({})), { channel, id }));

    const what = changes.map((c) => c.field).join(', ');
    const message = changes.length === 0
      ? `${id} is already up to date, no changes`
      : `${id}: ${changes.length} changes (${what})${stale ? ' - the label was printed before this, reprint needed' : ''}`;

    console.log(`dashboard: refresh_order ${channel}/${id} - ${changes.length} changed`);
    return {
      view: 'orders', message,
      audit: {
        menu: 'orders', verb: 'edit', target: `${channel} ${id}`,
        summary: changes.length === 0
          ? `Re-read ${id} from the platform, no changes`
          : `Re-read ${id} from the platform: ${what}`,
        changes,
      },
    };
  }

  if (action === 'manual_update') {
    if (!isMekariConfigured()) throw new Error('Mekari credentials are not filled in');

    const code = String(form.get('code') ?? '').trim();
    const before = await orderById('manual', code);
    if (!before) throw new Error(`transaction ${code} is not in the list`);
    if (!EDITABLE_SOURCES.has(String(before.source ?? '').toUpperCase())) {
      throw new Error(`${code} is a resend and cannot be edited here - delete it and enter it again`);
    }

    const lines = form.getAll('sku').map((sku, index) => ({
      sku,
      qty: Number(form.getAll('qty')[index]),
      unitPrice: Number(form.getAll('unitPrice')[index]),
      unitDiscount: Number(form.getAll('unitDiscount')[index]),
      discountMode: form.getAll('discountMode')[index],
    }));

    // Rebuilt from scratch and checked from scratch, exactly as a new one is. The code
    // and the source come from the stored order rather than the form: both are fixed, and
    // a form that sent different ones would be pointing the edit at another sale.
    // A slip that named its shop keeps naming one (it may be moved to another); one from
    // before shops were named stays as it was typed, counted on the rack.
    const store = before.consignee ? await consigneeFrom(form, before.source) : null;
    const order = buildManualOrder({
      store,
      source: before.source,
      code: before.id,
      date: form.get('date'),
      note: form.get('note'),
      addedBy: user.name || user.email,
      shipping: form.get('shipping'),
      buyer: form.get('buyer'),
      buyerPhone: form.get('buyerPhone'),
      buyerEmail: form.get('buyerEmail'),
      shipTo: form.get('shipTo'),
      carrier: form.get('carrier'),
      lines,
    });

    /*
     * The sale happened when it happened.
     *
     * An edit is not a new sale, so leaving the date alone must leave the moment alone -
     * otherwise correcting an address at three o'clock moves a two o'clock order down the
     * list for no reason anybody could explain. A date that was actually changed does
     * move it, because that is what changing it means.
     */
    if (channelDate(before.createdAt, 'manual') === String(form.get('date') ?? '')) {
      order.createdAt = before.createdAt;
    }

    const claimed = Number(form.get('total'));
    if (Number.isFinite(claimed) && claimed !== order.total) {
      throw new Error(`the total on screen (${claimed}) does not match the recalculated total (${order.total})`);
    }
    if (process.env.MEKARI_SYNC_LIVE !== '1') {
      throw new Error(`${code} is valid at ${order.total}, but MEKARI_SYNC_LIVE is not set`);
    }

    // Jurnal first. If the books refuse the change - a payment has been recorded against
    // the invoice - our own row must not quietly move away from them.
    const amended = await amendManualInvoice(order);

    // Who changed it, kept on the order itself so the popup can say so without anybody
    // having to open the activity log.
    const edited = {
      ...order,
      // A waybill attached from Receipt Sales (src/shipments/manual.js) belongs to the parcel,
      // not to the form: rebuilding the order from the form would erase it and put a parcel
      // already on its way back on the shelf.
      ...(before.tracking ? {
        tracking: before.tracking, stage: before.stage, carrier: before.carrier,
        shippedAt: before.shippedAt, trackingBy: before.trackingBy,
        ...(before.deliveredAt ? { deliveredAt: before.deliveredAt } : {}),
      } : {}),
      editedAt: Math.floor(Date.now() / 1000),
      editedBy: user.name || user.email,
      editedTimes: Number(before.editedTimes ?? 0) + 1,
    };
    const saved = await saveOrders([edited], { source: 'manual-edit' });
    if (saved.rejected.length > 0) throw new Error(`the invoice was updated but the order list rejected it: ${saved.rejected[0].error}`);
    // The shop's count follows the slip now, not at the next sweep.
    if (edited.consignee) void warehouseAfterOrder(edited);

    const changes = diffOrder(before, edited);

    /*
     * A label already on paper no longer describes this parcel.
     *
     * Only when something that is printed on it moved - the products, the address, the
     * name. A phone number or a note does not send anybody back to the printer, and
     * putting the parcel back in the queue for one would cost a second sheet for nothing.
     */
    let reprint = false;
    if (changes.some((c) => RESHIPS.has(c.field))) {
      reprint = (await markLabelStale([`manual:${code}`], {
        by: user.email, reason: `diubah oleh ${user.name || user.email}`,
      }).catch(() => 0)) > 0;
    }

    invalidate('orders');
    invalidate('jurnal');

    const what = changes.map((c) => c.field).join(', ') || 'nothing changed';
    console.log(`dashboard: manual_update ${code} - ${what}${reprint ? ' (label perlu cetak ulang)' : ''}`);
    return {
      view: 'orders',
      message: `${code} changed (${what})${amended.amended ? '' : ' - no invoice in Jurnal to update yet'}${reprint ? ' - label marked for reprint' : ''}`,
      audit: {
        menu: 'jurnal', verb: 'edit', target: `manual ${code}`,
        summary: `Changed ${code} to Rp${order.total.toLocaleString('id-ID')} - ${what}`,
        changes: [
          ...changes,
          ...(amended.amended ? [{ field: 'Jurnal invoice', from: String(amended.transactionNo ?? amended.invoiceId), to: 'updated' }] : []),
          ...(reprint ? [{ field: 'label', from: 'printed', to: 'reprint needed' }] : []),
        ],
      },
    };
  }

  if (action === 'refund_order') {
    const channel = String(form.get('channel') ?? '').trim();
    const id = String(form.get('order') ?? '').trim();
    const out = await refundOrder({ channel, id, by: user.name || user.email });
    // If its goods had left the shelf, the Stok page now asks whether they came back.
    const { held } = await holdRefundFor({ channel, id, reason: 'refund' });
    const where = `${out.returned
      ? `sales return ${out.returnNo ?? ''}${out.existing ? ' (already in Jurnal)' : ''} recorded for invoice ${out.transactionNo ?? out.invoiceId}${out.paymentRemoved ? ', its payment removed' : ''}`.replace('  ', ' ')
      : out.gone ? 'the invoice is no longer in Jurnal' : 'no invoice in Jurnal yet'}${held ? ', waiting for goods confirmation in Stock' : ''}`;
    console.log(`dashboard: refund_order ${channel} ${id} - ${where}`);
    return {
      view: 'orders', message: `${id} refunded: removed from the list, ${where}`,
      audit: {
        menu: 'orders', verb: 'delete', target: `${channel} ${id}`,
        summary: `Refund ${channel} ${id} worth Rp${out.total.toLocaleString('id-ID')} - ${where}`,
        changes: [
          { field: 'status', from: 'active', to: 'refund' },
          ...(out.returned ? [{ field: 'Jurnal sales return', from: null, to: String(out.returnNo ?? out.transactionNo ?? out.invoiceId) }] : []),
        ],
      },
    };
  }

  /*
   * A gift added to (or taken off) a marketplace order from its popup. Everything that
   * decides it is read fresh here - the order's stage, the print ledger, the shelf and
   * every open order's claim - never taken from the page that sent the form, and the
   * stock is measured again inside the write itself (saveGift).
   */
  if (action === 'gift_add' || action === 'gift_remove') {
    const add = action === 'gift_add';
    const channel = String(form.get('channel') ?? '').trim();
    const id = String(form.get('order') ?? '').trim().slice(0, 64);
    const sku = String(form.get('sku') ?? '').trim().slice(0, 80);
    const qty = add ? Number(form.get('qty')) : 0;
    const token = String(form.get('token') ?? '').slice(0, 64);
    if (!/^[a-z_]{2,20}$/.test(channel) || !id) throw new Error('unknown order');
    if (!/^[a-z0-9-]{16,64}$/.test(token)) throw new Error('form expired, reload the page');
    const product = findProduct(sku);
    if (!product) throw new Error(add ? 'select the product to give as a gift' : `unknown product ${sku || '(empty)'}`);
    const name = [product.name, product.variant].filter(Boolean).join(' ');
    // Comes back to the same popup, so the operator sees the gift where they added it.
    const params = new URLSearchParams(String(form.get('back') ?? '').replace(/^\?/, '').slice(0, 400));
    params.set('od', `${channel}:${id}`);
    const back = params.toString();

    const [found, printed, warehouse, open] = await Promise.all([
      ordersForPrinting([{ channel, id }]),
      printedLabels(),
      loadWarehouse(),
      loadOutstanding(),
    ]);
    const order = (found.orders ?? []).find((o) => o.channel === channel && String(o.id) === id) ?? null;
    const verdict = giftEligibility(order, { printed, warehouse });
    if (!verdict.ok) throw new Error(`${id}: ${verdict.text}`);
    const before = (order.gifts ?? []).find((g) => g.sku === product.sku)?.qty ?? 0;
    const out = await saveGift({ order, sku: product.sku, qty, mode: add ? 'add' : 'remove', by: user.name || user.email, token }, { warehouse, openOrders: open.orders ?? [] });
    if (out.duplicate) return { view: 'orders', back, message: `${id}: gift already recorded, not recorded twice` };
    const after = add ? out.line.qty : 0;
    console.log(`dashboard: ${action} ${channel} ${id} ${product.sku} ${before} -> ${after}`);
    return {
      view: 'orders', back,
      message: add
        ? `Gift ${qty}× ${name} added to ${id}${out.left !== null ? ` - ${out.left} left in stock` : ''}`
        : `Gift ${name} removed from ${id} - its stock is available again`,
      audit: {
        menu: 'orders', verb: add ? 'add' : 'delete', target: `${channel} ${id}`,
        summary: add ? `Gift ${qty}× ${name} for ${channel} ${id} (total ${after})` : `Gift ${name} removed from ${channel} ${id}`,
        changes: [{ field: `gift ${product.sku}`, from: before, to: after }],
      },
    };
  }

  if (action === 'discard_manual') {
    const id = String(form.get('order') ?? '').trim();
    if (!id) throw new Error('no transaction named');

    const out = await discardManual(id);
    const { held } = await holdRefundFor({ channel: 'manual', id, reason: 'deleted' });
    // A consignment slip's goods were never sold: they are back on its shop's count.
    const { moved: restocked } = await unsellConsign({ id, by: user.name || user.email });

    const where = [
      out.wasInvoiced
        ? (out.gone ? `invoice ${out.transactionNo ?? out.invoiceId} deleted in Jurnal` : `Jurnal did not refuse to delete invoice ${out.transactionNo ?? out.invoiceId}, but it is not yet confirmed gone`)
        : 'never entered Jurnal',
      out.removedFromList ? 'order row deleted' : 'no order row to delete',
      ...(held ? ['waiting for goods confirmation in Stock'] : []),
      ...(restocked.length ? ['goods back in the consignment shop stock'] : []),
    ].join(', ');

    console.log(`dashboard: discard_manual ${id} - ${where}`);
    return {
      view: 'orders', ...(out.wasInvoiced && !out.gone ? { kind: 'error' } : {}), message: `${id} deleted (${where})`,
      audit: {
        menu: 'jurnal', verb: 'delete', target: `manual ${id}`,
        summary: `Deleted manual transaction ${id} worth Rp${out.total.toLocaleString('id-ID')} - ${where}`,
        changes: [
          { field: 'amount', from: String(out.total), to: null },
          ...(out.wasInvoiced ? [{ field: 'Jurnal invoice', from: String(out.transactionNo ?? out.invoiceId), to: null }] : []),
        ],
      },
    };
  }

  /*
   * Handing labels to a packer, and taking them back.
   *
   * The packer's page is exactly this list: what was handed to them and is still to be
   * printed. Handing an order that already has a packer moves it; nothing is split.
   */
  if (action === 'label_assign' || action === 'label_unassign') {
    const LABEL_SELECTION = /^(tokopedia|tiktok_shop|shopee|shopify|manual):([A-Za-z0-9_#-]{1,64})$/;
    // One row's button takes back that row only, whatever else is ticked.
    const one = form.get('unassign');
    const keys = (one ? [one] : form.getAll('order')).map(String).filter((value) => LABEL_SELECTION.test(value));
    if (keys.length === 0) throw new Error('no orders selected');
    if (keys.length > 200) throw new Error('too many at once');
    if (action === 'label_unassign') {
      await unassignLabels(keys);
      return {
        view: 'labels', message: `${keys.length} orders released from the packer`,
        audit: { menu: 'labels', verb: 'edit', target: `${keys.length} orders`, summary: `Released ${keys.length} orders from the packer`, changes: keys.map((key) => ({ field: key, to: 'no packer' })) },
      };
    }
    const email = String(form.get('packer') ?? '').trim().toLowerCase();
    const packer = (await listUsers()).find((u) => u.email === email && u.role === 'packer' && u.status === 'active');
    if (!packer) throw new Error('packer not found or not active');
    /*
     * Nothing on the shelf to pack: not handed out (src/shelf-gate.js, as printing). The
     * shelf is shared out in turn - parcels already handed out keep their goods, and the
     * ticked ones take what is left in the order they are listed. What fits is handed
     * out; the rest stays on the page, named, rather than the whole hand-out refused.
     */
    const short = await shelfShortages(keys, { handingOut: true });
    const refused = new Set(short.map((x) => x.key));
    const handed = keys.filter((key) => !refused.has(key));
    if (!handed.length) throw new Error(`cannot be assigned - ${shortRefusal(short)}`);
    await assignLabels(handed, packer, user);
    const who = packer.name || packer.email;
    console.log(`dashboard: label_assign ${handed.length} pesanan -> ${packer.email} oleh ${user.email}${short.length ? ` (${short.length} ditahan, stok di rak kurang)` : ''}`);
    return {
      view: 'labels',
      message: short.length
        ? `${handed.length} orders assigned to ${who}. ${short.length} not assigned because there is not enough stock on the rack - ${shortRefusal(short)}`
        : `${handed.length} orders assigned to ${who}`,
      audit: { menu: 'labels', verb: 'edit', target: `${handed.length} orders`, summary: `Assigned ${handed.length} labels to ${who}${short.length ? ` (${short.length} held: not enough stock on the rack)` : ''}`, changes: handed.map((key) => ({ field: key, to: who })) },
    };
  }

  if (action === 'label_printed') {
    // Clearing a backlog, not printing one: a parcel whose label came out of the printer
    // before this ledger held its channel has to be able to say so, or it asks for a
    // label forever. Stored exactly as the print path stores it, channel and all.
    const LABEL_SELECTION = /^(tokopedia|tiktok_shop|shopee|shopify|manual):([A-Za-z0-9_#-]{1,64})$/;
    const keys = form.getAll('order').map(String).filter((value) => LABEL_SELECTION.test(value));
    if (keys.length === 0) throw new Error('no orders selected');
    if (keys.length > 200) throw new Error('too many at once');
    // The same rule as printing: a parcel handed to a packer is theirs to finish.
    const { held } = splitPrintable(await loadAssignments(), keys, user);
    if (held.length) throw new Error(heldText(held, user));

    await markPrinted(keys, { by: user.email, marked: true });
    void warehouseSweep();
    console.log(`dashboard: label_printed ${keys.length} pesanan ditandai tanpa dicetak`);
    return {
      view: 'labels', message: `${keys.length} orders marked as printed`,
      audit: {
        menu: 'labels', verb: 'edit', target: `${keys.length} orders`,
        summary: `Marked ${keys.length} labels as printed without printing`,
        changes: keys.map((key) => ({ field: key, to: 'sudah dicetak' })),
      },
    };
  }

  if (action === 'price') {
    const sku = String(form.get('sku') ?? '').trim();
    const price = Number(form.get('price'));
    if (!sku) throw new Error('SKU is empty');
    if (!Number.isInteger(price) || price <= 0) throw new Error('price must be a positive whole number');

    // The channels named on the form, and nothing else. There used to be a fallback to
    // both marketplaces when none was named; a request naming only Shopify was filtered to
    // none and fell through to it, and rewrote two live prices nobody had asked to change.
    // A write that names no channel it may touch is refused.
    const picked = form.getAll('channel').map(String).filter((c) => Object.hasOwn(LISTING_CHANNELS, c) && isManaged(c));
    if (picked.length === 0) {
      throw new Error(form.getAll('channel').some((c) => String(c) === 'shopify') ? UNMANAGED_MESSAGE : 'select at least one channel');
    }
    const catalog = await readCatalog();
    const written = await applyPrice({ catalog, sku, price, channels: picked });
    invalidate('catalog');
    const results = await confirmCatalog(written.map((r) => ({ ...r, field: 'price' })));
    const ok = results.filter((r) => r.status === 'ok').length;
    const failed = results.filter((r) => r.status !== 'ok');
    await writeAudit({ results }, { guards: { action: 'price' } }).catch(() => {});
    console.log(`dashboard: price ${sku} -> ${price} (${ok} ok, ${failed.length} failed)`);
    return {
      view: 'products',
      ...(failed.length ? { kind: 'error' } : {}),
      message: failed.length
        ? `Price ${sku}: ${ok} confirmed, ${failed.length} not - ${failed[0].error}`
        : `Price ${sku} set to ${price} on ${ok} listings`,
      audit: {
        menu: 'products', verb: 'edit', target: sku,
        summary: `Changed price ${sku} to Rp${price.toLocaleString('id-ID')} on ${ok} listings${failed.length ? `, ${failed.length} failed` : ''}`,
        changes: results.map((r) => ({ field: `price @ ${CHANNEL_LABEL[r.channel] ?? r.channel}`, from: r.from, to: r.to, note: r.status !== 'ok' ? r.error : '' })),
      },
    };
  }

  /*
   * A listing's own content - title, description, pictures, weight, box - on the channels
   * the operator ticked.
   *
   * Only what changed is sent: the form remembers what it was filled from, and a field
   * left as it was stays out of every request. A SKU can sit on more than one listing on a
   * channel (Shopify carries OMC-90-001 on two products); each distinct listing is written.
   */
  if (action === 'listing_edit') {
    const sku = String(form.get('sku') ?? '').trim();
    const picked = form.getAll('channel').map(String).filter((c) => Object.hasOwn(LISTING_CHANNELS, c) && isManaged(c));
    if (!sku) throw new Error('SKU is empty');
    if (picked.length === 0) throw new Error(form.getAll('channel').some((c) => String(c) === 'shopify') ? UNMANAGED_MESSAGE : 'select at least one channel');

    let before = {};
    try { before = JSON.parse(String(form.get('before') ?? '{}')); } catch { before = {}; }
    const patch = diffPatch(before, {
      title: form.get('title') ?? undefined,
      description: form.get('description') ?? undefined,
      weightGram: form.get('weightGram') ?? '',
      dims: { l: form.get('dimL'), w: form.get('dimW'), h: form.get('dimH') },
    });

    const files = form.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0);
    if (files.length > 9) throw new Error('at most 9 photos');
    const images = [];
    for (const f of files) {
      if (!/^image\/(jpeg|png)$/i.test(f.type)) throw new Error(`${f.name}: JPG or PNG only`);
      if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name}: larger than 10 MB`);
      images.push({ buffer: Buffer.from(await f.arrayBuffer()), name: f.name, type: f.type });
    }
    if (Object.keys(patch).length === 0 && images.length === 0) throw new Error('nothing changed');

    const catalog = withDrafts(await readCatalog(), sku);
    const entry = catalog.skus.find((e) => e.sku === sku);
    if (!entry) throw new Error(`${sku} is not in the catalogue`);

    const results = [];
    for (const channel of picked) {
      const rows = entry[channel]?.rows ?? [];
      if (rows.length === 0) { results.push({ channel, status: 'skipped', error: 'not live on this channel' }); continue; }
      // One write per listing, not per row: the variants of one listing share its title.
      // Shopify is the exception for weight, which belongs to the variant - so there each
      // row is its own write.
      const seen = new Set();
      for (const row of rows) {
        const ref = refOf(channel, row);
        const key = channel === 'shopee' ? ref?.itemId : channel === 'shopify' ? `${ref?.productId}|${ref?.variantId}` : ref?.productId;
        if (!ref || seen.has(key)) continue;
        seen.add(key);
        try {
          results.push({ channel, ...await editAndConfirm(channel, ref, patch, images), title: row.title });
        } catch (error) {
          results.push({ channel, status: 'failed', error: error.message, title: row.title });
        }
      }
    }
    invalidate('catalog');
    invalidate('listing:');
    const ok = results.filter((r) => r.status === 'ok').length;
    const failed = results.filter((r) => r.status === 'failed' || r.status === 'unconfirmed');
    const fields = [...Object.keys(patch), ...(images.length ? [`${images.length} photos`] : [])];
    console.log(`dashboard: listing_edit ${sku} [${picked.join(',')}] ${fields.join(',')} - ${ok} ok, ${failed.length} gagal`);
    return {
      view: 'products',
      kind: failed.length ? 'error' : 'ok',
      message: failed.length
        ? `${sku}: ${ok} listings confirmed, ${failed.length} not - ${LISTING_CHANNELS[failed[0].channel].label}: ${failed[0].error}`
        : `${sku}: ${fields.join(', ')} updated on ${ok} listings`,
      audit: {
        menu: 'products', verb: 'edit', target: sku,
        status: failed.length ? 'failed' : 'ok',
        summary: `Changed listing ${sku} (${fields.join(', ')}) on ${picked.map((c) => LISTING_CHANNELS[c].label).join(', ')}`,
        changes: [
          ...Object.entries(patch).map(([field, to]) => ({ field, from: field === 'dims' ? JSON.stringify(before.dims ?? null) : before[field] ?? null, to: typeof to === 'object' ? JSON.stringify(to) : to })),
          ...(images.length ? [{ field: 'photos', to: images.map((i) => i.name).join(', ') }] : []),
          ...results.filter((r) => r.status !== 'ok').map((r) => ({ field: LISTING_CHANNELS[r.channel].label, to: r.status, note: r.error })),
        ],
      },
    };
  }

  /*
   * Switching a listing off or back on. Off is never a delete: TikTok deactivates (both
   * Tokopedia and TikTok Shop), Shopee unlists, Shopify archives - each reversible, with
   * the listing's orders and reviews kept.
   */
  if (action === 'listing_active') {
    const sku = String(form.get('sku') ?? '').trim();
    const channel = String(form.get('channel') ?? '');
    const active = String(form.get('active') ?? '') === '1';
    if (!sku || !Object.hasOwn(LISTING_CHANNELS, channel)) throw new Error('invalid SKU or channel');
    if (!isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
    const catalog = await readCatalog();
    const entry = catalog.skus.find((e) => e.sku === sku);
    if (!entry) throw new Error(`${sku} is not in the catalogue`);
    // Off acts on the live listings; on acts on the ones switched off - never on a TikTok
    // listing that was deleted, which cannot come back.
    // And only when nothing is live there: a channel already selling the SKU may still hold
    // an old switched-off duplicate (TikTok's Discovery Pack does), and "on" must not bring
    // that back beside the live one.
    if (active && (entry[channel]?.rows?.length ?? 0) > 0) throw new Error(`${sku} is already active on ${LISTING_CHANNELS[channel].label}`);
    const rows = active
      ? (entry[`${channel}_ignored`] ?? entry[channel]?.ignored ?? []).filter((r) => r.status !== 'DELETED')
      : entry[channel]?.rows ?? [];
    if (rows.length === 0) throw new Error(`${sku} has no ${active ? 'inactive' : 'active'} listing on ${LISTING_CHANNELS[channel].label}`);
    const seen = new Set();
    let done = 0;
    const doubts = [];
    for (const row of rows) {
      const ref = refOf(channel, row);
      const key = channel === 'shopee' ? ref?.itemId : ref?.productId;
      if (!ref || seen.has(key)) continue;
      seen.add(key);
      await LISTING_CHANNELS[channel].setActive(ref, active);
      const back = await confirmListing(channel, ref, { active });
      if (back.status === 'ok') done += 1;
      else doubts.push(back.error);
    }
    settleCatalog();
    console.log(`dashboard: listing_active ${sku} ${channel} -> ${active ? 'aktif' : 'nonaktif'} (${done})`);
    return {
      view: 'products',
      ...(doubts.length ? { kind: 'error' } : {}),
      message: doubts.length
        ? `${sku} on ${LISTING_CHANNELS[channel].label}: ${done} listings confirmed, ${doubts.length} not - ${doubts[0]}`
        : `${sku} ${active ? 'made live' : 'deactivated'} on ${LISTING_CHANNELS[channel].label} (${done} listings)`,
      celebrate: active && !doubts.length ? 'Made live' : null,
      audit: {
        menu: 'products', verb: 'edit', target: sku,
        summary: `${active ? 'Activated' : 'Deactivated'} ${sku} on ${LISTING_CHANNELS[channel].label}`,
        changes: [{ field: `status @ ${LISTING_CHANNELS[channel].label}`, to: active ? 'active' : 'inactive' }],
      },
    };
  }

  /*
   * A new product: into the master catalogue, and onto the channels ticked.
   *
   * Each marketplace takes its category, mandatory attributes, brand, logistics and (on
   * TikTok) certificates from a listing the operator picks as the example; the product's
   * own facts come from the form. Nothing is half-made out of sight: the master entry is
   * written only once at least one channel accepted the listing, or when no channel was
   * ticked at all - and the results say channel by channel what happened.
   */
  /*
   * One save for everything on a product's page, the way an omnichannel tool works: the
   * master facts, the listing content, the price and the master stock, each sent only when
   * it changed and only where it belongs. The page carries what it was filled with, so
   * "changed" is decided here, against that, and nothing untouched is rewritten.
   */
  /** A person's movement on the real shelf. Touches warehouse/stock.json and nothing else. */
  /**
   * What one product takes off the shelf, set from the page. Only the warehouse document
   * changes; orders already counted keep what they took.
   */
  if (action === 'wh_recipe') {
    const sku = String(form.get('sku') ?? '').trim();
    const product = findProduct(sku);
    if (!product) throw new Error(`unknown product ${sku || '(empty)'}`);
    const reset = form.get('reset') === '1';
    const remove = form.get('remove') === '1';
    const codes = form.getAll('code').map((c) => String(c).trim());
    const qtys = form.getAll('qty').map((q) => Number(q));
    const parts = reset || remove ? null : codes.map((code, i) => ({ code, qty: qtys[i] })).filter((p) => p.code);
    const fmtRecipe = (r) => (r ? Object.entries(r).map(([c, n]) => `${n > 1 ? `${n}× ` : ''}${c}`).join(' + ') : 'no contents');
    const before = (await loadWarehouse()).recipes?.[product.sku] ?? null;
    const { recipe, changed } = await saveRecipe({ sku: product.sku, parts, remove, by: user.name || user.email });
    const name = `${product.name}${product.variant ? ` ${product.variant}` : ''}`;
    if (!changed) return { view: 'stock', message: `${name}: contents already like that, nothing changed` };
    return {
      view: 'stock',
      message: remove ? `${name}: contents removed - no longer deducts warehouse stock` : `${name}: ${reset ? 'back to default contents' : 'contents saved'} - ${fmtRecipe(recipe)}`,
      audit: { menu: 'stock', verb: 'edit', target: product.sku, summary: `Product contents ${name}: ${remove ? 'removed' : `${fmtRecipe(recipe)}${reset ? ' (default)' : ''}`}`, changes: [{ field: 'contents', from: before ? fmtRecipe(before) : 'default', to: fmtRecipe(recipe) }] },
    };
  }

  if (action === 'wh_refund') {
    const key = String(form.get('key') ?? '').trim().slice(0, 100);
    const decision = String(form.get('decision') ?? '');
    const token = String(form.get('token') ?? '').slice(0, 64);
    if (!/^[a-z_]+\|[A-Za-z0-9_#-]{1,64}$/.test(key)) throw new Error('unknown refund');
    if (decision !== 'back' && decision !== 'gone') throw new Error('choose whether the goods came back or not');
    if (!/^[a-z0-9-]{16,64}$/.test(token)) throw new Error('form expired, reload the page');
    const back = decision === 'back';
    const { records, duplicate } = await decideRefund({ key, back, by: user.name || user.email, token });
    const label = key.replace('|', ' ');
    if (duplicate) return { view: 'stock', message: `${label}: already decided, not recorded twice` };
    const list = records.map((r) => `${r.code} +${r.delta}`).join(', ');
    return {
      view: 'stock',
      message: back ? `${label}: goods back on the rack${list ? ` (${list})` : ''}` : `${label}: goods did not come back, stock unchanged`,
      audit: {
        menu: 'stock', verb: 'edit', target: label,
        summary: `Refund ${label}: ${back ? `goods back on the rack${list ? ` - ${list}` : ''}` : 'goods did not come back'}`,
        changes: back ? records.map((r) => ({ field: r.code, from: r.after - r.delta, to: r.after })) : [{ field: 'goods', from: 'waiting', to: 'did not come back' }],
      },
    };
  }

  if (action === 'wh_move') {
    const code = String(form.get('code') ?? '').trim();
    const kind = String(form.get('kind') ?? '');
    const qty = Number(form.get('qty'));
    const note = String(form.get('note') ?? '').trim();
    const token = String(form.get('token') ?? '').slice(0, 64);
    if (!/^[a-z0-9-]{16,64}$/.test(token)) throw new Error('form expired, reload the page');
    const { record, duplicate } = await recordMove({ code, kind, qty, note, by: user.name || user.email, token });
    const label = { in: 'in', out: 'out', count: 'count' }[kind];
    if (duplicate) return { view: 'stock', message: `${code}: already recorded, not recorded twice` };
    if (!record) return { view: 'stock', message: `${code}: the rack count is already ${qty}, nothing changed` };
    return {
      view: 'stock',
      message: `${code} ${label} ${record.delta > 0 ? '+' : ''}${record.delta} → ${record.after}`,
      audit: { menu: 'stock', verb: 'edit', target: code, summary: `Warehouse ${code}: ${label} ${record.delta > 0 ? '+' : ''}${record.delta} (now ${record.after})${note ? ` - ${note}` : ''}`, changes: [{ field: code, from: record.after - record.delta, to: record.after, note }] },
    };
  }

  if (action === 'wh_swap') {
    const resendId = String(form.get('resend') ?? '').trim();
    const [resend] = await ordersByIds([{ channel: 'manual', id: resendId }]);
    // Which order this corrects is read from the resend, never taken from the form.
    if (!resend?.resendFor?.id) throw new Error(`${resendId} is not a resend`);
    const lines = (code, qty) => form.getAll(code).map((c, i) => ({ code: String(c), qty: Number(form.getAll(qty)[i]) }));
    const { records, duplicate } = await recordSwap({
      key: `${resend.resendFor.channel}|${resend.resendFor.id}`,
      resendId,
      back: lines('bcode', 'bqty'),
      out: lines('ocode', 'oqty'),
      by: user.name || user.email,
    });
    if (duplicate) return { view: 'orders', back: '?view=orders', message: `Stock ${resendId} already adjusted, not recorded twice` };
    const list = records.map((r) => `${r.code} ${r.delta > 0 ? '+' : ''}${r.delta} → ${r.after}`).join(', ');
    return {
      view: 'orders',
      back: '?view=orders',
      message: `Stock adjusted: ${list}`,
      audit: { menu: 'stock', verb: 'edit', target: resendId, summary: `Warehouse resend ${resendId}: ${list}` },
    };
  }

  /* ------------------------------------------------------- consignment */
  if (action === 'cs_send' || action === 'cs_move' || action === 'cs_store') {
    const back = '?view=stock&tab=consignment';
    const by = user.name || user.email;
    const token = String(form.get('token') ?? '').slice(0, 64);
    const fresh = () => { if (!/^[a-z0-9-]{16,64}$/.test(token)) throw new Error('form expired, reload the page'); };
    const store = String(form.get('store') ?? '').trim().slice(0, 80);
    const shopName = async () => openConsign(await loadWarehouse()).stores[store]?.name ?? store;
    if (action === 'cs_send') {
      fresh();
      const codes = form.getAll('code').map((c) => String(c).trim());
      const qtys = form.getAll('qty').map((q) => Number(q));
      const lines = codes.map((code, i) => ({ code, qty: qtys[i] })).filter((l) => l.code);
      const note = String(form.get('note') ?? '').trim();
      const { records, duplicate } = await recordConsignSend({ store, lines, note, by, token });
      if (duplicate) return { view: 'stock', back, message: 'This shipment is already recorded, not recorded twice' };
      const name = await shopName();
      const list = records.map((r) => `${r.code} +${r.delta}`).join(', ');
      return {
        view: 'stock', back, message: `Sent to ${name}: ${list}`,
        audit: { menu: 'stock', verb: 'edit', target: name, summary: `Sent to consignment ${name}: ${list}${note ? ` - ${note}` : ''}`, changes: records.map((r) => ({ field: `${name} ${r.code}`, from: r.after - r.delta, to: r.after, note })) },
      };
    }
    if (action === 'cs_move') {
      fresh();
      const code = String(form.get('code') ?? '').trim();
      const kind = String(form.get('kind') ?? '');
      const qty = Number(form.get('qty'));
      const note = String(form.get('note') ?? '').trim();
      const { record, duplicate } = await recordConsignMove({ store, code, kind, qty, note, by, token });
      const name = await shopName();
      if (duplicate) return { view: 'stock', back, message: `${name}: already recorded, not recorded twice` };
      if (!record) return { view: 'stock', back, message: `${name}: ${code} is already ${qty}, nothing changed` };
      const label = CONSIGN_KINDS[kind];
      return {
        view: 'stock', back, message: `${name} · ${code} ${label} ${record.delta > 0 ? '+' : ''}${record.delta} → ${record.after}`,
        audit: { menu: 'stock', verb: 'edit', target: name, summary: `Consignment ${name} ${code}: ${label} ${record.delta > 0 ? '+' : ''}${record.delta} (now ${record.after})${note ? ` - ${note}` : ''}`, changes: [{ field: `${name} ${code}`, from: record.after - record.delta, to: record.after, note }] },
      };
    }
    const remove = form.get('remove') === '1';
    const before = store ? openConsign(await loadWarehouse()).stores[store] ?? null : null;
    const { store: saved, created } = await recordConsignStore({
      id: store, remove, name: form.get('name'), phone: form.get('phone'), address: form.get('address'),
    });
    if (remove) {
      return { view: 'stock', back, message: `${before?.name ?? store} removed from the consignment list`, audit: { menu: 'stock', verb: 'delete', target: before?.name ?? store, summary: `Deleted consignment shop ${before?.name ?? store}` } };
    }
    return {
      view: 'stock', back, message: `${saved.name} ${created ? 'added' : 'saved'}`,
      audit: {
        menu: 'stock', verb: created ? 'add' : 'edit', target: saved.name,
        summary: `${created ? 'Added' : 'Changed'} consignment shop ${saved.name}`,
        changes: ['name', 'phone', 'address'].filter((f) => (before?.[f] ?? '') !== (saved[f] ?? '')).map((f) => ({ field: f, from: before?.[f] ?? '', to: saved[f] ?? '' })),
      },
    };
  }

  if (action === 'wh_receive') {
    const codes = form.getAll('code').map((c) => String(c).trim());
    const qtys = form.getAll('qty').map((q) => Number(q));
    const lines = codes.map((code, i) => ({ code, qty: qtys[i] })).filter((l) => l.code);
    const note = String(form.get('note') ?? '').trim();
    const token = String(form.get('token') ?? '').slice(0, 64);
    if (!/^[a-z0-9-]{16,64}$/.test(token)) throw new Error('form expired, reload the page');
    const { records, duplicate } = await recordReceipt({ lines, note, by: user.name || user.email, token });
    if (duplicate) return { view: 'stock', message: 'This goods receipt is already recorded, not recorded twice' };
    const list = records.map((r) => `${r.code} +${r.delta} → ${r.after}`).join(', ');
    return {
      view: 'stock',
      message: `Goods receipt recorded: ${list}`,
      audit: { menu: 'stock', verb: 'edit', target: records.map((r) => r.code).join(', '), summary: `Warehouse goods receipt:  ${records.map((r) => `${r.code} +${r.delta}`).join(', ')}${note ? ` - ${note}` : ''}`, changes: records.map((r) => ({ field: r.code, from: r.after - r.delta, to: r.after, note })) },
    };
  }

  if (action === 'product_save') {
    const sku = String(form.get('sku') ?? '').trim();
    const current = findProduct(sku);
    if (!current || current.sku !== sku) throw new Error(`${sku} is not in the master`);
    let before = {};
    try { before = JSON.parse(String(form.get('before') ?? '{}')); } catch { before = {}; }
    const picked = form.getAll('channel').map(String).filter((c) => Object.hasOwn(LISTING_CHANNELS, c) && isManaged(c));
    if (picked.length === 0 && form.getAll('channel').some((c) => String(c) === 'shopify')) throw new Error(UNMANAGED_MESSAGE);
    const done = [];
    const problems = [];
    const changes = [];

    // 1. The master's own facts.
    const { entry } = cleanProduct({
      sku, name: form.get('name'), variant: form.get('variant'), category: form.get('category'),
      family: form.get('family'), aliases: form.get('aliases'), gift: form.get('gift') === '1',
      components: form.getAll('part_sku').map((partSku, i) => ({ sku: partSku, qty: form.getAll('part_qty')[i] })),
    }, { isNew: false });
    const masterChanged = ['name', 'variant', 'category', 'family', 'aliases', 'components', 'gift']
      .filter((k) => JSON.stringify(current[k] ?? (k === 'aliases' ? [] : null)) !== JSON.stringify(entry[k] ?? (k === 'aliases' ? [] : null)));
    if (masterChanged.length) {
      await saveMasterProduct({ sku, entry });
      done.push('data master');
      for (const k of masterChanged) changes.push({ field: k, from: JSON.stringify(current[k] ?? null), to: JSON.stringify(entry[k] ?? null) });
    }

    // 2. The master stock: one transaction, then every channel follows.
    const qtyRaw = String(form.get('qty') ?? '').trim();
    if (qtyRaw !== '') {
      const qty = Number(qtyRaw);
      if (!Number.isInteger(qty) || qty < 0) throw new Error('master stock must be a whole number >= 0');
      if (qty !== Number(before.qty)) {
        let was = null;
        await updateDoc(LEDGER_PATHNAME, (doc) => {
          const ledger = doc ?? emptyLedger();
          was = ledger.skus?.[sku]?.qty ?? null;
          return setSku(ledger, sku, { qty, needs_review: false, source: `manual:${user.email}` });
        }, emptyLedger());
        invalidate('ledger');
        const channels = await followAndConfirm();
        done.push(channels.ok ? `master stock (${channels.text})` : 'master stock');
        if (!channels.ok) problems.push(channels.text);
        changes.push({ field: 'master stock', from: was, to: qty });
      }
    }

    // A draft (or switched-off) listing is edited like a live one: it is what will go live.
    const catalog = picked.length ? withDrafts(await readCatalog(), sku) : null;

    // 3. The price, on the channels ticked.
    const priceRaw = String(form.get('price') ?? '').trim();
    if (priceRaw !== '' && picked.length && Number(priceRaw) !== Number(before.price)) {
      const price = Number(priceRaw);
      if (!Number.isInteger(price) || price < 100) throw new Error('minimum price is Rp100, whole number');
      const results = await confirmCatalog((await applyPrice({ catalog, sku, price, channels: picked })).map((r) => ({ ...r, field: 'price' })));
      const failed = results.filter((r) => r.status !== 'ok');
      if (results.length - failed.length) done.push(`price on ${results.length - failed.length} listings`);
      for (const f of failed) problems.push(`price ${LISTING_CHANNELS[f.channel]?.label ?? f.channel}: ${f.error}`);
      changes.push({ field: 'price', from: before.price ?? null, to: price });
    }

    // 4. The listing content, on the channels ticked.
    const patch = diffPatch(before.listing ?? {}, {
      title: form.get('title') ?? undefined,
      description: form.get('description') ?? undefined,
      weightGram: form.get('weightGram') ?? '',
      dims: { l: form.get('dimL'), w: form.get('dimW'), h: form.get('dimH') },
    });
    const images = await imagesFrom(form);
    if ((Object.keys(patch).length || images.length) && picked.length) {
      const entryLive = catalog.skus.find((e) => e.sku === sku);
      let ok = 0;
      for (const channel of picked) {
        const seen = new Set();
        for (const row of entryLive?.[channel]?.rows ?? []) {
          const ref = refOf(channel, row);
          const key = channel === 'shopee' ? ref?.itemId : channel === 'shopify' ? `${ref?.productId}|${ref?.variantId}` : ref?.productId;
          if (!ref || seen.has(key)) continue;
          seen.add(key);
          try {
            const back = await editAndConfirm(channel, ref, patch, images);
            if (back.status === 'ok') ok += 1;
            else problems.push(`${LISTING_CHANNELS[channel].label}: ${back.error}`);
          } catch (error) { problems.push(`${LISTING_CHANNELS[channel].label}: ${error.message}`); }
        }
      }
      if (ok) done.push(`${[...Object.keys(patch).map((k) => ({ title: 'title', description: 'description', weightGram: 'weight', dims: 'dimensions' }[k])), ...(images.length ? ['photos'] : [])].join(', ')} on ${ok} listings`);
      for (const [k, v] of Object.entries(patch)) changes.push({ field: k, from: k === 'dims' ? JSON.stringify(before.listing?.dims ?? null) : before.listing?.[k] ?? null, to: typeof v === 'object' ? JSON.stringify(v) : v });
      if (images.length) changes.push({ field: 'photos', to: images.map((i) => i.name).join(', ') });
      invalidate('listing:');
    }

    invalidate('catalog');
    if (done.length === 0 && problems.length === 0) {
      return { view: 'products', back: `?view=products&sku=${encodeURIComponent(sku)}`, message: 'Nothing changed' };
    }
    console.log(`dashboard: product_save ${sku} - ${done.join('; ')}${problems.length ? ` | gagal: ${problems.join('; ')}` : ''}`);
    return {
      view: 'products', back: `?view=products&sku=${encodeURIComponent(sku)}`,
      kind: problems.length ? 'error' : 'ok',
      message: `${sku}: ${done.length ? `saved - ${done.join(', ')}` : 'nothing saved'}${problems.length ? `. Failed: ${problems.join('; ')}` : ''}`,
      celebrate: done.length && !problems.length ? 'Saved & synced' : null,
      audit: {
        menu: 'products', verb: 'edit', target: sku, status: problems.length ? 'failed' : 'ok',
        summary: `Saved ${sku}: ${done.join(', ') || '-'}${problems.length ? ` (failed: ${problems.length})` : ''}`,
        changes: [...changes, ...problems.map((p) => ({ field: 'failed', to: p }))],
      },
    };
  }

  /*
   * Put an existing product on a channel that does not sell it yet, from what it already
   * says elsewhere: the live listing's title, description, box and pictures, the master
   * stock, the price it sells for. Only the example listing is chosen here.
   */
  if (action === 'product_publish') {
    const sku = String(form.get('sku') ?? '').trim();
    const channel = String(form.get('channel') ?? '');
    const draft = String(form.get('mode') ?? 'live') === 'draft';
    const n = (k) => Number(form.get(k));
    const dims = ['dimL', 'dimW', 'dimH'].every((k) => Number.isInteger(n(k)) && n(k) > 0) ? { l: n('dimL'), w: n('dimW'), h: n('dimH') } : null;
    // The publish form's own fields, checked before any channel is asked anything.
    const title = String(form.get('title') ?? '').replace(/\s+/g, ' ').trim();
    const description = String(form.get('description') ?? '').replace(/\r\n/g, '\n').trim();
    const rawPrice = String(form.get('price') ?? '').replace(/[^\d]/g, '');
    const price = rawPrice ? Number(rawPrice) : null;
    if (form.has('title') && (title.length < 3 || title.length > 255)) throw new Error('title must be 3-255 characters');
    if (description.length > 10000) throw new Error('deskripsi paling panjang 10.000 karakter');
    if (form.has('description') && description.length < 20) throw new Error('description must be at least 20 characters');
    if (price !== null && !(Number.isInteger(price) && price >= 100 && price <= 100_000_000)) throw new Error('price must be Rp100 - Rp100,000,000');
    const uploads = await imagesFrom(form);
    // A category chosen for this product, with its attributes checked against the list
    // the channel publishes for it - an unknown value or a missing required one is
    // refused here, before anything is created.
    const categoryId = String(form.get('category') ?? '').trim();
    if (categoryId && !/^\d{1,12}$/.test(categoryId)) throw new Error('invalid category');
    if (categoryId && !isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
    const attributes = categoryId
      ? attributesFromForm(channel, await categoryAttributes(channel, categoryId), (key) => form.getAll(key))
      : null;
    const out = await publishProduct(await readCatalog(), sku, channel, {
      templateId: String(form.get('template') ?? '').trim(), draft,
      dims, weightGram: Number.isInteger(n('weightGram')) && n('weightGram') > 0 ? n('weightGram') : null,
      title: title || null, description: description || null, price, uploads,
      categoryId: categoryId || null, attributes,
    });
    const back = await confirmPublished(channel, out.id, { draft });
    settleCatalog();
    console.log(`dashboard: product_publish ${sku} -> ${channel} ${out.id} ${back.status}${back.error ? ` - ${back.error}` : ''}`);
    return {
      view: 'products', back: `?view=products&sku=${encodeURIComponent(sku)}`,
      ...(back.status === 'ok' ? {} : { kind: 'error' }),
      message: back.status !== 'ok' ? `${sku} not yet confirmed on ${LISTING_CHANNELS[channel].label}: ${back.error}` : `${sku} published${draft ? ' as a draft' : ''} on ${LISTING_CHANNELS[channel].label}${out.warnings?.length ? ` - notes: ${out.warnings.join('; ')}` : ''}`,
      celebrate: back.status === 'ok' ? 'Published' : null,
      audit: {
        menu: 'products', verb: 'add', target: sku,
        summary: `Published ${sku} to ${LISTING_CHANNELS[channel].label}${draft ? ' as a draft' : ''}`,
        changes: [{ field: LISTING_CHANNELS[channel].label, to: String(out.id) }, { field: 'price', to: out.price }, { field: 'stock', to: out.stock }],
      },
    };
  }

  /*
   * The same actions, for a selection. Each SKU is its own attempt: one that fails is
   * named in the answer and the rest still go. Capped at fifty a press, so a slip of the
   * thumb cannot spend a channel's hourly quota.
   */
  if (action.startsWith('bulk_')) {
    const skus = [...new Set(form.getAll('sku').map((v) => String(v).trim()).filter(Boolean))];
    if (skus.length === 0) throw new Error('no products selected yet');
    if (skus.length > 50) throw new Error('at most 50 products per submit');
    for (const sku of skus) if (!findProduct(sku)) throw new Error(`${sku} is not in the master`);
    const results = [];
    let summary = '';

    if (action === 'bulk_stock') {
      const qty = Number(form.get('qty'));
      if (!Number.isInteger(qty) || qty < 0) throw new Error('master stock must be a whole number >= 0');
      await updateDoc(LEDGER_PATHNAME, (doc) => {
        let ledger = doc ?? emptyLedger();
        for (const sku of skus) ledger = setSku(ledger, sku, { qty, needs_review: false, source: `manual:${user.email}` });
        return ledger;
      }, emptyLedger());
      invalidate('ledger');
      const channels = await followAndConfirm();
      for (const sku of skus) results.push({ sku, ok: channels.ok, error: channels.ok ? '' : channels.text });
      summary = `master stock ${qty}`;
    } else if (action === 'bulk_remove') {
      for (const sku of skus) {
        try { await setMasterRemoved(sku, true); results.push({ sku, ok: true }); }
        catch (error) { results.push({ sku, ok: false, error: error.message }); }
      }
      summary = 'removed from the list';
    } else {
      const catalog = await readCatalog();
      if (action === 'bulk_price') {
        const price = Number(form.get('price'));
        if (!Number.isInteger(price) || price < 100) throw new Error('minimum price is Rp100, whole number');
        const picked = form.getAll('channel').map(String).filter((c) => Object.hasOwn(LISTING_CHANNELS, c) && isManaged(c));
        if (picked.length === 0) throw new Error(form.getAll('channel').some((c) => String(c) === 'shopify') ? UNMANAGED_MESSAGE : 'select at least one channel');
        const sent = [];
        for (const sku of skus) {
          const rows = await applyPrice({ catalog, sku, price, channels: picked }).catch((error) => [{ sku, status: 'failed', error: error.message }]);
          sent.push(...rows.map((x) => ({ ...x, field: 'price' })));
        }
        // One catalogue read answers for every product in the batch.
        const seenBack = await confirmCatalog(sent);
        for (const sku of skus) {
          const r = seenBack.filter((x) => x.sku === sku);
          const failed = r.filter((x) => x.status !== 'ok');
          results.push({ sku, ok: failed.length === 0 && r.length > 0, error: failed[0]?.error ?? (r.length ? '' : 'not live on the selected channel') });
        }
        summary = `price Rp${price.toLocaleString('id-ID')}`;
      } else if (action === 'bulk_active') {
        const channel = String(form.get('channel') ?? '');
        const active = String(form.get('active') ?? '') === '1';
        if (!Object.hasOwn(LISTING_CHANNELS, channel)) throw new Error('invalid channel');
        if (!isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
        for (const sku of skus) {
          const entry = catalog.skus.find((e) => e.sku === sku);
          const rows = active
            ? ((entry?.[channel]?.rows?.length ? [] : (entry?.[`${channel}_ignored`] ?? entry?.[channel]?.ignored ?? []).filter((r) => r.status !== 'DELETED')))
            : entry?.[channel]?.rows ?? [];
          if (rows.length === 0) { results.push({ sku, ok: false, error: active ? 'no inactive listing' : 'not live' }); continue; }
          try {
            const seen = new Set();
            for (const row of rows) {
              const ref = refOf(channel, row);
              const key = channel === 'shopee' ? ref?.itemId : ref?.productId;
              if (!ref || seen.has(key)) continue;
              seen.add(key);
              await LISTING_CHANNELS[channel].setActive(ref, active);
              const back = await confirmListing(channel, ref, { active });
              if (back.status !== 'ok') throw new Error(back.error);
            }
            results.push({ sku, ok: true });
          } catch (error) { results.push({ sku, ok: false, error: error.message }); }
        }
        summary = `${active ? 'activated' : 'deactivated'} on ${LISTING_CHANNELS[channel].label}`;
      } else if (action === 'bulk_publish') {
        const channel = String(form.get('channel') ?? '');
        const draft = String(form.get('mode') ?? 'live') === 'draft';
        if (!Object.hasOwn(CREATORS, channel)) throw new Error('invalid channel');
        if (!isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
        for (const sku of skus) {
          try {
            const out = await publishProduct(catalog, sku, channel, { templateId: null, draft });
            const back = await confirmPublished(channel, out.id, { draft });
            results.push({ sku, ok: back.status === 'ok', error: back.error ?? '' });
          } catch (error) { results.push({ sku, ok: false, error: error.message }); }
        }
        summary = `published${draft ? ' as a draft' : ''} on ${LISTING_CHANNELS[channel].label}`;
      } else {
        throw new Error('unknown action');
      }
    }
    invalidate('catalog');
    const ok = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    console.log(`dashboard: ${action} ${skus.length} sku - ${ok.length} ok, ${failed.length} gagal`);
    return {
      view: 'products',
      kind: failed.length ? 'error' : 'ok',
      message: `${ok.length} products ${summary}${failed.length ? `; ${failed.length} failed: ${failed.slice(0, 3).map((f) => `${f.sku} (${f.error})`).join(', ')}${failed.length > 3 ? ', …' : ''}` : ''}`,
      audit: {
        menu: 'products', verb: 'edit', target: `${skus.length} products`, status: failed.length ? 'failed' : 'ok',
        summary: `Aksi massal: ${skus.length} produk ${summary}`,
        changes: results.map((r) => ({ field: r.sku, to: r.ok ? 'ok' : 'failed', note: r.error ?? '' })),
      },
    };
  }

  if (action === 'product_create') {
    const { sku, entry } = cleanProduct({
      sku: form.get('sku'), name: form.get('name'), variant: form.get('variant'), category: form.get('category'),
      family: form.get('family'), aliases: form.get('aliases'), gift: form.get('gift') === '1',
      components: form.getAll('part_sku').map((partSku, i) => ({ sku: partSku, qty: form.getAll('part_qty')[i] })),
    }, { isNew: true });
    const picked = form.getAll('channel').map(String).filter((c) => Object.hasOwn(CREATORS, c) && isManaged(c));
    if (picked.length === 0 && form.getAll('channel').some((c) => String(c) === 'shopify')) throw new Error(UNMANAGED_MESSAGE);
    const draft = String(form.get('mode') ?? 'live') === 'draft';

    const input = {
      sku,
      title: String(form.get('title') ?? '').trim(),
      description: String(form.get('description') ?? '').replace(/\r\n/g, '\n').trim(),
      price: Number(form.get('price')),
      stock: Number(form.get('stock')),
      weightGram: Number(form.get('weightGram')),
      dims: { l: Number(form.get('dimL')), w: Number(form.get('dimW')), h: Number(form.get('dimH')) },
    };
    const files = form.getAll('images').filter((f) => f && typeof f === 'object' && f.size > 0);
    // A duplicate may reuse the pictures of the product it was copied from.
    const photosFrom = String(form.get('photos_from') ?? '').trim();
    let borrowed = [];
    if (files.length === 0 && photosFrom && picked.length > 0) {
      const source = await listingContent(await readCatalog(), photosFrom);
      borrowed = await downloadImages(source?.data?.images ?? []);
    }
    if (picked.length > 0) {
      if (input.title.length < 5 || input.title.length > 255) throw new Error('listing title must be 5-255 characters');
      if (input.description.length < 20) throw new Error('description must be at least 20 characters');
      if (!Number.isInteger(input.price) || input.price < 100) throw new Error('minimum price is Rp100, whole number');
      if (!Number.isInteger(input.stock) || input.stock < 1 || input.stock > 99999) throw new Error('initial stock must be 1-99,999');
      if (!Number.isInteger(input.weightGram) || input.weightGram < 1) throw new Error('weight is required (grams)');
      if (picked.some((c) => c !== 'shopify') && !['l', 'w', 'h'].every((k) => Number.isInteger(input.dims[k]) && input.dims[k] > 0)) {
        throw new Error('package dimensions are required for Tokopedia/TikTok and Shopee');
      }
      if (files.length + borrowed.length < 1) throw new Error('at least 1 photo');
      if (files.length > 9) throw new Error('at most 9 photos');
    }
    const images = files.length ? await imagesFrom(form) : borrowed;

    const results = [];
    for (const channel of picked) {
      const templateId = channel === 'shopify' ? null : String(form.get(`template_${channel}`) ?? '').trim();
      if (channel !== 'shopify' && !/^\d+$/.test(templateId)) { results.push({ channel, status: 'failed', error: 'select an example listing' }); continue; }
      try {
        const out = await CREATORS[channel](input, images, { templateId, draft });
        results.push({ channel, ...await confirmPublished(channel, out.id, { draft }), id: out.id, warnings: out.warnings });
      } catch (error) {
        results.push({ channel, status: 'failed', error: error.message });
      }
    }
    const ok = results.filter((r) => r.status === 'ok');
    const failed = results.filter((r) => r.status !== 'ok');
    // An unconfirmed listing may well exist, so its master entry is still kept.
    if (picked.length > 0 && results.every((r) => r.status === 'failed')) {
      throw new Error(`no listing was created -  ${failed.map((r) => `${LISTING_CHANNELS[r.channel].label}: ${r.error}`).join(' · ')}`);
    }

    await saveMasterProduct({ sku, entry });
    // The opening stock is the master figure from the start, so the stock follower writes
    // it rather than seeding from whichever channel read lowest.
    if (picked.length > 0) {
      await updateDoc(LEDGER_PATHNAME, (current) => setSku(current ?? emptyLedger(), sku, { qty: input.stock, needs_review: false, source: `baru:${user.email}` }), emptyLedger());
      invalidate('ledger');
    }
    invalidate('catalog');
    // Into Jurnal at once, so its first invoice finds it. Not fatal: an invoice that meets
    // a missing product creates it itself (postInvoiceCreatingProducts).
    const jurnal = await productIntoJurnal(sku);
    const label = (c) => LISTING_CHANNELS[c].label;
    console.log(`dashboard: product_create ${sku} [${picked.join(',')}] ${ok.length} ok, ${failed.length} gagal; jurnal ${jurnal}`);
    return {
      view: 'products',
      back: `?view=products&sku=${encodeURIComponent(sku)}`,
      kind: failed.length ? 'error' : 'ok',
      message: `${picked.length === 0
        ? `${sku} added to the master`
        : `${ok.length ? `${sku} created${draft ? ' as a draft' : ''} on ${ok.map((r) => label(r.channel)).join(', ')}` : `${sku} not yet confirmed on any channel`}${failed.length ? `; problems on ${failed.map((r) => `${label(r.channel)} (${r.error})`).join(', ')}` : ''}`}; Jurnal: ${jurnal}`,
      celebrate: failed.length ? null : 'Product created',
      audit: {
        menu: 'products', verb: 'add', target: sku,
        summary: `Created product ${sku} (${entry.name}${entry.variant ? ` ${entry.variant}` : ''})${picked.length ? ` on ${picked.map(label).join(', ')}${draft ? ' as a draft' : ''}` : ' in the master'}`,
        changes: [
          { field: 'name', to: entry.name }, { field: 'category', to: entry.category },
          ...(picked.length ? [{ field: 'price', to: input.price }, { field: 'initial stock', to: input.stock }] : []),
          ...results.map((r) => ({ field: label(r.channel), to: r.status === 'ok' ? String(r.id) : (r.id ? `not yet confirmed (${r.id})` : 'failed'), note: r.error ?? (r.warnings ?? []).join('; ') })),
        ],
      },
    };
  }

  /** The master's own facts about a product: name, grouping, aliases, bundle recipe. */
  if (action === 'product_master') {
    const sku = String(form.get('sku') ?? '').trim();
    const current = findProduct(sku);
    if (!current || current.sku !== sku) throw new Error(`${sku} is not in the master`);
    const { entry } = cleanProduct({
      sku, name: form.get('name'), variant: form.get('variant'), category: form.get('category'),
      family: form.get('family'), aliases: form.get('aliases'), gift: form.get('gift') === '1',
      components: form.getAll('part_sku').map((partSku, i) => ({ sku: partSku, qty: form.getAll('part_qty')[i] })),
    }, { isNew: false });
    await saveMasterProduct({ sku, entry });
    invalidate('catalog');
    const changes = ['name', 'variant', 'category', 'family', 'aliases', 'components', 'gift']
      .filter((k) => JSON.stringify(current[k] ?? null) !== JSON.stringify(entry[k] ?? null))
      .map((k) => ({ field: k, from: JSON.stringify(current[k] ?? null), to: JSON.stringify(entry[k] ?? null) }));
    return {
      view: 'products', back: `?view=products&sku=${encodeURIComponent(sku)}`,
      message: changes.length ? `Master data ${sku} saved` : `Master data ${sku} unchanged`,
      audit: { menu: 'products', verb: 'edit', target: sku, summary: `Changed master data ${sku}`, changes },
    };
  }

  /** Out of the catalogue the screens offer, or back into it. Never deleted. */
  if (action === 'product_remove') {
    const sku = String(form.get('sku') ?? '').trim();
    const removed = String(form.get('removed') ?? '1') === '1';
    await setMasterRemoved(sku, removed);
    invalidate('catalog');
    return {
      view: 'products', back: removed ? '?view=products' : `?view=products&sku=${encodeURIComponent(sku)}`,
      message: removed ? `${sku} removed from the product list (can be restored)` : `${sku} restored to the product list`,
      audit: { menu: 'products', verb: 'edit', target: sku, summary: `${removed ? 'Removed' : 'Restored'} ${sku} ${removed ? 'from' : 'to'} the master product list` },
    };
  }

  if (action === 'reviews_sync') {
    // The same two readers the nightly job runs, in quick mode: each walks newest-first
    // and stops at the first review it already holds, so a fresh pull is a few requests.
    const outcomes = {};
    for (const [channel, run] of [['tokopedia', syncTokopediaReviews], ['shopee', syncShopeeReviews]]) {
      try {
        outcomes[channel] = await run({ quick: true, prefetch: true });
      } catch (error) {
        outcomes[channel] = { error: error.message };
      }
    }
    invalidate('reviews');
    // Both readers hand back the new reviews themselves, not a count.
    const newOf = (r) => (Array.isArray(r.added) ? r.added.length : Number(r.added) || 0);
    const said = Object.entries(outcomes).map(([channel, r]) => (r.error
      ? `${REVIEW_CHANNELS[channel].label} failed (${r.error})`
      : `${REVIEW_CHANNELS[channel].label} +${newOf(r)} new`)).join(', ');
    const failed = Object.values(outcomes).filter((r) => r.error).length;
    const added = Object.values(outcomes).reduce((n, r) => n + (r.error ? 0 : newOf(r)), 0);
    if (failed === 2) throw new Error(said);
    return {
      view: 'reviews',
      message: `Reviews updated: ${said}`,
      kind: failed ? 'error' : 'ok',
      audit: {
        menu: 'reviews', verb: 'sync', target: 'Tokopedia + Shopee',
        summary: `Fetched new reviews: ${said}`,
        changes: Object.entries(outcomes).map(([channel, r]) => ({ field: REVIEW_CHANNELS[channel].label, to: r.error ? `failed: ${r.error}` : `${r.total ?? 0} stored, ${newOf(r)} new` })),
      },
      ...(added > 0 ? { celebrate: `${added} new reviews` } : {}),
    };
  }

  if (action === 'mekari_sync') {
    if (!isMekariConfigured()) throw new Error('Mekari credentials are not filled in');
    if (process.env.MEKARI_SYNC_LIVE !== '1') {
      throw new Error('sync is still locked - set MEKARI_SYNC_LIVE=1 first');
    }

    // Orders are re-read rather than trusted from the form: the page only ever carries a
    // count, so nothing a browser sends can decide what gets booked.
    const range = resolveRange({ preset: '7d' });
    // Read live rather than from the database, even though the database is usually ahead
    // of nothing at all: this writes to the books, and the one place worth paying full
    // price for the freshest possible answer is the one where being a minute stale posts
    // a wrong number. The read is kept afterwards so it is not wasted.
    const live = await collectOrders({ range, tracking: false });
    const { orders } = live;
    await rememberOrders(live, range);
    const accounts = await postingAccounts();

    const ledgerNow = await loadSyncLedger();
    await ensureReady({ dryRun: false, readyAt: ledgerNow.ready_at ?? null });
    // Sized to Jurnal's quota, like the sweep; whatever does not fit is picked up by the
    // next scheduled sweep, and the message says so rather than implying it was all sent.
    const result = await runSync({ orders, accounts, dryRun: false, limit: 15, deadlineMs: 80_000 });
    invalidate('jurnal');

    if (result.skipped) return { view: 'jurnal', message: 'Another sync is already running' };
    const failed = result.results.filter((r) => r.status === 'failed' || r.status === 'mismatch');
    await notifySyncFailures({ source: 'tombol Kirim di dashboard', results: result.results });
    console.log(`dashboard: mekari_sync ${result.created} created, ${result.exists} existing, ${result.failed} failed, ${result.deferred} deferred`);
    // `remaining` already counts the deferred ones: it is the backlog minus what this run
    // actually got into the ledger, so adding them again told the operator twice as many
    // sales were still waiting as there were.
    const later = result.remaining;
    return {
      view: 'jurnal',
      ...(failed.length ? { kind: 'error' } : {}),
      message: failed.length === 0
        ? `${result.created} invoices created in Jurnal${result.exists ? `, ${result.exists} already there` : ''}` +
          (result.voided ? `, ${result.voided} cancelled and deleted` : '') +
          (result.returned ? `, ${result.returned} refunds recorded as sales returns` : '') +
          (later > 0 ? `, the remaining ${later} will go out in the next automatic sweep` : '')
        : `${result.created} succeeded, ${failed.length} had problems -  ${failed[0].customId}: ${failed[0].error}`,
      audit: {
        menu: 'jurnal', verb: 'sync', target: `${result.created} invoices`,
        summary: `Sent sales to Jurnal: ${result.created} invoices created, ${result.exists ?? 0} already there, ${failed.length} with problems${later > 0 ? `, ${later} waiting for the sweep` : ''}`,
        changes: result.results.filter((r) => r.status !== 'exists').map((r) => ({ field: r.customId ?? r.id ?? '?', to: r.status, note: r.error ?? '' })),
      },
    };
  }

  if (action === 'manual_invoice' && String(form.get('source') ?? '').toUpperCase() === 'RS') {
    /*
     * A resend. It never reaches Mekari Jurnal at all, by decision.
     *
     * Not a sale: the customer paid once, on the order this is attached to, and that
     * invoice already records it. Not a correction either - that invoice says exactly what
     * was ordered and exactly what was paid; the mistake happened in the warehouse, where
     * no document was looking. So the books have nothing to change, and a resend that
     * wrote to them would only be adding a document that says nothing.
     *
     * What it is, is a parcel. It gets a label, it goes out, and it is counted at zero so
     * a month of mistakes never looks like a month of trade.
     */
    const fragment = String(form.get('resendFor') ?? '').trim();
    // The picker fills this in when an order was chosen from the list, which makes the
    // lookup exact. Typed by hand it is empty, and then the fragment is searched - a
    // resend must still be enterable by somebody who only has the number on a slip.
    const pickedChannel = String(form.get('resendChannel') ?? '').trim();
    const matches = pickedChannel
      ? await ordersByIds([{ channel: pickedChannel, id: fragment }]).catch(() => [])
      : await ordersMatchingId(fragment).catch(() => []);
    const exact = matches.filter((o) => String(o.id).toLowerCase() === fragment.toLowerCase());
    const found = exact.length > 0 ? exact : matches;
    if (found.length === 0) throw new Error(`order "${fragment}" not found - check the order ID`);
    // Two orders sharing an id across channels is possible and rare; guessing which one a
    // mistake belongs to is not something to do silently.
    if (found.length > 1) {
      throw new Error(`"${fragment}" matches ${found.length} orders (${found.map((o) => `${o.channel} ${o.id}`).join(', ')}) - enter the full order ID`);
    }
    const wrongOrder = found[0];

    const order = buildResend({
      source: 'RS',
      code: form.get('code'),
      date: form.get('date'),
      note: form.get('note'),
      addedBy: user.name || user.email,
      buyer: form.get('buyer') || wrongOrder.buyer,
      buyerPhone: form.get('buyerPhone') || wrongOrder.buyerPhone,
      buyerEmail: form.get('buyerEmail') || wrongOrder.buyerEmail,
      shipTo: form.get('shipTo') || wrongOrder.shipTo,
      carrier: form.get('carrier'),
      resendFor: { channel: wrongOrder.channel, id: wrongOrder.id },
      lines: form.getAll('sku').map((sku, index) => ({ sku, qty: Number(form.getAll('qty')[index]) })),
      wrongLines: form.getAll('wsku').map((sku, index) => ({
        sku,
        qty: Number(form.getAll('wqty')[index]),
        unitPrice: Number(form.getAll('wunitPrice')[index]),
      })),
    });

    const existing = await ordersByIds([{ channel: 'manual', id: order.id }]).catch(() => []);
    if (existing.length > 0) {
      throw new Error(`code ${order.id} is already used by another transaction; open the form again for a new code`);
    }

    const saved = await saveOrders([order], { source: 'resend' });
    if (saved.rejected.length > 0) throw new Error(`the order list rejected ${order.id}: ${saved.rejected[0].error}`);

    invalidate('orders');
    const value = order.finance.wrongGoods.value;
    console.log(`dashboard: resend ${order.id} for ${wrongOrder.channel}/${wrongOrder.id} - goods lost ${value}`);
    return {
      view: 'orders',
      message: `${order.id} created for ${wrongOrder.id} - ready to pack and print its label`,
      // Lands on the stock swap rather than the confetti: the job is not done until the
      // shelf says what really left.
      back: `?view=orders&swap=${encodeURIComponent(order.id)}`,
      audit: {
        menu: 'orders', verb: 'add', target: `manual ${order.id}`,
        summary: `Resend ${order.id} for ${wrongOrder.channel} ${wrongOrder.id} - lost goods worth Rp${value.toLocaleString('id-ID')}`,
        changes: [
          { field: 'wrongly shipped order', to: `${wrongOrder.channel} ${wrongOrder.id}` },
          ...order.finance.wrongGoods.lines.map((l) => ({ field: `lost ${l.sku}`, to: `${l.qty} × Rp${l.unitPrice.toLocaleString('id-ID')}` })),
          ...order.finance.lines.map((l) => ({ field: `resent ${l.sku}`, to: String(l.qty) })),
        ],
      },
    };
  }

  if (action === 'manual_invoice') {
    if (!isMekariConfigured()) throw new Error('Mekari credentials are not filled in');

    // Rebuilt from the submitted fields and checked from scratch. The running total the
    // browser showed is a courtesy; nothing it sent is trusted as arithmetic.
    const lines = form.getAll('sku').map((sku, index) => ({
      sku,
      qty: Number(form.getAll('qty')[index]),
      unitPrice: Number(form.getAll('unitPrice')[index]),
      unitDiscount: Number(form.getAll('unitDiscount')[index]),
      // Whether that number meant rupiah or percent. The server does the arithmetic.
      discountMode: form.getAll('discountMode')[index],
    }));

    // The memo Jurnal shows ends with who typed the sale in: the invoice then carries its
    // own provenance, and finance does not have to come back here to ask.
    const order = buildManualOrder({
      store: await consigneeFrom(form, form.get('source')),
      source: form.get('source'),
      code: form.get('code'),
      date: form.get('date'),
      note: form.get('note'),
      addedBy: user.name || user.email,
      shipping: form.get('shipping'),
      // Who the parcel goes to and how, which is not always who the invoice bills.
      buyer: form.get('buyer'),
      buyerPhone: form.get('buyerPhone'),
      buyerEmail: form.get('buyerEmail'),
      shipTo: form.get('shipTo'),
      carrier: form.get('carrier'),
      lines,
    });

    // The code must not already be booked. The ledger is read fresh, not from the cache,
    // because the case this guards against is a double submit seconds apart - and the
    // idempotency key in Jurnal is the last line behind this one, not the first.
    const ledger = await loadSyncLedger().catch(() => ({ orders: {} }));
    if (manualCodes(ledger).includes(order.id)) {
      throw new Error(`code ${order.id} is already used by another transaction; open the form again for a new code`);
    }

    // One saved while Jurnal was out is in the orders table and not yet in the ledger.
    if (isSupabaseConfigured()) {
      const existing = await ordersByIds([{ channel: 'manual', id: order.id }]).catch(() => []);
      if (existing.length > 0) {
        throw new Error(`code ${order.id} is already used by another transaction; open the form again for a new code`);
      }
    }

    // A typed-in sale is never auto-paid, so the chart only matters for the shape of the
    // payload - but it is read all the same, so manual and marketplace go through one path.
    // Unreadable because Jurnal is out, nothing is sent at all: a contact created without
    // its receivable keeps the wrong one for good.
    let outage = null;
    const accounts = await postingAccounts({ deadlineAt: Date.now() + MANUAL_POST_MS }).catch((error) => {
      if (!isOutage(error)) throw error;
      outage = error.message;
      return null;
    });
    const built = buildInvoice({ order, accounts });
    verifyInvoice(built, built.expectedTotal);

    // A disagreement between what the operator saw and what is about to be booked is a
    // stop, not a rounding note - they approved a number, and that is the number.
    const claimed = Number(form.get('total'));
    if (Number.isFinite(claimed) && claimed !== built.expectedTotal) {
      throw new Error(`the total on screen (${claimed}) does not match the recalculated total (${built.expectedTotal})`);
    }

    if (process.env.MEKARI_SYNC_LIVE !== '1') {
      throw new Error(`${order.id} is valid at ${built.expectedTotal}, but MEKARI_SYNC_LIVE is not set`);
    }

    const customId = customIdFor(order);
    const result = outage
      ? { customId, status: 'queued', error: outage }
      : await postManual({ order, accounts, dryRun: false, deadlineMs: MANUAL_POST_MS });
    if (result.status === 'failed') {
      await notifySyncFailures({ source: 'transaksi manual', results: [result] });
      throw new Error(`${order.id}: ${result.error}`);
    }
    const queued = result.status === 'queued';
    if (queued && !isSupabaseConfigured()) throw new Error(`${order.id}: ${result.error}`);

    // The order list and the invoice printer both read the orders table, and nothing else
    // will ever put a typed-in sale there. The sale is in Jurnal either way - that is the
    // record - but a table that refused it is something the operator has to be told, not
    // a line in a log nobody reads. It is what "sudah tersimpan" but "tidak ada di daftar"
    // looks like from the counter.
    let listed = true;
    let listError = '';
    if (isSupabaseConfigured()) {
      try {
        const saved = await saveOrders([order], { source: 'manual' });
        if (saved.rejected.length > 0) {
          listed = false;
          listError = saved.rejected[0].error;
        }
        invalidate('orders:');
      } catch (error) {
        listed = false;
        listError = error.message;
      }
    }
    if (!listed) console.warn(`dashboard: manual_invoice ${order.id} tidak masuk tabel pesanan - ${listError}`);

    if (queued && !listed) {
      // In neither place. Nothing may go on as though it were saved, stock included.
      await forgetRetry(customId);
      throw new Error(`${order.id} was not saved: Jurnal had a problem and the order list rejected it (${listError})`);
    }
    if (queued) {
      // The sale is safe in the table by now, so a book that cannot be written is logged
      // rather than thrown: the sweep still finds anything from the last seven days.
      await queueForRetry(customId, order, result.error)
        .catch((error) => console.warn(`dashboard: manual_invoice ${order.id} tidak masuk antrean - ${error.message}`));
    }
    invalidate('jurnal');
    console.log(`dashboard: manual_invoice ${order.id} -> ${result.status}${queued ? ` (${String(result.error).slice(0, 160)})` : ''}`);
    // A sale typed in here is goods off the same shelf as a marketplace order, so it comes
    // off every channel the same way. Not awaited: the operator is waiting for the page.
    void followAfterOrder(order);
    void warehouseAfterOrder(order);

    const outcome = manualOutcome({
      status: result.status, error: result.error, id: order.id,
      total: built.expectedTotal, listed, listError,
    });

    return {
      view: 'orders',
      kind: outcome.kind,
      message: outcome.message,
      // A sale typed in by hand is the one write on this dashboard that is entirely the
      // operator's own work, so a clean one gets the one moment of celebration.
      celebrate: outcome.celebrate ?? null,
      audit: {
        menu: 'jurnal', verb: 'add', target: order.id,
        // The trail says the same thing the screen says. A mismatch logged as "ok" is how
        // an invoice holding the wrong number stops being anybody's problem.
        status: outcome.kind === 'error' ? 'failed' : 'ok',
        ...(outcome.kind === 'error' ? { error: outcome.message } : {}),
        summary: `Added manual transaction ${order.id} (${order.source}) for ${order.customer} worth Rp${built.expectedTotal.toLocaleString('id-ID')}${
          result.status === 'created' && listed ? '' : ` — ${outcome.message}`}`,
        changes: [
          { field: 'customer', to: order.customer },
          ...(order.buyer ? [{ field: 'recipient', to: order.buyer }] : []),
          ...(order.buyerPhone ? [{ field: 'phone', to: order.buyerPhone }] : []),
          ...(order.buyerEmail ? [{ field: 'email', to: order.buyerEmail }] : []),
          ...(order.shipTo ? [{ field: 'address', to: order.shipTo }] : []),
          ...(order.carrier ? [{ field: 'courier', to: order.carrier }] : []),
          { field: 'date', to: form.get('date') },
          { field: 'note', to: order.note },
          { field: 'shipping fee', to: order.finance.shipping },
          ...order.finance.lines.map((l) => ({
            field: l.sku,
            to: `${l.qty} × Rp${Number(l.unitPrice).toLocaleString('id-ID')}${l.unitDiscount
              ? ` − ${l.discountPercent !== undefined ? `${l.discountPercent}% (Rp${Number(l.unitDiscount).toLocaleString('id-ID')})` : `Rp${Number(l.unitDiscount).toLocaleString('id-ID')}`}`
              : ''}`,
          })),
          { field: 'total', to: built.expectedTotal },
        ],
      },
    };
  }

  /* ------------------------------------------------------------- users */

  if (action === 'user_invite') {
    const by = { id: user.id, email: user.email, name: user.name };
    const { user: invited, token } = await inviteUser({ email: form.get('email'), name: form.get('name'), role: form.get('role'), by });
    const audit = {
      menu: 'users', verb: 'invite', target: invited.email,
      summary: `Invited ${invited.name} (${invited.email}) as ${ROLES[invited.role].label}`,
      changes: [{ field: 'name', to: invited.name }, { field: 'email', to: invited.email }, { field: 'role', to: ROLES[invited.role].label }, { field: 'status', to: STATUS.invited }],
    };
    try {
      await deliverInvitation({ user: invited, token, by });
    } catch (error) {
      console.error(`dashboard: undangan ${invited.email} dibuat tapi email gagal: ${error.message}`);
      return {
        view: 'users', kind: 'error',
        message: `${invited.name} was recorded, but the email failed to send (${error.message}). Fix SMTP, then press "Resend".`,
        audit: { ...audit, summary: `${audit.summary} - email failed to send`, changes: [...audit.changes, { field: 'invitation email', to: 'failed', note: error.message }] },
      };
    }
    console.log(`dashboard: invited ${invited.email} as ${invited.role}`);
    return { view: 'users', message: `Invitation sent to ${invited.email}`, audit };
  }

  if (action === 'user_resend') {
    const by = { id: user.id, email: user.email, name: user.name };
    const { user: invited, token } = await renewInvite(String(form.get('id') ?? ''), by);
    await deliverInvitation({ user: invited, token, by });
    console.log(`dashboard: re-invited ${invited.email}`);
    return {
      view: 'users', message: `New invitation sent to ${invited.email}`,
      audit: { menu: 'users', verb: 'send', target: invited.email, summary: `Resent invitation to ${invited.name} (${invited.email})`, changes: [{ field: 'invitation link', to: 'renewed, valid for 72 hours' }] },
    };
  }

  if (action === 'user_role') {
    const id = String(form.get('id') ?? '');
    if (id === user.id) throw new Error('you cannot change your own role');
    const { before, after } = await updateUser(id, { role: String(form.get('role') ?? '') });
    if (before.role === after.role) return { view: 'users', message: `${after.name}'s role is unchanged` };
    return {
      view: 'users', message: `${after.name} is now ${ROLES[after.role].label}`,
      audit: { menu: 'users', verb: 'edit', target: after.email, summary: `Changed ${after.name}'s role from ${ROLES[before.role].label} to ${ROLES[after.role].label}`, changes: [{ field: 'role', from: ROLES[before.role].label, to: ROLES[after.role].label }] },
    };
  }

  if (action === 'user_status') {
    const id = String(form.get('id') ?? '');
    if (id === user.id) throw new Error('you cannot change your own status');
    const status = String(form.get('status') ?? '');
    const { before, after } = await updateUser(id, { status });
    const verb = after.status === 'disabled' ? 'delete' : 'edit';
    return {
      view: 'users', message: after.status === 'disabled' ? `${after.name} deactivated; their session has ended` : `${after.name} is active again`,
      audit: { menu: 'users', verb, target: after.email, summary: `${after.status === 'disabled' ? 'Deactivated' : 'Reactivated'} ${after.name} (${after.email})`, changes: [{ field: 'status', from: STATUS[before.status], to: STATUS[after.status] }] },
    };
  }

  if (action === 'user_delete') {
    const id = String(form.get('id') ?? '');
    if (id === user.id) throw new Error('you cannot delete yourself');
    const removed = await removeUser(id);
    return {
      view: 'users', message: `${removed.name} deleted`,
      audit: { menu: 'users', verb: 'delete', target: removed.email, summary: `Deleted user ${removed.name} (${removed.email}, ${ROLES[removed.role]?.label ?? removed.role})`, changes: [{ field: 'status', from: STATUS[removed.status] ?? removed.status, to: 'deleted' }] },
    };
  }

  throw new Error(`unknown action: ${action}`);
}

/** A failed action still tells the story: who tried what, and why it was refused. */
const failureTarget = (form) =>
  ['sku', 'order', 'code', 'email', 'id'].map((k) => form.get(k)).find((v) => v && String(v).trim()) ?? '';

export default async function handler(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const send = (status, html, headers = {}) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    // Pages prefetch the menu link under the pointer (rules in src/assets.js).
    if (String(res.getHeader('Content-Type')).startsWith('text/html')) res.setHeader('Speculation-Rules', speculationRulesHeader());
    sendBody(req, res, html);
  };
  const redirect = (location, headers = {}) => {
    res.statusCode = 303;
    res.setHeader('Location', location);
    res.setHeader('Cache-Control', 'no-store');
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
    res.end();
  };

  if (!isConfigured()) {
    console.error('dashboard: DASHBOARD_EMAIL / DASHBOARD_PASSWORD / DASHBOARD_TOKEN missing');
    send(500, dashboardError('Dashboard not configured', 'Login credentials are not set, so this page refuses to serve order data.'));
    return;
  }

  // resolveRange validates every input and falls back rather than throwing, so a
  // hand-edited URL still renders a dashboard instead of an error page.
  const range = resolveRange({
    preset: url.searchParams.get('preset') ?? undefined,
    from: url.searchParams.get('from') ?? undefined,
    to: url.searchParams.get('to') ?? undefined,
  });
  const here = safeRedirect(PATH, range);

  const ip = callerIp(req);
  const cookies = parseCookies(req.headers.cookie);
  const session = cookies[COOKIE_NAME];

  if (url.searchParams.has('logout')) {
    const leaving = await authenticate(session);
    if (leaving) await recordActivity({ actor: leaving, ip, menu: 'auth', action: 'logout', verb: 'logout', summary: `${leaving.name} keluar` });
    redirect(PATH, { 'Set-Cookie': clearedCookie() });
    return;
  }

  // Who is asking. Null on every path that is not signed in, including a cookie whose
  // user has since been disabled or deleted.
  let user = await authenticate(session);

  // An authenticated POST is a write action, not a login attempt.
  if (req.method === 'POST' && user) {
    let form;
    try {
      // Sixty-four kilobytes, not four. A selection travels as one `order` field per
      // parcel at roughly thirty bytes each, and the pickup step adds a slot field
      // beside it - four kilobytes ran out at around a hundred parcels, and ran out as
      // "Data formulir terlalu besar" rather than as anything an operator could act on.
      // Product pictures arrive as multipart and get forty megabytes: nine pictures at the
      // channels' own limits. nginx carries the same cap (deploy/nginx-api.conf).
      form = await readFormBody(req, 64 * 1024, { multipartLimitBytes: 40 * 1024 * 1024 });
    } catch {
      send(400, dashboardError('Invalid request', 'Form data is too large.'));
      return;
    }

    if (!csrfValid(session, form.get('csrf'))) {
      console.warn('dashboard: rejected write with a bad CSRF token');
      send(403, dashboardError('Request rejected', 'The form token does not match. Reload the page and try again.'));
      return;
    }

    const action = String(form.get('action') ?? '');
    try {
      const outcome = await handleWrite(form, ip, user, csrfToken(session));
      // A step that only asks a question renders rather than redirects, and writes
      // nothing to the log: nothing has happened yet.
      if (outcome.html) {
        send(200, outcome.html);
        return;
      }
      // `status: 'ok'` is the default, not the verdict: an outcome that knows it went
      // badly says so, and the trail agrees with the message the operator was shown.
      if (outcome.audit) await recordActivity({ actor: user, ip, action, status: 'ok', ...outcome.audit });
      redirect(afterWrite(outcome, form));
    } catch (error) {
      console.error(`dashboard: write failed - ${error.message}`);
      await recordActivity({
        actor: user, ip, action, status: 'failed', error: error.message,
        menu: ACTION_MENU[action] ?? (form.get('view') || 'products'), verb: 'edit', target: failureTarget(form),
        summary: `Action ${action || '?'} refused`,
      });
      redirect(afterWrite(
        { view: form.get('view') || ACTION_MENU[action] || 'products', kind: 'error', message: error.message },
        form,
      ));
    }
    return;
  }

  if (req.method === 'POST') {
    // A short password is only safe while guessing stays expensive, so the lockout is
    // checked before the credentials are even looked at.
    const attempts = await attemptState(ip);
    if (isLockedOut(attempts)) {
      const retryIn = attempts.lockedUntil - Math.floor(Date.now() / 1000);
      console.warn(`dashboard: login locked out for ${ip}`);
      send(429, renderLogin({ lockedFor: retryIn, redirectTo: here }), { 'Retry-After': String(retryIn) });
      return;
    }

    let form;
    try {
      form = await readFormBody(req);
    } catch {
      send(400, renderLogin({ failed: true, redirectTo: here }));
      return;
    }

    const email = form.get('email') ?? '';
    const account = await login(email, form.get('password'));
    if (!account) {
      const next = await recordFailure(ip);
      const remaining = Math.max(0, 5 - next.count);
      console.warn(`dashboard: failed login (${remaining} attempts left before lockout)`);
      send(401, renderLogin({
        failed: true,
        email,
        lockedFor: next.lockedUntil ? next.lockedUntil - Math.floor(Date.now() / 1000) : 0,
        redirectTo: here,
      }));
      return;
    }

    await clearFailures(ip);
    await touchLogin(account.id);
    await recordActivity({ actor: account, ip, menu: 'auth', action: 'login', verb: 'login', summary: `${account.name} signed in` });
    redirect(here, { 'Set-Cookie': sessionCookie(issueSession(account)) });
    return;
  }

  // The long random token still works as a bookmark key; it is stronger than the
  // password and is exchanged for a session so it never lingers in the address bar.
  const urlKey = url.searchParams.get('key');
  if (urlKey !== null) {
    if (!tokenMatches(urlKey)) {
      send(401, renderLogin({ failed: true, redirectTo: here }));
      return;
    }
    redirect(here, { 'Set-Cookie': sessionCookie(issueSession()) });
    return;
  }

  if (!user) {
    send(401, renderLogin({ redirectTo: here }));
    return;
  }

  // The reload button carries ?retry=<timestamp>; honour it by dropping the cached copy
  // so the click actually reaches the marketplace instead of replaying the same failure.
  if (url.searchParams.has('retry')) invalidate();

  const requestedView = url.searchParams.get('view') ?? 'orders';
  // The printer host: a bar that owns one person's Bluetooth printer, with the dashboard
  // in a frame beneath it, so moving between pages never drops the printer. Anyone
  // without a printer lands on the labels as before.
  if (requestedView === 'printer') {
    const printer = directPrinterFor(user);
    if (!printer) { redirect('?view=labels'); return; }
    const lab = PRINT_LAB_ROLES.has(user.role);
    // The compression test (src/print-lab.js): three copies of one made-up label, for the
    // owner and admins only. It reads nothing and writes nothing.
    if (url.searchParams.get('lab') === 'compress') {
      const json = (status, body) => send(status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (!lab) { json(403, { error: 'The printer test is for the owner and admins only.' }); return; }
      try { json(200, { steps: await compressionLab({ printer }) }); }
      catch (error) { json(500, { error: error.message }); }
      return;
    }
    send(200, directPrintHostPage({ printer, go: url.searchParams.get('go'), lab }));
    return;
  }
  // The stock tab was folded into products; old links and bookmarks still land somewhere useful.
  const view = Object.hasOwn(VALID_VIEWS, requestedView) ? requestedView : 'orders';
  // A role held to a few menus is sent to its own page rather than shown an error: the
  // brand link, an old bookmark and the bare address all land somewhere it may look.
  if (!canView(user, view)) {
    redirect(`?view=${homeView(user)}`);
    return;
  }
  // The stock tab carries how many cancelled or refunded orders still wait for the
  // warehouse to say whether the goods came back. Read from the copy the stock page
  // caches; a failed read shows no badge rather than failing the page.
  if (canView(user, 'stock')) {
    const waiting = await cached('warehouse', 15_000, () => loadWarehouse(), SWR)
      .then((w) => Object.keys(w?.refunds ?? {}).length)
      .catch(() => 0);
    if (waiting) user = { ...user, badges: { stock: waiting } };
  }
  // Page and page size come from the URL, and every page link is the current URL with
  // only those two changed - so filters, range and page survive reload and history.
  // Taken off before the links are built: the swap is one offer, not a filter to carry along.
  const swapFor = url.searchParams.get('swap');
  url.searchParams.delete('swap');
  const paging = parsePaging(url.searchParams);
  const baseQuery = withoutPaging(url.searchParams);

  const flash = url.searchParams.get('done')
    ? { kind: 'ok', text: url.searchParams.get('done'),
        celebrate: url.searchParams.get('yay') ? { title: url.searchParams.get('yay') } : null }
    : url.searchParams.get('error')
      ? { kind: 'error', text: url.searchParams.get('error') }
      : null;
  const csrf = csrfToken(session);

  try {
    if (view === 'users') {
      if (!can(user, 'users')) {
        send(403, dashboardError('Not authorised', 'Only admins and the owner can open the users page.'));
        return;
      }
      const users = await listUsers();
      console.log(`dashboard/users: ${users.length} pengguna`);
      send(200, renderUsers({
        users, me: user, smtpReady: isSmtpConfigured(), range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
      }));
      return;
    }

    if (view === 'agent') {
      // "Ambil harga" drops the cached storefront read, so the preview is treelogy.com now.
      if (url.searchParams.has('fresh')) forgetStorefront();
      const meta = await loadAgentConfig();
      const catalog = await loadCatalog({ config: async () => meta });
      console.log(`dashboard/agent: katalog ${catalog.status}, config ${meta.source}`);
      send(200, renderAgent({
        catalog, meta, endpoint: `${publicBaseUrl()}/api/catalog`, keyed: Boolean(process.env.CATALOG_API_KEY),
        today: catalog.today ?? witaToday(), user, csrf, flash, range, errors: {}, shopeeShop: null, generatedAt: Date.now(),
      }));
      return;
    }

    if (view === 'activity') {
      const filter = {
        actor: url.searchParams.get('actor') ?? '',
        menu: Object.hasOwn(MENUS, url.searchParams.get('menu') ?? '') ? url.searchParams.get('menu') : '',
        status: ['ok', 'failed'].includes(url.searchParams.get('status')) ? url.searchParams.get('status') : '',
        q: url.searchParams.get('q') ?? '',
      };
      // The people list comes from the unfiltered range, so picking one person does not
      // make everyone else vanish from the dropdown.
      const all = await readActivity({ from: range.from, to: range.to });
      const entries = filter.actor || filter.menu || filter.status || filter.q ? await readActivity({ from: range.from, to: range.to, ...filter }) : all;
      console.log(`dashboard/activity: ${entries.length} of ${all.length} entries for ${range.label}`);
      // A name clicked on the Pengguna tab lands here; whoever may manage users also sees
      // the account itself above the history. Nobody else gets more than the log showed.
      const profile = filter.actor && can(user, 'users')
        ? (await listUsers().catch(() => [])).find((u) => u.id === filter.actor) ?? null
        : null;
      send(200, renderActivity({
        entries, actors: actorsIn(all), filter, profile, paging, baseQuery, user,
        range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
      }));
      return;
    }

    // The Stok tab is the real warehouse now - item by item, migrated from the sheet.
    // It never reads or writes a marketplace; the master stock the channels follow is
    // edited on the products page.
    if (view === 'stock' && url.searchParams.get('tab') === 'consignment') {
      const warehouse = await cached('warehouse', 15_000, () => loadWarehouse(), SWR);
      const store = String(url.searchParams.get('store') ?? '').slice(0, 80);
      console.log(`dashboard/stock: consignment ${Object.keys(openConsign(warehouse).stores).length} toko`);
      send(200, renderConsignment({
        user, warehouse, store, kind: String(url.searchParams.get('kind') ?? '').slice(0, 10), range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
      }));
      return;
    }

    if (view === 'stock') {
      const warehouse = await cached('warehouse', 15_000, () => loadWarehouse(), SWR);
      // What the paid, unprinted orders have claimed: read off the live worklist every
      // time, never stored, so a cancel or an edit on any platform is reflected at once.
      const open = await outstandingOrders().catch(() => ({ orders: [] }));
      const reserve = reserveFor(warehouse, open.orders ?? []);
      const item = String(url.searchParams.get('item') ?? '').slice(0, 20);
      const kind = String(url.searchParams.get('kind') ?? '').slice(0, 10);
      console.log(`dashboard/stock: gudang ${Object.keys(warehouse.items ?? {}).length} barang, ${reserve.orders} pesanan menunggu`);
      send(200, renderWarehouse({
        user, warehouse, reserve, item, kind, range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
        stockExport: { today: businessToday(), first: FIRST_DAY, days: movementsByDay(warehouse) },
      }));
      return;
    }

    /*
     * The publish form asks for a category chosen from the product and that category's
     * attributes. Read-only marketplace calls, answered as JSON for the form to draw.
     */
    if (view === 'products' && url.searchParams.has('meta')) {
      const json = (status, body) => send(status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });
      const channel = String(url.searchParams.get('channel') ?? '');
      try {
        if (!isManaged(channel)) throw new Error(UNMANAGED_MESSAGE);
        if (url.searchParams.get('meta') === 'categories') {
          json(200, { categories: await suggestCategories(channel, String(url.searchParams.get('title') ?? '').slice(0, 255)) });
        } else if (url.searchParams.get('meta') === 'attributes') {
          const category = String(url.searchParams.get('category') ?? '');
          const schema = await categoryAttributes(channel, category);
          const template = String(url.searchParams.get('template') ?? '');
          // The example listing's own answers, where it was asked the same question.
          const fromTemplate = /^\d+$/.test(template) ? await templateAttributes(channel, template).catch(() => null) : null;
          const known = new Set(schema.map((a) => a.id));
          const prefill = { ...houseDefaults(schema), ...Object.fromEntries(Object.entries(fromTemplate?.values ?? {}).filter(([id]) => known.has(id))) };
          json(200, { attributes: schema, prefill });
        } else {
          json(400, { error: 'unknown meta' });
        }
      } catch (error) {
        console.warn(`dashboard/products meta: ${error.message}`);
        json(502, { error: error.message });
      }
      return;
    }

    if (view === 'products') {
      const [catalog, ledger] = await Promise.all([
        cached('catalog', CATALOG_TTL_MS, readCatalogSafely, SWR),
        cached('ledger', LEDGER_TTL_MS, () => loadLedger().catch(() => null), SWR),
      ]);
      // A plan built from a partial catalogue could zero live SKUs, so it is only
      // computed when both channels answered.
      const plan = ledger && Object.keys(catalog.errors ?? {}).length === 0
        ? planSync({ ledger, catalog })
        : null;
      console.log(`dashboard/products: ${catalog.skus.length} skus${catalog.stale ? ' (stale)' : ''}`);
      const selected = url.searchParams.get('sku') ?? null;
      send(200, renderProducts({ user,
        catalog, ledger, plan, errors: catalog.errors, range, shopeeShop: null,
        generatedAt: Date.now(), csrf, flash,
        selected,
        images: await imagesByKey(),
        listing: selected ? await listingContent(catalog, selected) : null,
        creating: url.searchParams.get('new') === '1',
        // Shopify is edited in Shopify; its tile links straight to the product there.
        shopifyAdmin: loadShopifyConfig().domain ? `https://${loadShopifyConfig().domain}/admin/products/` : null,
        // Duplicate: the new-product form filled from an existing product and its listing.
        duplicateOf: url.searchParams.get('new') === '1' && url.searchParams.get('from')
          ? { sku: url.searchParams.get('from'), listing: await listingContent(catalog, url.searchParams.get('from')) }
          : null,
      }));
      return;
    }

    /*
     * Correcting a typed-in sale, in the same form it was typed in.
     *
     * A WhatsApp order is agreed in a conversation, and the conversation carries on after
     * it is written down: a jar added, an address corrected. Until now the only way to
     * reflect that was to delete the whole thing and type it again, which loses the
     * invoice number and the sequence position with it.
     */
    if (view === 'jurnal' && url.searchParams.get('edit')) {
      const code = String(url.searchParams.get('edit')).slice(0, 64);
      const order = await orderById('manual', code).catch(() => null);
      if (!order) {
        send(404, dashboardError('Transaction not found', `${code} is not in the order list.`));
        return;
      }
      if (!EDITABLE_SOURCES.has(String(order.source ?? '').toUpperCase())) {
        send(403, dashboardError('Cannot be edited', `${code} is a resend. Delete it and enter it again if the data is wrong.`));
        return;
      }
      const ledger = await cached('jurnal', LEDGER_TTL_MS, () => loadSyncLedger().catch(() => ({ orders: {} })), SWR);
      send(200, renderManual({ user,
        range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
        editing: order,
        consignees: await consigneesForForm(),
        source: String(order.source ?? '').toUpperCase(),
        code: order.id,
        today: channelToday('manual'),
        contacts: [...(ledger.contacts ?? [])].sort(),
        existingCodes: [], images: await imagesByKey(),
        prices: await cached('shopify-prices', 5 * 60_000, () => priceBySku().catch(() => ({})), SWR),
        live: process.env.MEKARI_SYNC_LIVE === '1',
      }));
      return;
    }

    /*
     * The order picker behind a resend, asked of every order rather than a window.
     *
     * Same shape as the label lookup: markup from the same server that drew the page, so
     * the browser only inserts it and no second escaping routine ends up living inside a
     * template literal. A mistake recorded against the wrong order is worse than the one
     * being recorded, which is why the rows carry the buyer and the contents.
     */
    if (view === 'jurnal' && url.searchParams.has('lookup')) {
      const fragment = String(url.searchParams.get('lookup') ?? '').slice(0, 64);
      const json = (status, body) => send(status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });
      if (fragment.replace(/[^A-Za-z0-9-]/g, '').length < ID_SEARCH_MIN) {
        json(200, { rows: '', count: 0, min: ID_SEARCH_MIN });
        return;
      }
      try {
        const found = (await ordersMatchingId(fragment, { limit: 8 }))
          // A resend cannot be put right by another resend, so they are not offered.
          .filter((o) => !(o.channel === 'manual' && String(o.id).startsWith('RS-')));
        // Read straight from the table, so the money received is attached here.
        applyReceived(found, await loadReceived(found).catch(() => null));
        console.log(`dashboard/jurnal lookup: ${found.length} match(es)`);
        json(200, { rows: renderOrderPicks({ orders: found }), count: found.length });
      } catch (error) {
        console.error('dashboard/jurnal lookup failed:', error.message);
        json(502, { error: 'The database search failed, try again in a moment.' });
      }
      return;
    }

    if (view === 'jurnal' && url.searchParams.get('add') === '1') {
      const ledger = await cached('jurnal', LEDGER_TTL_MS, () => loadSyncLedger().catch(() => ({ orders: {} })), SWR);
      const used = manualCodes(ledger);
      const source = url.searchParams.get('source') ?? 'CS';
      /*
       * The names come from the ledger, not from Jurnal.
       *
       * This used to call listContacts(), which pages through the whole contact book at
       * a hundred a request: 2,089 contacts is twenty-one requests, spent every single
       * time somebody opened this form, for a datalist that only autocompletes a name.
       * The monthly package is the binding limit on this integration and the account
       * reached 10,886 of 12,000 with a fortnight to go - a convenience cannot cost that.
       *
       * The ledger holds the same names: rememberContacts writes every buyer it has ever
       * settled with Jurnal, and it is a store read, so it is free. Jurnal is asked only
       * if that list is empty, which is a fresh install and nothing else.
       */
      const contacts = (ledger.contacts ?? []).length > 0
        ? [...ledger.contacts].sort()
        : await listContacts().then((m) => [...m.keys()].sort()).catch(() => []);
      // Reserved now, inside a store transaction, so this form and any other open at the
      // same moment hold different numbers. An abandoned form leaves a gap, never a repeat.
      const sequence = await reserveManualSequence();
      // The form's default date and its ceiling are WITA, because that is the clock the
      // person filling it in is looking at. Just before midnight in Bali the house clock
      // still reads yesterday, and the form would open on a date already gone.
      const today = channelToday('manual');

      send(200, renderManual({ user,
        range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
        source, code: formatManualCode(source, today, sequence), seqTail: encodeSequence(sequence), today,
        contacts, existingCodes: used, images: await imagesByKey(),
        consignees: await consigneesForForm(),
        // Shopify's own prices, read from our store rather than from Shopify: the form
        // must open at the same speed whether or not Shopify is answering today.
        prices: await cached('shopify-prices', 5 * 60_000, () => priceBySku().catch(() => ({})), SWR),
        live: process.env.MEKARI_SYNC_LIVE === '1',
      }));
      return;
    }

    // The forecast is a document written by a nightly job; the page only reads it, so it
    // costs one lookup and never waits on a marketplace.
    if (view === 'forecast') {
      const forecast = await cached('forecast', 60_000, () => loadForecast().catch(() => null), SWR);
      console.log(`dashboard/forecast: ${forecast?.rows?.length ?? 0} sku`);
      send(200, renderForecast({ user,
        forecast, range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
      }));
      return;
    }

    // Reviews are documents the nightly syncs wrote; reading them costs two lookups and
    // never touches a marketplace from a web request.
    if (view === 'reviews') {
      const doc = await cached('reviews', 60_000, () => loadAllReviews().catch(() => null), SWR);
      const channelParam = url.searchParams.get('channel') ?? '';
      const filter = {
        channel: REVIEW_CHANNELS[channelParam] ? channelParam : '',
        rating: url.searchParams.get('rating') ?? '',
        days: url.searchParams.get('days') ?? '',
        sku: url.searchParams.get('sku') ?? '',
        text: url.searchParams.get('text') === '1',
      };
      const days = Number(filter.days) || 0;
      const reviews = doc ? selectReviews(doc, {
        channel: filter.channel || undefined,
        ratings: filter.rating ? filter.rating.split(',').map(Number).filter((n) => n >= 1 && n <= 5) : undefined,
        sku: filter.sku || undefined,
        sinceEpoch: days ? Math.floor(Date.now() / 1000) - days * 86400 : undefined,
        withText: filter.text,
      }) : [];
      // The Klaviyo file: whatever the filters left, in the import template. Logged like
      // a print, because a file of two thousand reviews left the building.
      const exported = await loadExported();
      if (url.searchParams.get('export') === 'klaviyo') {
        const perReviewer = url.searchParams.get('email') !== 'shared';
        // "Unduh baru": only what no earlier file carried, so a second import into
        // Klaviyo never makes a second copy of a review it already has.
        const onlyNew = url.searchParams.get('only') === 'new';
        const chosen = onlyNew ? notExported(reviews, exported) : reviews;
        // Words the marketplace starred are guessed back from every review we hold, not
        // just the ones in this file, so a small "baru" file guesses as well as a full one.
        const unmask = unmaskerFor(Object.values(doc?.reviews ?? {}));
        const csv = toKlaviyoCsv(chosen, { perReviewer, unmask });
        const summary = klaviyoSummary(chosen);
        // Every file marks what it carried, the full one included: whatever has left in
        // any file is no longer new.
        await recordExport(chosen, { actor: user?.email ?? null, only: onlyNew ? 'new' : 'all' });
        await recordActivity({
          actor: user, ip, menu: 'reviews', action: 'export_klaviyo', verb: 'print', target: `${chosen.length} reviews`,
          summary: `Downloaded Klaviyo CSV${onlyNew ? ' (new only)' : ''}: ${chosen.length} reviews, ${summary.unmapped} without a product`,
          changes: Object.entries(summary.byProduct).map(([name, n]) => ({ field: name, to: n })),
        });
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Disposition', `attachment; filename="klaviyo-reviews-${onlyNew ? 'baru-' : ''}${new Date().toISOString().slice(0, 10)}.csv"`);
        res.end(csv);
        return;
      }
      console.log(`dashboard/reviews: ${reviews.length} of ${Object.keys(doc?.reviews ?? {}).length}, page ${paging.page}`);
      send(200, renderReviews({ user,
        doc, stats: doc ? reviewStats(doc) : null, reviews, filter, paging, baseQuery,
        klaviyo: { fresh: notExported(reviews, exported).length, last: exported.batches.at(-1) ?? null },
        range, errors: {}, shopeeShop: null, generatedAt: Date.now(), csrf, flash,
      }));
      return;
    }

    // One entry per range for every menu: the picklist and the ledger used to ask for a
    // copy without tracking numbers and paid for a second database read to get it. The
    // worklists ignore the range entirely and read by stage instead.
    /*
     * The label search, asked of every order rather than the worklist.
     *
     * Answered before the worklist is read: it needs none of it, and somebody typing an
     * order number should not wait on three platforms to be told about one row. Rows come
     * back as markup from the same function the list uses, so the page only inserts them.
     */
    // The bench's pulse for the label page: polled, so answered before any worklist is read.
    if (view === 'labels' && url.searchParams.get('bench') === '1') {
      send(200, JSON.stringify(await benchSnapshot()), { 'Content-Type': 'application/json; charset=utf-8' });
      return;
    }
    // The shelf for the packer page, polled every few seconds: one cached read, no orders.
    if (view === 'labels' && url.searchParams.get('shelf') === '1') {
      const doc = await cached('warehouse:shelf', 2_000, () => loadWarehouse()).catch(() => null);
      /*
       * And which of this packer's parcels the shelf cannot fill once it is shared out in
       * turn - three oils on the shelf with fifteen parcels waiting for one each is not
       * enough for any parcel past the third. One read of the hand-outs for every packer
       * polling; null when it cannot be read, and the page falls back to the shelf alone.
       */
      const turn = await cached('labels:shelf-turn', 3_000, handedOutShortages).catch(() => null);
      const mine = turn ? Object.fromEntries(Object.entries(turn.short).filter(([, v]) => user.role !== 'packer' || v.to === user.email).map(([k, v]) => [k, v.text])) : null;
      // For the label page's stock check: what handed-out parcels hold, and the shelf's
      // items under their catalogue names.
      const extra = user.role === 'packer'
        ? { done: turn ? Object.fromEntries(Object.entries(turn.done ?? {}).filter(([, v]) => v.to === user.email).map(([k, v]) => [k, v.at])) : null }
        : { held: turn?.held ?? null, names: shelfNames(doc?.recipes ?? {}) };
      send(200, JSON.stringify({ ...shelfPulse(doc), turn: mine, ...extra }), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      return;
    }
    // The hand-out board, polled every few seconds while its dialog is open. Packers have
    // their own page; this is the view over all of them.
    if (view === 'labels' && url.searchParams.get('board') === '1') {
      const json = (status, body) => send(status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      if (user.role === 'packer') {
        json(403, { error: 'The assignment board is for label admins only.' });
        return;
      }
      try {
        json(200, await cached('labels:board', 1_500, readLabelBoard));
      } catch (error) {
        console.error('dashboard/labels board failed:', error.message);
        json(502, { error: 'The assignment board cannot be read yet, retrying automatically.' });
      }
      return;
    }
    if (view === 'labels' && url.searchParams.has('lookup')) {
      const fragment = String(url.searchParams.get('lookup') ?? '').slice(0, 64);
      const json = (status, body) => send(status, JSON.stringify(body), { 'Content-Type': 'application/json; charset=utf-8' });
      if (fragment.replace(/[^A-Za-z0-9-]/g, '').length < ID_SEARCH_MIN) {
        json(200, { rows: '', count: 0, min: ID_SEARCH_MIN });
        return;
      }
      try {
        const [matched, printed, arrangedNow, roster, holds] = await Promise.all([
          ordersMatchingId(fragment),
          printedLabels().catch(() => ({})),
          arrangedOrders().catch(() => ({})),
          listUsers().catch(() => []),
          heldOrders().catch(() => ({})),
        ]);
        const handed = await loadAssignments().catch(() => ({ orders: {} }));
        const shelf = await cached('warehouse:shelf', 2_000, () => loadWarehouse()).catch(() => null);
        const found = withHolds({ orders: matched }, holds).orders;
        const people = Object.fromEntries(roster.map((u) => [u.email, u.name]));
        // The same turn as the list: the worklist (cached) queues ahead of what was found.
        const pool = await outstandingOrders().catch(() => null);
        const shelfTurn = shortagesInTurn(shelf, [...(pool?.orders ?? []), ...found], handed);
        console.log(`dashboard/labels lookup: ${found.length} match(es)`);
        json(200, { rows: renderLabelLookup({ orders: found, printed, arranged: arrangedNow, people, assignments: handed, user, shelf, shelfTurn }), count: found.length });
      } catch (error) {
        console.error('dashboard/labels lookup failed:', error.message);
        json(502, { error: 'The database search failed, try again in a moment.' });
      }
      return;
    }

    const started = Date.now();
    let data = OUTSTANDING_VIEWS.has(view) ? await outstandingOrders() : await ordersFor(range);
    // A refunded order leaves every list; the platform still has it, so it is filtered here.
    data = withoutRefunds(data, await loadRefunds());
    const took = () => `${Date.now() - started}ms`;

    if (view === 'labels') {
      // Shopify prints are remembered here, not there; the page cannot tell what still
      // needs a label without it.
      const printed = await printedLabels().catch(() => ({}));
      // Shopify has no platform status that says "arranged", so this ledger is what the
      // label waits on - the same thing the process page marks when the operator books
      // the courier outside Shopify.
      const arrangedNow = await arrangedOrders().catch(() => ({}));
      // A waybill printed for an order the platform has cancelled is a parcel that goes
      // out and comes back. Same settling, same shared cooldown.
      const labelling = await settleWorklist(data, arrangedNow);
      // A buyer paying for a change right now: the label waits (src/shopify/hold.js).
      data = withHolds(await markRearranged(labelling.data), await heldOrders().catch(() => ({})));
      /*
       * Who packs what. A packer is shown their parcels and nothing else - not as a
       * filter they could clear, as the whole list. Everybody else can look at one
       * packer's pile, or at what nobody has been handed yet.
       */
      const assignments = await loadAssignments().catch(() => ({ orders: {} }));
      const isPacker = user.role === 'packer';
      const packers = (await listUsers().catch(() => [])).filter((u) => u.role === 'packer' && u.status === 'active').map((u) => ({ email: u.email, name: u.name || u.email }));
      const packerFilter = isPacker ? '' : String(url.searchParams.get('packer') ?? '').slice(0, 120);
      /*
       * The shelf shared out in turn, over the whole worklist before any filter: a parcel
       * handed to another packer holds its goods on this packer's page too, and on the
       * operator's (src/warehouse-reserve.js shortagesInTurn).
       */
      const shelf = await cached('warehouse:shelf', 2_000, () => loadWarehouse()).catch(() => null);
      const shelfTurn = shortagesInTurn(shelf, data.orders, assignments);
      if (isPacker) data = { ...data, orders: assignedTo(assignments, data.orders, user.email) };
      /*
       * The packer chips' counts, over the whole worklist before the chip's own filter:
       * counted after it, every chip but the one pressed read 0 or nothing at all.
       */
      const packerCounts = { all: 0, none: 0, by: {} };
      if (!isPacker) {
        for (const o of data.orders) {
          if (labelReadiness(o, printed, arrangedNow).state !== 'needsPrint') continue;
          packerCounts.all += 1;
          const to = assignmentFor(assignments, o)?.to;
          if (!to) packerCounts.none += 1;
          else packerCounts.by[to] = (packerCounts.by[to] ?? 0) + 1;
        }
      }
      /*
       * The packer's "Sudah dicetak" tab: their parcels whose label the printer actually
       * produced (a phone print is on the ledger only once the phone confirmed it), over
       * the last week. A parcel the courier took has left the worklist, so it is read
       * back by id; one edited since is waiting to print again and stays off this list.
       */
      let packerDone = [];
      if (isPacker) {
        const since = Math.floor(Date.now() / 1000) - 7 * 86400;
        const inList = new Map(data.orders.map((o) => [`${o.channel}:${o.id}`, o]));
        const keys = Object.entries(assignments.orders ?? {})
          .filter(([key, a]) => a?.to === user.email && printed[key] && !printed[key].stale && !printed[key].marked && printed[key].at >= since)
          .map(([key]) => key);
        const missing = keys.filter((k) => !inList.has(k)).map((k) => ({ channel: k.slice(0, k.indexOf(':')), id: k.slice(k.indexOf(':') + 1) }));
        const fetched = missing.length ? await ordersByIds(missing).catch(() => []) : [];
        for (const o of Array.isArray(fetched) ? fetched : []) inList.set(`${o.channel}:${o.id}`, o);
        packerDone = keys
          .map((key) => ({ order: inList.get(key), entry: printed[key] }))
          .filter(({ order }) => order && labelReadiness(order, printed, arrangedNow).state !== 'needsPrint')
          .sort((a, b) => b.entry.at - a.entry.at)
          .slice(0, 150);
      }
      else if (packerFilter === 'none') data = { ...data, orders: data.orders.filter((o) => !assignmentFor(assignments, o)) };
      else if (packerFilter) data = { ...data, orders: data.orders.filter((o) => assignmentFor(assignments, o)?.to === packerFilter) };
      const showReprints = !isPacker && url.searchParams.get('reprint') === '1';
      // Only the reprint list names who printed, so the roster is only read for it. An
      // email is a fine identifier and a poor label; the batch header says "Vanya".
      const people = showReprints
        ? Object.fromEntries((await listUsers().catch(() => [])).map((u) => [u.email, u.name]))
        : {};
      // Read off the query string and sanitised here rather than trusted in the page: a
      // date that is not a date filters nothing and is dropped, which is the same result
      // as not asking for one.
      const day = (value) => (/^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value : '');
      const reprintFilter = {
        from: day(url.searchParams.get('pfrom')),
        to: day(url.searchParams.get('pto')),
        by: String(url.searchParams.get('pby') ?? '').slice(0, 120),
      };
      const bench = await benchSnapshot().catch(() => null);
      // With an agent on the bench, the marketplace waybills the page is about to offer
      // are fetched and rendered now, in the background, so the press only queues.
      if (bench?.online || directPrinterFor(user)) {
        const ready = data.orders.filter((o) => labelReadiness(o, printed, arrangedNow).state === 'needsPrint');
        void prefetchLabels(ready);
      }
      console.log(`dashboard/labels: ${data.orders.length} orders outstanding (${took()})`);
      send(200, renderLabels({ user,
        ...data, range, csrf, flash, sizes: LABEL_SIZES, defaultSize: DEFAULT_SIZE, printed, arranged: arrangedNow, people,
        showReprints, reprintFilter, now: Math.floor(Date.now() / 1000),
        onlyChanged: url.searchParams.get('changed') === '1',
        directPrinter: directPrinterFor(user),
        bench, assignments, packers, packerFilter, packerCounts, isPacker, packerDone, images: isPacker ? await imagesByKey() : {},
        shelf, shelfTurn,
        readAt: labelling.readAt, settleFailed: labelling.failed,
      }));
      return;
    }

    if (view === 'process') {
      // Arranging a Shopify order calls nothing, so only this says it has been done.
      const arranged = await arrangedOrders().catch(() => ({}));

      const settling = await settleWorklist(data, arranged);
      // A buyer paying for a change right now is not arranged under them (src/shopify/hold.js).
      data = withHolds(await markRearranged(settling.data), await heldOrders().catch(() => ({})));

      console.log(`dashboard/process: ${data.orders.length} orders outstanding (${took()})`);
      send(200, renderProcess({ user,
        ...data, range, csrf, flash, arranged,
        readAt: settling.readAt, settleFailed: settling.failed,
      }));
      return;
    }

    if (view === 'jurnal') {
      const [ledger, heartbeat] = await Promise.all([
        cached('jurnal', LEDGER_TTL_MS, () => loadSyncLedger().catch(() => ({ orders: {} })), SWR),
        // Not cached: its whole point is to say what happened in the last few minutes.
        loadHeartbeat(),
      ]);
      const overview = syncOverview({ orders: data.orders, ledger, accounts: await postingAccounts().catch(() => null) });
      console.log(`dashboard/jurnal: ${overview.synced} synced, ${overview.queued} queued, ${overview.broken} broken`);
      send(200, renderJurnal({ user,
        ...data, overview, csrf, flash, depositTo: POOLED_LABEL, heartbeat, paging, baseQuery,
        live: process.env.MEKARI_SYNC_LIVE === '1',
        configured: isMekariConfigured(),
      }));
      return;
    }

    if (view === 'express') {
      // From the orders, not from the alert feed: the feed is a doorbell, capped and
      // expiring after two hours, and a doorbell is not a record.
      console.log(`dashboard/express: ${data.orders.length} orders in range (${took()})`);
      send(200, renderExpressLog({ user, ...data, range, csrf, flash }));
      return;
    }

    const summary = summarize(data.orders);
    // A search looks everywhere: the channel and status chips, and the date range, narrow
    // a browse, and an order number typed in is not a browse. The order that is "missing"
    // is usually one from before the range (261024EUSXG1PP on 4 Dec, a seven-day view).
    const q = (url.searchParams.get('q') ?? '').trim();
    const filter = q
      ? { channel: 'all', stage: 'all', q }
      : { channel: url.searchParams.get('channel') ?? 'all', stage: url.searchParams.get('stage') ?? 'all', q: '' };
    let orders = filterOrders(data.orders, filter);
    if (q) {
      // Matched on the id alone, and across every date. An exact hit in the range keeps
      // its place; one outside it is added; "closest orders" yields to a real match.
      const stored = await ordersMatchingId(q, { limit: 30 }).catch(() => []);
      const have = new Set(orders.map((o) => `${o.channel}:${o.id}`));
      const outside = orders.fuzzy ? stored : stored.filter((o) => !have.has(`${o.channel}:${o.id}`));
      if (outside.length) {
        const merged = (orders.fuzzy ? outside : [...orders, ...outside]).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
        orders = Object.assign(merged, { fuzzy: false });
      }
    }
    console.log(`dashboard: ${data.orders.length} orders for ${range.label}, ${orders.length} match, page ${paging.page}, errors=${Object.keys(data.errors).join(',') || 'none'} (${took()})`);
    const gifts = can(user, 'write')
      ? await giftContext().catch((error) => { console.warn(`dashboard: hadiah tidak tersedia - ${error.message}`); return null; })
      : null;
    send(200, renderDashboard({ user, ...data, orders, summary, filter, searching: Boolean(q), paging, baseQuery, flash, csrf, swap: await swapOffer(swapFor, user), gifts }));
  } catch (error) {
    console.error(`dashboard: render failed - ${error.message}`);
    send(502, dashboardError('Could not load orders', error.message));
  }
}

/**
 * A product just added to master, made to exist in Jurnal. "Sudah ada" comes from Jurnal's
 * own product list, "dibuat" from Jurnal accepting the create; a refusal is shown with
 * Jurnal's own words.
 */
async function productIntoJurnal(sku) {
  if (process.env.MEKARI_SYNC_LIVE !== '1' || !isMekariConfigured()) return 'inactive';
  try {
    const out = await ensureProductsFor([sku]);
    if (out.created.length) return 'product created';
    if (out.alreadyThere.length) return 'product already there';
    return `failed (${out.failed.map((f) => f.error.trim()).join('; ')}) - created automatically with the first invoice`;
  } catch (error) {
    return `failed (${error.message}) - created automatically with the first invoice`;
  }
}
