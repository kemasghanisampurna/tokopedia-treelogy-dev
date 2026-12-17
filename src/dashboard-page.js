import { businessToday, businessDate, offsetSeconds, zoneLabel, zoneName, zoneForChannel, channelDate, BENCH_CHANNEL, ZONES } from './clock.js';
import { CHANNELS, STAGES, STAGE_META, MANUAL_CHANNEL, channelMeta, isMarketplace } from './omni.js';
import { DATASETS, EXPORT_CHANNELS, EXPORT_PRODUCTS, PRODUCT_GROUPS, DEFAULT_DATASET } from './export/orders.js';
import { PRESETS } from './range.js';
import { CHANNEL_LABEL } from './stock-sync.js';
import { DIRECT_PRINT_CSS, directPrinterFor, directPrintEnterScript, benchPanel, benchScript, directPrintPanel, directPrintScript, hasLabelPagePanel } from './direct-print.js';
import { labelReadiness, FETCHABLE, printedEntry, printBatches, filterPrintBatches, printersIn, printDaysIn, reprintPresets, printZoneLabel } from './labels.js';
import { expressService, INSTANT as EXPRESS_INSTANT } from './express.js';
import { AWAITING_PACKING } from './alerts-express.js';
import { PRODUCTS, CATEGORIES, groupProducts, findProduct, familyOf, isBundle, buildableFrom, unmapped, allProducts, isRemoved } from './master.js';
import { pending, nextAction, SELLER_CENTRE_ORDERS } from './fulfillment.js';
import { orderCode, PREFIXES, SELLING_SOURCES } from './sales/prefix.js';
import { defaultSlot } from './shopee/pickup.js';
import { SOURCE_OPTIONS, SELLABLE, MANUAL_CARRIERS, sellableInShopify } from './sales/manual.js';
import { REVIEW_CHANNELS } from './reviews/combined.js';
import { paginate, pageHref, pageWindow, PER_PAGE_OPTIONS, DEFAULT_PER_PAGE } from './paging.js';
import { can, canView, homeView, ROLES } from './users.js';
import { assignmentFor, mayPrint, printedStill } from './label-assign.js';
import { shortagesFor, shortageText, needsFor } from './warehouse-reserve.js';
import { boardGoods } from './label-board.js';
import { packList } from './pack-list.js';
import { goodsLinesOf, giftLinesOf, GIFT_CHANNELS } from './gift-lines.js';
import { giftEligibility } from './order-gifts.js';
import { phoneForCourier, phoneForWa, phoneDisplay, waLink } from './phone.js';
import { assetHead } from './assets.js';
import { PROMO, PROMO_PACKS, promoPhase, capsUnitsNow, promoPacksOf } from './promo.js';

/** Server-rendered omnichannel dashboard. No secrets and no user input reach the markup unescaped. */

export const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );

const rupiah = (n) => 'Rp' + Math.round(n).toLocaleString('id-ID');
/** "1 order" / "2 orders": the count and its noun, agreeing. */
const plural = (n, one, many = `${one}s`) => `${n} ${Number(n) === 1 ? one : many}`;

const todayWib = businessToday;

const wibStamp = (iso) =>
  new Date(iso).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: zoneName(),
  }) + ' WIB';

/**
 * When an order happened, on the clock of the platform it came from.
 *
 * It used the house clock for every row, so a Shopify order Shopify itself prints as
 * "September 12, 2026 at 12:03 am" appeared here as 11 Sep 23:03 - an hour earlier and a
 * day earlier. Somebody checking a single order against the seller centre found a
 * mismatch every time, on every channel, for the last hour of every night.
 *
 * The filter above already buckets by the platform's day. Displaying a different clock
 * from the one the page filters by is worse than either choice alone.
 */
const dateTime = (epochSeconds, channel = null) =>
  new Date(epochSeconds * 1000).toLocaleString('en-GB', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
    timeZone: zoneForChannel(channel).name,
  });

/* Heroicons (24/outline), inlined so the page has no external requests beyond the font. */
const icon = {
  wallet: '<path d="M21 12a2.25 2.25 0 0 0-2.25-2.25H15a3 3 0 1 1-6 0H5.25A2.25 2.25 0 0 0 3 12m18 0v6a2.25 2.25 0 0 1-2.25 2.25H5.25A2.25 2.25 0 0 1 3 18v-6m18 0V9M3 12V9m18 0a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 9m18 0V6a2.25 2.25 0 0 0-2.25-2.25H5.25A2.25 2.25 0 0 0 3 6v3"/>',
  cube: '<path d="m21 7.5-9-5.25L3 7.5m18 0-9 5.25m9-5.25v9l-9 5.25M3 7.5l9 5.25M3 7.5v9l9 5.25m0-9v9"/>',
  bell: '<path d="M14.857 17.082a23.848 23.848 0 0 0 5.454-1.31A8.967 8.967 0 0 1 18 9.75V9A6 6 0 0 0 6 9v.75a8.967 8.967 0 0 1-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 0 1-5.714 0m5.714 0a3 3 0 1 1-5.714 0"/>',
  truck: '<path d="M8.25 18.75a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h6m-9 0H3.375a1.125 1.125 0 0 1-1.125-1.125V14.25m17.25 4.5a1.5 1.5 0 0 1-3 0m3 0a1.5 1.5 0 0 0-3 0m3 0h1.125c.621 0 1.129-.504 1.09-1.124a17.902 17.902 0 0 0-3.213-9.193 2.056 2.056 0 0 0-1.58-.86H14.25M16.5 18.75h-6m0 0v-3.675A55.378 55.378 0 0 1 12 5.25h2.25m0 0V2.25h4.5v3M2.25 14.25v-2.625A2.625 2.625 0 0 1 4.875 9H14.25"/>',
  refresh: '<path d="M16.023 9.348h4.992V4.356m0 4.992-3.181-3.183a8.25 8.25 0 0 0-13.803 3.7M4.031 9.865v4.99m0 0h4.99m-4.99 0 3.181 3.183a8.25 8.25 0 0 0 13.804-3.7"/>',
  sun: '<path d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z"/>',
  moon: '<path d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z"/>',
  printer: '<path d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Z"/>',
  check: '<path d="M4.5 12.75l6 6 9-13.5"/>',
  list: '<path d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z"/>',
  stack: '<path d="M6 20.25h12m-7.5-3v3m3-3v3m-10.125-3h17.25c.621 0 1.125-.504 1.125-1.125V4.875c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125Z"/>',
  logout: '<path d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15M12 9l-3 3m0 0 3 3m-3-3h12.75"/>',
  lock: '<path d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 12.75v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/>',
  warn: '<path d="M12 9v3.75m9.303 3.376c.866 1.5-.217 3.374-1.948 3.374H4.645c-1.73 0-2.813-1.874-1.948-3.374l7.108-12.28c.866-1.5 2.994-1.5 3.86 0l7.107 12.28ZM12 15.75h.007v.008H12v-.008Z"/>',
};

icon.plus = '<path d="M12 4.5v15m7.5-7.5h-15"/>';
icon.store = '<path d="M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72M6.75 18h3.75a.75.75 0 0 0 .75-.75V13.5a.75.75 0 0 0-.75-.75H6.75a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75Z"/>';
icon.chat = '<path d="M8.625 12a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H8.25m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0H12m4.125 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm0 0h-.375M21 12c0 4.556-4.03 8.25-9 8.25a9.764 9.764 0 0 1-2.555-.337A5.972 5.972 0 0 1 5.41 20.97a5.969 5.969 0 0 1-.474-.065 4.48 4.48 0 0 0 .978-2.025c.09-.457-.133-.901-.467-1.226C3.93 16.178 3 14.189 3 12c0-4.556 4.03-8.25 9-8.25s9 3.694 9 8.25Z"/>';
icon.pin = '<path d="M15 10.5a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/><path d="M19.5 10.5c0 7.142-7.5 11.25-7.5 11.25S4.5 17.642 4.5 10.5a7.5 7.5 0 1 1 15 0Z"/>';
icon.chevL = '<path d="m15 5-7 7 7 7"/>';
icon.chevR = '<path d="m9 5 7 7-7 7"/>';
icon.search = '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>';
icon.users = '<path d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z"/>';
icon.clock = '<path d="M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/>';
icon.mail = '<path d="M21.75 6.75v10.5a2.25 2.25 0 0 1-2.25 2.25h-15a2.25 2.25 0 0 1-2.25-2.25V6.75m19.5 0A2.25 2.25 0 0 0 19.5 4.5h-15a2.25 2.25 0 0 0-2.25 2.25m19.5 0v.243a2.25 2.25 0 0 1-1.07 1.916l-7.5 4.615a2.25 2.25 0 0 1-2.36 0L3.32 8.91a2.25 2.25 0 0 1-1.07-1.916V6.75"/>';
icon.send = '<path d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5"/>';
icon.shield = '<path d="M9 12.75 11.25 15 15 9.75m-3-7.036A11.959 11.959 0 0 1 3.598 6 11.99 11.99 0 0 0 3 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285Z"/>';
icon.trash = '<path d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0"/>';
icon.ban = '<path d="M18.364 18.364A9 9 0 0 0 5.636 5.636m12.728 12.728A9 9 0 0 1 5.636 5.636m12.728 12.728L5.636 5.636"/>';
icon.copy = '<path d="M15.666 3.888A2.25 2.25 0 0 0 13.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612a.75.75 0 0 1-.75.75H9a.75.75 0 0 1-.75-.75c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 0 1-2.25 2.25H6.75A2.25 2.25 0 0 1 4.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 0 1 1.927-.184"/>';
icon.spark = '<path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z"/>';
icon.key = '<path d="M15.75 5.25a3 3 0 0 1 3 3m3 0a6 6 0 0 1-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1 1 21.75 8.25Z"/>';
icon.eye = '<path d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z"/><path d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"/>';
icon.eyeOff = '<path d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88"/>';
icon.history = '<path d="M12 6v6h4.5M3.75 12a8.25 8.25 0 1 0 2.4-5.82M3 4.5v3.75h3.75"/>';
icon.pencil = '<path d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125"/>';
icon.userPlus = '<path d="M19 7.5v3m0 0v3m0-3h3m-3 0h-3m-2.25-4.125a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0ZM4 19.235v-.11a6.375 6.375 0 0 1 12.75 0v.109A12.318 12.318 0 0 1 10.374 21c-2.331 0-4.512-.645-6.374-1.766Z"/>';
icon.check2 = '<path d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"/>';
icon.x = '<path d="M6 18 18 6M6 6l12 12"/>';
icon.ext = '<path d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"/>';
icon.grid = '<path d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6Zm0 9.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6Zm0 9.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25A2.25 2.25 0 0 1 13.5 18v-2.25Z"/>';
icon.list = '<path d="M8.25 6.75h12M8.25 12h12m-12 5.25h12M3.75 6.75h.007v.008H3.75V6.75Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0ZM3.75 12h.007v.008H3.75V12Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm-.375 5.25h.007v.008H3.75v-.008Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z"/>';
icon.image = '<path d="m2.25 15.75 5.16-5.16a2.25 2.25 0 0 1 3.18 0l5.16 5.16m-1.5-1.5 1.41-1.41a2.25 2.25 0 0 1 3.18 0l2.91 2.91m-18 3.75h16.5a1.5 1.5 0 0 0 1.5-1.5V6a1.5 1.5 0 0 0-1.5-1.5H3.75A1.5 1.5 0 0 0 2.25 6v12a1.5 1.5 0 0 0 1.5 1.5Zm10.5-11.25h.008v.008h-.008V8.25Zm.375 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z"/>';
icon.close = '<path d="M6 6l12 12M18 6 6 18"/>';
// Shelf items with no photo of their own, on the packer's sheet.
icon.bowl = '<path d="M3 11h18a9 9 0 0 1-5.5 8.3V20a.75.75 0 0 1-.75.75h-5.5A.75.75 0 0 1 8.5 20v-.7A9 9 0 0 1 3 11Z"/><path d="M6.5 14.25c.4 1 1 1.8 1.8 2.5"/><path d="M3 11 1.75 9.75"/>';
icon.crate = '<path d="M3.5 9.5h17v9.25a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5V9.5Z"/><path d="M2.75 5.25A1.5 1.5 0 0 1 4.25 3.75h15.5a1.5 1.5 0 0 1 1.5 1.5V9.5H2.75V5.25Z"/><path d="M9.5 13.5h5"/>';
icon.pouch = '<path d="M7.5 7.5c-2 2.25-3.25 5-3.25 7.75 0 3.5 2.5 5 7.75 5s7.75-1.5 7.75-5c0-2.75-1.25-5.5-3.25-7.75"/><path d="M6.75 7.5h10.5M8 7.5 6.75 3.75h10.5L16 7.5"/>';
icon.arrow = '<path d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3"/>';
icon.gift = '<path d="M21 11.25v8.25a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-8.25M12 4.875A2.625 2.625 0 1 0 9.375 7.5H12m0-2.625V7.5m0-2.625A2.625 2.625 0 1 1 14.625 7.5H12m0 0V21m-8.625-9.75h18c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125h-18c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z"/>';
icon.user = '<circle cx="12" cy="8" r="3.75"/><path d="M5.25 20.25a6.75 6.75 0 0 1 13.5 0"/>';
icon.info = '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.75h.01"/>';
icon.export = '<path d="M12 15V3m0 0L8.5 6.5M12 3l3.5 3.5M20.25 14.25v4.5a1.5 1.5 0 0 1-1.5 1.5H5.25a1.5 1.5 0 0 1-1.5-1.5v-4.5"/>';

export const svg = (name, cls = '') =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icon[name]}</svg>`;


export const VIEWS = {
  orders: 'Orders', process: 'Process', labels: 'Labels',
  stock: 'Stock', products: 'Products', forecast: 'Forecast', reviews: 'Reviews',
  agent: 'AI Agent', users: 'Users',
};

/**
 * Views that answer to a URL but are not tabs.
 *
 * `manual` is the form for typing in a sale that never went through a marketplace: it is
 * a button on the orders page, not a tab.
 */
export const HIDDEN_VIEWS = { manual: 'Manual transactions', activity: 'Activity', express: 'Instant Pickup', claude: 'Claude' };
export const VALID_VIEWS = { ...VIEWS, ...HIDDEN_VIEWS };

/** Tabs that need a permission the person may not have are not shown, not merely refused. */
const TAB_PERMISSION = { users: 'users' };
/**
 * Menus whose actions write something, and therefore have a log of their own. The log
 * button sits in the tab row of exactly these; a read-only menu has nothing to show.
 */
export const LOGGED_MENUS = new Set(['process', 'labels', 'stock', 'products', 'manual', 'users', 'reviews', 'agent']);

function viewNav(current, rangeQuery, user = null, { log = false } = {}) {
  const tabs = Object.entries(VIEWS)
    .filter(([id]) => (!TAB_PERMISSION[id] || can(user, TAB_PERMISSION[id])) && (!user || canView(user, id)))
    .map(([id, label]) => {
      const query = id === 'products' || id === 'users' || id === 'agent' ? `?view=${id}` : `?view=${id}${rangeQuery}`;
      const count = Number(user?.badges?.[id]) || 0;
      const badge = count ? `<span class="viewtab__n" title="${count} to confirm">${count > 99 ? '99+' : count}</span>` : '';
      return `<a class="viewtab ${id === current ? 'is-on' : ''}" href="${escape(query)}">${escape(label)}${badge}</a>`;
    })
    .join('');

  const end = [];
  // The door to typing in an off-marketplace sale stands on the page the operator is
  // already looking at.
  if (current === 'orders' && can(user, 'write')) {
    end.push(`<a class="viewadd" href="?view=manual">${svg('plus')}<span>Add transaction</span></a>`);
  }
  if (!log && LOGGED_MENUS.has(current) && (!user || canView(user, 'activity'))) {
    end.push(`<a class="viewlog" href="${escape(`?view=activity&menu=${current}${rangeQuery}`)}">${svg('history')}<span>Activity log</span></a>`);
  }
  return {
    tabs: `<nav class="views" aria-label="Pages">${tabs}</nav>`,
    actions: end.join(''),
  };
}

function stageBar(stages, total) {
  if (!total) return '<div class="bar bar--empty"></div>';
  const segments = STAGES.filter((s) => stages[s] > 0)
    .map((s) => `<span class="seg seg--${STAGE_META[s].tone}" style="flex:${stages[s]}" title="${STAGE_META[s].label}: ${stages[s]}"></span>`)
    .join('');
  return `<div class="bar" role="img" aria-label="Order status breakdown">${segments}</div>`;
}

/** A dense inline figure. Four of these fit where one KPI card used to sit. */
function stat(label, value, tone = '') {
  return `<span class="stat">
    <span class="stat__n ${tone}">${escape(value)}</span>
    <span class="stat__l">${escape(label)}</span>
  </span>`;
}

/**
 * The moment after a save lands: a green disc, a check that draws itself, and a burst
 * of confetti that flies out and falls away. Two and a half seconds, then gone.
 *
 * Every particle is a pure function of its index - angle, speed, size, spin and colour
 * all come from one seeded hash - so the burst is the same shape every time and the
 * markup can be written on the server. The flight is two nested transforms: the outer
 * span carries the sideways throw and the fade, the inner one carries the rise, the
 * apex and the fall, so a thrown chip reads as thrown rather than as slid.
 */
const CONFETTI = ['#FF6B7A', '#FFB020', '#6CB8FF', '#B79CFF', '#45D19B'];
const CONFETTI_KINDS = ['dot', 'chip', 'arc', 'dot', 'chip', 'arc', 'dot'];
function confetti(count = 28, { seed = 0, reach = 1, wait = 0 } = {}) {
  const prand = (n) => { const x = Math.sin(n * 127.1 + 311.7 + seed) * 43758.5453; return x - Math.floor(x); };
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2 + (prand(i * 3 + 1) - 0.5) * 0.7;
    const speed = (105 + prand(i * 3 + 2) * 115) * reach;
    const x = Math.cos(angle) * speed;
    const y = Math.sin(angle) * speed * 0.85 - 30;
    const size = 6 + prand(i * 3 + 3) * 9;
    const spin = (prand(i * 7 + 5) - 0.5) * 900;
    const delay = wait + Math.round(prand(i * 11 + 9) * 110);
    return `<span class="pt pt--${CONFETTI_KINDS[(i + seed) % CONFETTI_KINDS.length]}" style="--x:${x.toFixed(0)}px;--y:${
      y.toFixed(0)}px;--s:${size.toFixed(0)}px;--r:${spin.toFixed(0)}deg;--d:${delay}ms;--c:${CONFETTI[(i + seed) % CONFETTI.length]}"><i></i></span>`;
  }).join('');
}

function celebration(flash) {
  if (!flash?.celebrate) return '';
  return `<div class="yay" id="yay" role="status" aria-live="polite">
  <div class="yay__card">
    <div class="yay__stage" aria-hidden="true">
      <span class="yay__ring"></span><span class="yay__ring yay__ring--2"></span>
      <span class="yay__glow"></span>
      <div class="yay__field">${confetti(30)}${confetti(22, { seed: 3, reach: 1.45, wait: 520 })}</div>
      <div class="yay__disc"><svg viewBox="0 0 48 48" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"><path class="yay__check" d="M13.5 25l8 8 14-17"/></svg></div>
    </div>
    <h2 class="yay__title">${escape(flash.celebrate.title)}</h2>
    <p class="yay__text">${escape(flash.text)}</p>
    <button class="yay__ok" type="button" id="yay-ok">Continue</button>
  </div>
</div>`;
}

function kpiCard({ iconName, label, value, tone = '' }) {
  return `<article class="kpi ${tone}">
    <span class="kpi__ico">${svg(iconName)}</span>
    <div class="kpi__body">
      <p class="kpi__label">${escape(label)}</p>
      <p class="kpi__value">${escape(value)}</p>
    </div>
  </article>`;
}

function channelCard(id, bucket) {
  const meta = CHANNELS[id];
  const pills = STAGES.filter((s) => bucket.stages[s] > 0)
    .map((s) => `<span class="mini mini--${STAGE_META[s].tone}">${STAGE_META[s].label} <b>${bucket.stages[s]}</b></span>`)
    .join('');
  return `<article class="ch" style="--accent:${meta.accent}">
    <header class="ch__head">
      <span class="ch__dot" aria-hidden="true"></span>
      <h3>${escape(meta.label)}</h3>
      <span class="ch__count">${bucket.count}</span>
    </header>
    <p class="ch__rev">${escape(rupiah(bucket.received))}</p>
    ${stageBar(bucket.stages, bucket.count)}
    <div class="ch__pills">${pills || '<span class="mini mini--muted">No orders</span>'}</div>
  </article>`;
}

// An order that is moving but has no AWB yet is waiting for pickup - that is different
// from an order where a tracking number will never exist, and the table should say so.
/**
 * The hour the courier's van leaves, in the shop's own clock.
 *
 * Bali runs on WITA, and a parcel handed over after three o'clock goes out tomorrow. So
 * "which of these can still make today" is a real question with a real answer, and the
 * selection button on the process page is that answer rather than a guess made by eye.
 */
export const DISPATCH_HOUR_WITA = 15;
// Taken from the zone table rather than written out, so there is one place that knows
// what WITA is. Every channel here reports UTC+8 too, which is why a card's own clock
// and this cut-off never disagree about which side of three o'clock an order fell.
const WITA_OFFSET_SECONDS = ZONES['Asia/Makassar'].offsetHours * 3600;

/** Today's cut-off, as an instant. Anything before it can still go out today. */
export function dispatchCutoff(nowEpochSeconds) {
  const shifted = nowEpochSeconds + WITA_OFFSET_SECONDS;
  const dayStart = Math.floor(shifted / 86400) * 86400 - WITA_OFFSET_SECONDS;
  return dayStart + DISPATCH_HOUR_WITA * 3600;
}

const AWAITING_AWB = new Set(['to_ship', 'shipping']);
/** Stages whose carrier waybill can exist; mirrors PRINTABLE_STAGES in labels.js. */
const PRINTABLE = new Set(['to_ship', 'shipping']);
/** Mirrors ID_SEARCH_MIN in db/orders.js: shorter than this, the server does not search. */
const ID_SEARCH_MIN = 4;

const idNumber = (n) => Number(n).toLocaleString('id-ID');

/**
 * The paging control: what is shown of how many, the page numbers, and the page size.
 *
 * Everything is a link, so it works without JavaScript, with the keyboard, in a new tab
 * and through history. The current page is marked for assistive tech, and disabled
 * ends are rendered as text rather than dead links.
 *
 * @param {ReturnType<typeof paginate>} paged
 * @param {{baseQuery: string, noun: string}} options
 */
/** "Kemas Ghani" → "KG"; an email → its first letter. */
export const initials = (name) => {
  const words = String(name ?? '').trim().split(/[\s@._-]+/).filter(Boolean);
  if (words.length === 0) return '?';
  return (words.length === 1 ? words[0].slice(0, 2) : words[0][0] + words[words.length - 1][0]).toUpperCase();
};

export function pager(paged, { baseQuery, noun }) {
  const { page, pages, total, from, to, perPage } = paged;
  const href = (p, per = perPage) => escape(pageHref(baseQuery, p, per));
  const summary = total
    ? `<span class="pager__sum">Showing <b>${idNumber(from)}&ndash;${idNumber(to)}</b> of <b>${idNumber(total)}</b> ${escape(noun)}</span>`
    : `<span class="pager__sum">0 ${escape(noun)}</span>`;

  const numbers = pages > 1
    ? pageWindow(page, pages).map((p) => p === null
      ? '<span class="pager__gap" aria-hidden="true">&hellip;</span>'
      : p === page
        ? `<span class="pager__n is-on" aria-current="page">${idNumber(p)}</span>`
        : `<a class="pager__n" href="${href(p)}" aria-label="Page ${p}">${idNumber(p)}</a>`).join('')
    : '';
  const prev = page > 1
    ? `<a class="pager__btn" href="${href(page - 1)}" rel="prev" aria-label="Previous page">${svg('chevL')}</a>`
    : `<span class="pager__btn is-off" aria-disabled="true">${svg('chevL')}</span>`;
  const next = page < pages
    ? `<a class="pager__btn" href="${href(page + 1)}" rel="next" aria-label="Next page">${svg('chevR')}</a>`
    : `<span class="pager__btn is-off" aria-disabled="true">${svg('chevR')}</span>`;

  const sizes = PER_PAGE_OPTIONS.map((n) => n === perPage
    ? `<span class="pager__size is-on" aria-current="true">${n}</span>`
    : `<a class="pager__size" href="${href(1, n)}" aria-label="${n} per page">${n}</a>`).join('');

  return `<nav class="pager" aria-label="${escape(noun)} pages">
    ${summary}
    ${pages > 1 ? `<span class="pager__pages">${prev}${numbers}${next}</span>` : ''}
    <span class="pager__sizes"><span class="pager__lbl">Per page</span>${sizes}</span>
  </nav>`;
}

/**
 * The tag a row wears: the marketplace, or for a typed-in sale the source it was typed
 * in for. Every list that shows a channel goes through here - orders, the popup, the
 * worklist, the label queue - because "Manual" tells the operator
 * nothing and "WhatsApp / direct sales" tells them where the parcel came from.
 */
function channelTag(order) {
  const meta = channelMeta(order.channel);
  return `<span class="tag" style="--accent:${meta.accent}">${escape(channelLabel(order))}</span>`;
}
/**
 * A heading filter on the label table: Kanal, Kurir or Produk, each a list of
 * checkboxes that opens under its heading. Several can be ticked, and the three combine:
 * a row shows when it matches every list that has something ticked. The page builds the
 * choices from the rows themselves and recounts them as the other lists and the search
 * change, so a number always says how many rows ticking it would add. The boxes carry no
 * name, so the print form never posts them.
 */
// Between the 12.12 packs one row holds (promoOf), so a row can match either filter.
const PROMO_SPLIT = '|';
const MULTI_FILTERS = {
  ch: { word: 'Channel', all: 'All channels', blank: 'No channel' },
  carrier: { word: 'Courier', all: 'All couriers', blank: 'No courier yet' },
  // A parcel of two products or more has no product of its own: that is "Lainnya".
  products: { word: 'Product', all: 'All products', blank: 'Other', hint: 'More than one product', sort: 'name' },
  // An order can hold both packs, so a row carries every pack it holds and counts under each.
  promo: { word: '12.12', all: 'All orders', blank: 'Not 12.12', split: PROMO_SPLIT },
};
function multiFilter(key) {
  const f = MULTI_FILTERS[key];
  const said = escape(`Filter by ${f.word.toLowerCase()}`);
  return `<details class="lbf lbm" data-multi="${key}" data-blank="${escape(f.blank)}"${f.hint ? ` data-hint="${escape(f.hint)}"` : ''}${f.sort ? ` data-sort="${f.sort}"` : ''}${f.split ? ` data-split="${escape(f.split)}"` : ''}>`
    + `<summary class="lbf__w" aria-label="${said}">${escape(f.word)}</summary>`
    + `<div class="lbm__pop" role="group" aria-label="${said}"><div class="lbm__list"></div><p class="lbm__none" hidden>No options</p>`
    + `<button type="button" class="lbm__clr">${escape(f.all)}</button></div></details>`;
}

/** What a row's channel chip says: the marketplace, or for a typed-in sale its source. */
function channelLabel(order) {
  const source = order.channel === 'manual' ? PREFIXES[order.source]?.label : null;
  return source ?? channelMeta(order.channel).label;
}
/**
 * The 12.12 packs a row holds (src/promo.js PROMO_PACKS): a badge each, so the team sees
 * which parcels take the offer's contents, and the value the 12.12 filters read.
 */
const ONLY = ' only';
/**
 * "Only": the order holds that one pack and nothing else sold - free gifts ride along and do
 * not count. Capsules 270 plus a powder, or both packs together, is not "only" either one.
 */
function promoOnlyOf(order) {
  const packs = promoPacksOf(order);
  if (packs.length !== 1) return [];
  const sold = boardGoods(order.lines).filter((g) => !isGiftGood(g));
  const [pack] = packs;
  return sold.length && sold.every((g) => pack.skus.includes(String(g.sku ?? '').trim())) ? [pack] : [];
}
/** Every pack a row holds, then the "only" form of the one it holds alone. */
const promoTokens = (order) => [...promoPacksOf(order).map((p) => p.label), ...promoOnlyOf(order).map((p) => p.label + ONLY)];
const promoOf = (order) => promoTokens(order).join(PROMO_SPLIT);
// Only on a row that holds a pack: every other row reads as "Not 12.12" without it.
const promoAttr = (order) => { const v = promoOf(order); return v ? ` data-promo="${escape(v)}"` : ''; };
const promoBadges = (order) => promoPacksOf(order)
  .map((pack) => `<span class="p12" title="${escape(`${pack.label}: ${pack.note}`)}">${escape(pack.label)}</span>`).join('');

/** The courier a row is filtered by: as the platform names it, or none yet. */
const carrierOf = (order) => String(order.carrier ?? '').trim();
/**
 * The product a row is filtered by: its one product, in the catalogue name, when that is
 * all the parcel holds - any quantity of it. Free gifts (the pouch, the 3 ml oil, anything
 * the catalogue marks as a gift) ride along in most parcels and are not counted, so three
 * jars of 270 caps with a pouch still read as "Moringa Capsules 270 caps". A parcel of two
 * products or more has none, and a protocol bundle counts as the bundle, not its jars.
 */
const GIFT_TITLE = /free gift|do not order|hadiah|gratis/i;
function isGiftGood(g) {
  const product = findProduct(g.sku);
  return product ? product.gift === true : GIFT_TITLE.test(g.name);
}
function soleProductOf(order) {
  const goods = boardGoods(order.lines);
  const sold = goods.filter((g) => !isGiftGood(g));
  const names = new Set((sold.length ? sold : goods).map((g) => [g.name, g.variant].filter(Boolean).join(' ')));
  return names.size === 1 ? [...names][0] : '';
}

/** Escaped: a marketplace order at what it pays out, anything else at its own total. */
function orderWorth(order) {
  if (!isMarketplace(order)) return escape(rupiah(order.total));
  if (!order.received) return '<span class="dim" title="Not read from the platform yet">&mdash;</span>';
  const text = escape(rupiah(order.received.amount));
  return order.received.estimate ? `<span title="Estimate, not paid out yet">&asymp; ${text}</span>` : text;
}

function row(order, index) {
  const stage = STAGE_META[order.stage];
  const track = order.tracking
    ? `<span class="mono">${escape(order.tracking)}</span>`
    : AWAITING_AWB.has(order.stage)
      ? '<span class="await">waiting</span>'
      : '<span class="dim">&mdash;</span>';
  return `<tr class="row" tabindex="0" role="button" aria-label="Order details ${escape(order.id)}"
    data-detail="od-${index}" data-key="${escape(`${order.channel}:${order.id}`)}" data-channel="${order.channel}" data-stage="${order.stage}">
    <td>${channelTag(order)}</td>
    <td class="mono nowrap">${escape(order.id)}</td>
    <td class="nowrap dim">${escape(dateTime(order.createdAt, order.channel))}</td>
    <td>${escape(order.buyer) || '<span class="dim">&mdash;</span>'}${order.gifts?.length
      ? `<span class="gift-mark" title="${escape(`Gift: ${giftLinesOf(order).map((g) => `${g.qty}× ${[g.name, g.variant].filter(Boolean).join(' ')}`).join(', ')}`)}">${svg('gift')}<span class="visually-hidden">Has a gift</span></span>` : ''}</td>
    <td class="num mono">${orderWorth(order)}</td>
    <td><span class="pill pill--${stage.tone}">${escape(stage.label)}</span></td>
    <td class="nowrap dim">${escape(order.carrier) || '&mdash;'}</td>
    <td class="nowrap">${track}</td>
  </tr>`;
}

/**
 * Throw away a sale that was typed in by mistake.
 *
 * Only a typed-in one. Every other order on this dashboard describes something that
 * happened on a platform whether or not we like it, and deleting our row would only make
 * it come back on the next sweep. A consignment slip entered twice describes nothing.
 */
/**
 * Correct a typed-in sale in place: every source that is a sale, not only WhatsApp (19 Oct).
 * A resend is left out.
 */
export const EDITABLE_MANUAL_SOURCES = new Set(SELLING_SOURCES);

function editButton(order, { back }) {
  if (order.channel !== 'manual' || !EDITABLE_MANUAL_SOURCES.has(String(order.source ?? '').toUpperCase())) return '';
  return `<a class="od__sync__b" href="?view=manual&amp;edit=${escape(encodeURIComponent(order.id))}&amp;back=${escape(encodeURIComponent(back))}">
    ${svg('list')}<span>Edit transaction</span></a>`;
}

function discardButton(order, { csrf, back }) {
  if (order.channel !== 'manual' || !csrf) return '';
  const isResend = String(order.source ?? '').toUpperCase() === 'RS';
  return `<form class="od__sync od__sync--bad" method="post"
      data-confirm="${isResend
        ? `Delete ${escape(order.id)}? This resend record disappears from the dashboard, and it cannot be undone.`
        : `Delete ${escape(order.id)} worth ${escape(rupiah(order.total))}? It cannot be undone.`}">
    <input type="hidden" name="csrf" value="${escape(csrf)}">
    <input type="hidden" name="action" value="discard_manual">
    <input type="hidden" name="order" value="${escape(order.id)}">
    <input type="hidden" name="view" value="orders">
    <input type="hidden" name="back" value="${escape(back)}">
    <button class="od__sync__b um__act--bad" type="submit">${svg('trash')}<span>Delete transaction</span></button>
    ${editButton(order, { back })}
    <span class="od__sync__n">${isResend
      ? 'A resend is only a record on this dashboard, so deleting it removes just that.'
      : 'A transaction typed in by hand. Deleting it removes its row from the orders list, which is where Finance reads it from.'}</span>
  </form>`;
}

/**
 * A marketplace order the team refunded: it stays in the list with the status Refunded. The
 * money goes back by hand, from Finance - nothing is sent to the platform.
 */
function refundButton(order, { csrf, back }) {
  if (order.channel === 'manual' || !csrf) return '';
  if (order.stage === 'refunded') {
    return `<div class="od__sync"><span class="od__sync__n">Refunded${order.refundedAt ? ` on ${escape(new Date(order.refundedAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }))}` : ''}${order.refundedBy ? ` by ${escape(order.refundedBy)}` : ''}. Finance books the sales return.</span></div>`;
  }
  return `<form class="od__sync od__sync--bad" method="post"
      data-confirm="Refund ${escape(order.id)} worth ${escape(rupiah(order.total))}? The order stays in the dashboard with the status Refunded, and Finance books the sales return. The money is returned by hand, not by the system. This cannot be undone.">
    <input type="hidden" name="csrf" value="${escape(csrf)}">
    <input type="hidden" name="action" value="refund_order">
    <input type="hidden" name="channel" value="${escape(order.channel)}">
    <input type="hidden" name="order" value="${escape(order.id)}">
    <input type="hidden" name="view" value="orders">
    <input type="hidden" name="back" value="${escape(back)}">
    <button class="od__sync__b um__act--bad" type="submit">${svg('trash')}<span>Refund</span></button>
    <span class="od__sync__n">Marks the order Refunded and leaves the rest of its data. Finance books the sales return.</span>
  </form>`;
}

/** 10 → "10%", 12.5 → "12,5%". */
const percentText = (n) => `${Number(n).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;

/**
 * The discount on one line, the way it was given.
 *
 * A typed-in sale remembers whether somebody wrote "20%" or "Rp50.000"; that is shown as
 * written, with what it came to beside it. A platform line only knows the rupiah.
 */
function lineDiscount(l) {
  const unit = Number(l.unitDiscount) || 0;
  if (unit <= 0) return '';
  const total = unit * (Number(l.qty) || 0);
  const how = l.discountPercent !== undefined && Number.isFinite(Number(l.discountPercent))
    ? `${escape(percentText(l.discountPercent))} &middot; ` : '';
  return `<span class="od__disc">Discount ${how}-${escape(rupiah(total))}</span>`;
}

/**
 * Which discounts the order carried and what each took off - a Shopify code, an automatic
 * discount, one given in the order editor. Older stored orders have no list until they
 * are read again; their per-line amounts are still shown above.
 */
function discountDetail(applied, discounted) {
  const rows = applied.filter((d) => d.amount > 0 || d.percent || d.fixed);
  if (rows.length === 0) return '';
  return `<ul class="od__dl" aria-label="Discount breakdown">${rows.map((d) => `<li>
    <span class="od__dl__n">${d.code ? '<span class="od__dl__t">Code</span>' : ''}<b class="mono">${escape(d.label)}</b>${
      d.shipping ? ' <span class="dim">shipping</span>' : ''}</span>
    <span class="od__dl__v">${d.percent ? escape(percentText(d.percent)) : escape(rupiah(d.fixed ?? 0))}</span>
    <b class="od__dl__a mono">-${escape(rupiah(d.amount))}</b>
  </li>`).join('')}</ul>`;
}

/**
 * The order's gifts, in its popup: what is going into the box besides what was bought,
 * and - while the parcel is still to be packed - the way to add one. The picker itself is
 * one template for the whole page (giftPicker); this only says which order it is for.
 * Nothing here is trusted by the write: it reads the order, the ledgers and the shelf again.
 */
function giftSection(order, index, { csrf, back, ctx }) {
  if (!GIFT_CHANNELS.has(order.channel)) return '';
  const gifts = giftLinesOf(order);
  const verdict = ctx ? giftEligibility(order, ctx) : { ok: false, text: '' };
  const open = Boolean(ctx && csrf && verdict.ok);
  if (!open && !gifts.length) return '';
  const key = `${order.channel}:${order.id}`;
  const units = gifts.reduce((n, g) => n + g.qty, 0);
  const label = (g) => [g.name, g.variant].filter(Boolean).join(' ');
  const pic = (sku) => ctx?.bySku?.get(sku)?.img ?? '';
  const item = (g) => `<li class="gf__i">
      <span class="gf__img">${pic(g.sku) ? `<img src="${escape(pic(g.sku))}" alt="" width="40" height="40" loading="lazy" decoding="async">` : svg('gift')}</span>
      <span class="gf__n"><b>${escape(g.name)}</b>${g.variant ? `<small>${escape(g.variant)}</small>` : ''}</span>
      <span class="gf__q mono">&times;${escape(String(g.qty))}</span>
      ${open ? `<form class="gf__rm" method="post" data-confirm-text="${escape(`Remove the gift ${g.qty}× ${label(g)} from ${order.id}? Its stock becomes available again.`)}">
        <input type="hidden" name="csrf" value="${escape(csrf)}">
        <input type="hidden" name="action" value="gift_remove">
        <input type="hidden" name="channel" value="${escape(order.channel)}">
        <input type="hidden" name="order" value="${escape(order.id)}">
        <input type="hidden" name="sku" value="${escape(g.sku)}">
        <input type="hidden" name="token" value="${escape(`${ctx.token}-r${index}-${g.sku}`.replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 64))}">
        <input type="hidden" name="view" value="orders">
        <input type="hidden" name="back" value="${escape(back)}">
        <button class="gf__x um__act--bad" type="submit" aria-label="Remove gift ${escape(label(g))}" title="Remove gift">${svg('x')}</button>
      </form>` : ''}
    </li>`;
  return `<section class="gf${gifts.length ? ' gf--has' : ''}" aria-label="Gifts for order ${escape(order.id)}">
    <header class="gf__h">
      <span class="gf__ico" aria-hidden="true">${svg('gift')}</span>
      <span class="gf__t"><b>Gifts</b><small>Goes in the parcel &middot; the buyer's bill does not change</small></span>
      ${units ? `<span class="gf__count mono">${escape(String(units))} item</span>` : ''}
    </header>
    ${gifts.length ? `<ul class="gf__list">${gifts.map(item).join('')}</ul>` : ''}
    ${open
      ? `<button class="gf__add" type="button" data-gift-open data-channel="${escape(order.channel)}" data-order="${escape(order.id)}" data-key="${escape(key)}" data-back="${escape(back)}" data-token="${escape(`${ctx.token}-a${index}`)}" aria-expanded="false">
          ${svg('plus')}<span>${gifts.length ? 'Add another gift' : 'Add a product as a gift'}</span></button>
        <div class="gf__slot" data-gift-slot></div>`
      : `<p class="gf__lock">${svg('lock')}<span>${escape(verdict.text || 'Gifts can no longer be changed')}</span></p>`}
  </section>`;
}

/**
 * The product picker, once per page: every product the shelf can measure, with what it can
 * still give. A product with nothing left is shown, greyed and unselectable, so "why is
 * the pouch not there" answers itself. Opened inside an order's popup by giftSection.
 */
function giftPicker(ctx, csrf) {
  if (!ctx || !csrf || !ctx.catalog?.length) return '';
  const tone = (n) => (n <= 0 ? 'out' : n <= 5 ? 'low' : 'ok');
  const cards = ctx.catalog.map((p) => {
    const label = [p.name, p.variant].filter(Boolean).join(' ');
    const out = p.available <= 0;
    return `<label class="gp__card${out ? ' is-out' : ''}" data-find="${escape(`${label} ${p.sku}`.toLowerCase())}"${out ? ' aria-disabled="true"' : ''}>
      <input class="gp__radio" type="radio" name="sku" value="${escape(p.sku)}" required${out ? ' disabled' : ''} data-avail="${escape(String(Math.max(0, p.available)))}" data-label="${escape(label)}">
      <span class="gp__img">${p.img ? `<img src="${escape(p.img)}" alt="" width="56" height="56" loading="lazy" decoding="async">` : svg('cube')}</span>
      <span class="gp__name"><b>${escape(p.name)}</b>${p.variant ? `<small>${escape(p.variant)}</small>` : ''}</span>
      <span class="gp__stock gp__stock--${tone(p.available)}">${out ? 'Out of stock' : `Available <b class="mono">${escape(String(p.available))}</b>`}</span>
      ${p.gift ? '<span class="gp__tag">Free gift</span>' : ''}
      <span class="gp__tick" aria-hidden="true">${svg('check')}</span>
    </label>`;
  }).join('');
  const minus = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>';
  return `<template id="gift-picker">
    <form class="gp" method="post" data-gift-form data-confirm-text="Add this gift to the order?">
      <input type="hidden" name="csrf" value="${escape(csrf)}">
      <input type="hidden" name="action" value="gift_add">
      <input type="hidden" name="channel" value="" data-gp-channel>
      <input type="hidden" name="order" value="" data-gp-order>
      <input type="hidden" name="token" value="${escape(ctx.token)}">
      <input type="hidden" name="view" value="orders">
      <input type="hidden" name="back" value="" data-gp-back>
      <div class="gp__bar">
        <label class="gp__search">${svg('search')}<input type="search" placeholder="Search products..." autocomplete="off" aria-label="Search products for the gift" data-gp-q></label>
        <button class="gp__only" type="button" aria-pressed="false" data-gp-only>Available only</button>
      </div>
      <div class="gp__grid" role="radiogroup" aria-label="Choose the gift product">${cards}</div>
      <p class="gp__none" hidden>No matching products.</p>
      <div class="gp__foot">
        <p class="gp__sel" data-gp-sel aria-live="polite">Pick one product above.</p>
        <div class="sw__step gp__step">
          <button class="sw__s" type="button" data-gp-step="-1" aria-label="Decrease quantity">${minus}</button>
          <input class="sw__q mono" name="qty" type="number" min="1" max="20" step="1" value="1" inputmode="numeric" required aria-label="Gift quantity" data-gp-qty>
          <button class="sw__s" type="button" data-gp-step="1" aria-label="Increase quantity">${svg('plus')}</button>
        </div>
        <button class="gp__go" type="submit" disabled data-gp-go>${svg('gift')}<span>Add gift</span></button>
      </div>
      <p class="gp__hint">${svg('info')}<span>Available stock = on the shelf minus orders not printed yet. Products that are out of stock cannot be picked, and stock is checked again on save.</span></p>
    </form>
  </template>`;
}

/**
 * Everything known about one order, as the popup shows it.
 *
 * Rendered with the list rather than fetched on click: the page already holds the whole
 * order, so opening it costs nothing and works with the network off. Escaping happens
 * here, once, which is why the dialog copies markup instead of parsing a data attribute.
 */
export function orderDetail(order, index, { csrf = null, back = '', gifts = null } = {}) {
  const stage = STAGE_META[order.stage];
  const lines = order.finance?.lines?.length ? order.finance.lines : (order.lines ?? []);
  const units = lines.reduce((n, l) => n + (Number(l.qty) || 0), 0);

  const field = (label, value, mono = false) => (value
    ? `<div class="od__f"><dt>${escape(label)}</dt><dd${mono ? ' class="mono"' : ''}>${escape(value)}</dd></div>`
    : '');

  // A number that is one opens a WhatsApp chat, shown in the one format every phone is
  // shown in; a masked marketplace number stays as the platform gave it.
  const phoneField = (value) => {
    const intl = phoneForWa(value);
    const link = intl ? waLink(intl) : '';
    if (!link) return field('Phone', value, true);
    return `<div class="od__f"><dt>Phone</dt><dd class="mono"><a class="od__wa" href="${escape(link)}" target="_blank" rel="noopener noreferrer" title="Chat on WhatsApp">${escape(phoneDisplay(intl))}${svg('chat')}</a></dd></div>`;
  };

  const items = lines.map((l) => `<tr>
    <td>
      <span class="od__n">${escape(l.name || l.sku)}</span>
      ${l.variant ? `<span class="od__v">${escape(l.variant)}</span>` : ''}
      <span class="od__s mono">${escape(l.sku ?? '')}</span>
      ${lineDiscount(l)}
    </td>
    <td class="num mono">${escape(String(l.qty ?? 0))}</td>
    ${l.unitPrice === undefined ? '' : `<td class="num mono">${escape(rupiah(l.unitPrice))}${
      Number(l.unitDiscount) > 0 ? `<span class="od__dp">-${escape(rupiah(l.unitDiscount))}</span>` : ''}</td>`}
    ${l.unitPrice === undefined ? '' : `<td class="num mono">${escape(rupiah((l.unitPrice - (l.unitDiscount ?? 0)) * (l.qty ?? 0)))}</td>`}
  </tr>`).join('');

  const priced = lines.some((l) => l.unitPrice !== undefined);
  const gross = lines.reduce((n, l) => n + (Number(l.unitPrice) || 0) * (Number(l.qty) || 0), 0);
  const discounted = lines.reduce((n, l) => n + (Number(l.unitDiscount) || 0) * (Number(l.qty) || 0), 0);
  const applied = order.finance?.discounts ?? [];

  return `<div id="od-${index}">
    <div class="od__head">
      ${channelTag(order)}
      <span class="pill pill--${stage.tone}">${escape(stage.label)}</span>
      <span class="od__when">${escape(dateTime(order.createdAt, order.channel))}</span>
    </div>
    ${order.editedBy ? `<p class="od__edited">${svg('warn')}<span>Edited by <b>${escape(order.editedBy)}</b> &middot; ${
      escape(dateTime(order.editedAt, order.channel))}${
      Number(order.editedTimes) > 1 ? ` &middot; ${escape(String(order.editedTimes))}&times;` : ''}</span></p>` : ''}

    <p class="od__id mono">${escape(order.id)}</p>
    ${order.resendFor?.id ? `<p class="od__ref">
      <span class="od__ref__l">Resend for</span>
      <a class="od__ref__a mono" href="?view=orders&amp;q=${escape(encodeURIComponent(order.resendFor.id))}">${escape(order.resendFor.id)}</a>
      <span class="dim">${escape(CHANNELS[order.resendFor.channel]?.label ?? order.resendFor.channel)}</span>
      ${order.finance?.wrongGoods?.value
        ? `<span class="od__ref__v">goods lost ${escape(rupiah(order.finance.wrongGoods.value))}</span>` : ''}
    </p>
    ${order.finance?.wrongGoods?.lines?.length ? `<ul class="od__wrong">${
      order.finance.wrongGoods.lines.map((l) => `<li><span>${escape(l.name || l.sku)}</span><b class="mono">${escape(String(l.qty ?? 0))}</b></li>`).join('')
    }</ul>` : ''}` : ''}

    <dl class="od__grid">
      ${field('Buyer', order.buyer)}
      ${field('Username Shopee', order.buyerUsername, true)}
      ${phoneField(order.buyerPhone)}
      ${field('Email', order.buyerEmail)}
      ${field('Courier', order.carrier)}
      ${field('Tracking', order.tracking, true)}
      ${field('Status platform', order.status)}
    </dl>
    ${order.shipTo ? `<dl class="od__grid od__grid--wide">${field('Address', order.shipTo)}</dl>` : ''}

    ${items ? `<table class="od__items">
      <thead><tr><th>Product</th><th class="num">Qty</th>${priced ? '<th class="num">Price</th><th class="num">Subtotal</th>' : ''}</tr></thead>
      <tbody>${items}</tbody>
    </table>` : ''}

    ${giftSection(order, index, { csrf, back, ctx: gifts })}

    ${discountDetail(applied, discounted)}

    <dl class="od__sum">
      <div><dt>Unit</dt><dd class="mono">${escape(String(units))}</dd></div>
      ${discounted > 0 ? `<div><dt>Goods price</dt><dd class="mono">${escape(rupiah(gross))}</dd></div>
      <div class="od__sum--disc"><dt>Discount</dt><dd class="mono">-${escape(rupiah(discounted))}</dd></div>` : ''}
      ${order.finance?.shipping ? `<div><dt>Shipping</dt><dd class="mono">${escape(rupiah(order.finance.shipping))}</dd></div>` : ''}
      ${isMarketplace(order) ? `<div><dt>Paid by buyer</dt><dd class="mono">${escape(rupiah(order.total))}</dd></div>` : ''}
      <div class="od__total"><dt>${isMarketplace(order) ? (order.received?.estimate ? 'Received (estimate)' : 'Received') : 'Total'}</dt><dd class="mono">${orderWorth(order)}</dd></div>
    </dl>

    ${discardButton(order, { csrf, back })}
    ${refundButton(order, { csrf, back })}

    <a class="od__print" target="_blank" rel="noopener"
       href="/api/invoice?channel=${escape(order.channel)}&amp;id=${escape(encodeURIComponent(order.id))}">
      ${svg('printer')}<span>Print invoice</span>
    </a>
  </div>`;
}

/**
 * The age of the oldest row behind a page, in words.
 *
 * Silent when everything is recent, because a line that always says "fine" is a line
 * nobody reads. It speaks when the data is older than the rhythm that maintains it - a
 * push, or the fifteen-minute sweep - and louder when a re-read was attempted and failed,
 * since that is the case where the screen is knowingly behind.
 */
export function ageOfData(readAt, generatedAt, settleFailed = false) {
  if (settleFailed) {
    return { tone: 'bad', text: 'the platform could not be re-read - data may be behind' };
  }
  if (!readAt) return null;
  const minutes = Math.floor((generatedAt - readAt * 1000) / 60_000);
  if (minutes < 15) return null;
  if (minutes < 120) return { tone: 'flag', text: `oldest row read ${minutes} min ago` };
  const hours = Math.round(minutes / 60);
  return { tone: 'bad', text: `oldest row read ${hours} h ago` };
}

/**
 * The 12.12 offer in the header: a countdown to 10 Dec 00:01 WITA, then "12.12 is live now"
 * until a person ends it on the Stok page (src/promo.js). The page ticks it on its own, so
 * a tab left open across midnight turns live without a reload.
 */
export function promoChip(now = Date.now()) {
  const phase = promoPhase(now);
  if (phase === 'ended') return '';
  const live = phase === 'live';
  const left = Math.max(0, PROMO.from - Math.floor(now / 1000));
  const hms = [Math.floor(left / 3600), Math.floor((left % 3600) / 60), left % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return `<span class="promo-chip${live ? ' is-live' : ''}" data-promo-from="${PROMO.from}" title="12.12 offer for Shopify orders, 10 Dec 00:01 to 14 Dec 23:59 WITA, or until the 1850 quota of Capsules 3 months">${live ? `12.12 is live now <b class="mono" title="Capsules 3 months counted toward the 1850 quota; reaching it ends 12.12">· 3M ${capsUnitsNow().toLocaleString('id-ID')}/${PROMO.caps.quota.toLocaleString('id-ID')}</b>` : `12.12 in <b class="mono" data-promo-left>${hms}</b>`}</span>`;
}

export function shell({
  title, range, errors = {}, truncated = [], maxPerPlatform, shopeeShop, generatedAt,
  view, kpis = '', body = '', hideRangeControls = false, script = '', flash = null, scope = null,
  stale = false, staleSince = null, user = null, style = '', log = false, csrf = null,
  readAt = null, settleFailed = false, actions = '', hideHead = false,
}) {
  /*
   * How old the rows are, said out loud.
   *
   * "diperbarui 08.39" is the clock this page was drawn on, and it was being read as the
   * age of the data. It is not: a worklist is drawn from our table, and a row in it can
   * be hours older than the render. Saying both, separately, is the only honest version -
   * and when a row turns out to be from another era, that is exactly what somebody needs
   * to see before they act on it.
   */
  const dataAge = ageOfData(readAt, generatedAt, settleFailed);
  const who = user
    // A role that may not open the activity log gets the same chip, but not a link to it.
    ? `<${canView(user, 'activity') ? `a class="who" href="?view=activity&amp;actor=${escape(user.id)}"` : 'span class="who"'} title="${escape(user.email)} · ${escape(ROLES[user.role]?.label ?? user.role)}">
        <span class="who__av" aria-hidden="true">${escape(initials(user.name || user.email))}</span>
        <span class="who__t"><span class="who__n">${escape(user.name || user.email)}</span><span class="who__r">${escape(ROLES[user.role]?.label ?? user.role)}</span></span>
      </${canView(user, 'activity') ? 'a' : 'span'}>`
    : '';
  const nav = viewNav(view, rangeQuery(range), user, { log });
  const presetLink = (id) => `?view=${view}&preset=${id}`;
  const self = range.preset ? presetLink(range.preset) : `?view=${view}&from=${range.from}&to=${range.to}`;

  const windows = Object.entries(PRESETS)
    .map(([id, meta]) => `<a class="win ${id === range.preset ? 'is-on' : ''}" href="${escape(presetLink(id))}">${escape(meta.label)}</a>`)
    .join('');

  const notice = flash
    ? `<div class="alert ${flash.kind === 'error' ? '' : 'alert--ok alert--toast'}"${flash.kind === 'error' ? '' : ' data-brief'} role="status">${svg(flash.kind === 'error' ? 'warn' : 'check')}<span>${escape(flash.text)}</span>${flash.kind === 'error' ? '' : `<button type="button" class="alert__x" data-dismiss aria-label="Close">${svg('x')}</button>`}</div>`
    : '';

  // Every error the operator can do something about gets the one action that helps:
  // try again. Without it the only recourse is guessing at the browser's reload button.
  const retry = `<a class="alert__btn" href="${escape(self)}${self.includes('?') ? '&' : '?'}retry=${Date.now()}">${svg('refresh')}Reload</a>`;

  const staleNote = stale
    ? `<div class="alert alert--soft">${svg('warn')}<span>Showing the last data that loaded successfully${
        staleSince ? ` (${escape(staleSince)})` : ''}. The marketplace is not responding.</span>${retry}</div>`
    : '';

  const problems = notice + staleNote + [
    ...Object.entries(errors).map(
      ([k, v]) => `<div class="alert">${svg('warn')}<span><b>${escape(k)}</b> failed to load &mdash; ${escape(v)}</span>${retry}</div>`,
    ),
    ...(truncated.length > 0
      ? [`<div class="alert alert--soft">${svg('warn')}<span>Cut off at ${maxPerPlatform} orders for ${escape(truncated.join(' and '))}. Narrow the date range to see them all.</span></div>`]
      : []),
    ...(range.clamped
      ? [`<div class="alert alert--soft">${svg('warn')}<span>The range was shortened to the 90-day maximum.</span></div>`]
      : []),
  ].join('');

  const rangeControls = hideRangeControls ? '' : `
      <nav class="wins" aria-label="Quick ranges">${windows}</nav>
      <form class="daterange" method="get" role="search" aria-label="Custom date range">
        <input type="hidden" name="view" value="${escape(view)}">
        <label class="dr__lbl" for="from">From</label>
        <input class="dr__in" id="from" name="from" type="date" value="${escape(range.from)}" max="${escape(todayWib())}">
        <label class="dr__lbl" for="to">to</label>
        <input class="dr__in" id="to" name="to" type="date" value="${escape(range.to)}" max="${escape(todayWib())}">
        <button class="dr__go" type="submit">Apply</button>
      </form>`;

  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escape(title)} &mdash; Treelogy</title>
${directPrinterFor(user) ? `<script>${directPrintEnterScript()}</script>` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="mask-icon" href="/favicon.svg" color="#526547">
<meta name="theme-color" content="#1E2A27" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#F3F4EF" media="(prefers-color-scheme: light)">
${assetHead()}
<style>
${style}
@media (prefers-reduced-motion:reduce){
  *{transition:none !important; animation:none !important}
  #nav-progress.on{opacity:1; transform:translateX(-15%)}
  .sk::after{display:none}
}
</style>
</head><body>
<div id="nav-progress"></div>
${user ? '<div id="alerts" class="alerts" aria-live="assertive" aria-label="Instant order notifications"></div>' : ''}
<dialog class="cf" id="confirm" aria-labelledby="cf-title">
  <div class="cf__box">
    <span class="cf__ico" id="cf-ico" aria-hidden="true">${svg('warn')}</span>
    <h2 class="cf__title" id="cf-title">Confirm</h2>
    <p class="cf__text" id="cf-text"></p>
    <div class="cf__row">
      <button class="cf__no" type="button" id="cf-no">Cancel</button>
      <button class="cf__yes" type="button" id="cf-yes">Continue</button>
    </div>
  </div>
</dialog>
<div id="loader" aria-hidden="true">
  <div class="wrap">
    <div class="sk sk--pill"></div>
    <div class="sk--head"><div class="sk sk--title"></div><div class="sk sk--ctl"></div></div>
    <div class="sk sk--ink"><span></span><span></span><span></span><span></span></div>
    <div class="sk--grid"><div class="sk"></div><div class="sk"></div><div class="sk"></div>
      <div class="sk"></div><div class="sk"></div><div class="sk"></div></div>
    <p class="loader__note"><span class="loader__dots" aria-hidden="true"><i></i><i></i><i></i></span><span id="loader-text">Loading…</span></p>
  </div>
</div>
${celebration(flash)}
<div class="wrap">
  <header class="top">
    <a class="brandline" href="?view=${escape(homeView(user))}" aria-label="Treelogy, go to the home page">
      <span class="logo" aria-hidden="true">T</span>
      <span class="brand__n">Treelogy</span>
    </a>
    ${promoChip()}
    ${nav.tabs}
    <div class="tools">
      ${who}
      ${can(user, 'orders') ? `<a class="iconbtn${view === 'express' ? ' is-on' : ''}" href="?view=express"
        aria-label="Instant pickup history" title="History of instant &amp; priority instant orders">${svg('bell')}</a>` : ''}
      ${user && canView(user, 'claude') ? `<a class="iconbtn${view === 'claude' ? ' is-on' : ''}" href="?view=claude"
        aria-label="Connect Claude" title="Ask Claude about Treelogy (read-only)">${svg('spark')}</a>` : ''}
      <button class="iconbtn" id="theme" type="button" aria-label="Switch light/dark theme">${svg('sun')}</button>
      <a class="iconbtn" href="${escape(self)}" aria-label="Reload data">${svg('refresh')}</a>
      <a class="iconbtn" href="?logout=1" aria-label="Log out">${svg('logout')}</a>
    </div>
  </header>

  ${hideHead ? '' : `<section class="pagehead">
    <div class="pagehead__t">
      <h1>${escape(title)}</h1>
      <p class="sub">${escape(shopeeShop?.shop_name ?? 'Treelogy Moringa')} &middot; ${escape(scope ?? range.label)} &middot; updated ${escape(new Date(generatedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zoneName() }))} ${zoneLabel()}${
      dataAge ? ` &middot; <span class="${dataAge.tone}">${escape(dataAge.text)}</span>` : ''}</p>
    </div>
    ${rangeControls || nav.actions || actions ? `<div class="pagehead__acts">${rangeControls}${nav.actions}${actions}</div>` : ''}
  </section>`}

  ${problems}

  ${kpis}

  ${body}
</div>
<script>
// The 12.12 countdown in the header turns into "12.12 is live now" on the second (promoChip).
(function () {
  var c = document.querySelector('.promo-chip[data-promo-from]');
  if (!c || c.classList.contains('is-live')) return;
  var from = Number(c.dataset.promoFrom) * 1000;
  var pad = function (n) { return String(n).padStart(2, '0'); };
  var tick = function () {
    var left = Math.max(0, Math.floor((from - Date.now()) / 1000));
    if (!left) { c.classList.add('is-live'); c.textContent = '12.12 is live now'; clearInterval(timer); return; }
    var el = c.querySelector('[data-promo-left]');
    if (el) el.textContent = pad(Math.floor(left / 3600)) + ':' + pad(Math.floor(left % 3600 / 60)) + ':' + pad(left % 60);
  };
  var timer = setInterval(tick, 1000);
  tick();
})();
(function () {
  var root = document.documentElement;
  var saved = null;
  try { saved = localStorage.getItem('omni-theme'); } catch (e) {}
  if (saved) root.setAttribute('data-theme', saved);

  var sun = ${JSON.stringify(svg('sun'))}, moon = ${JSON.stringify(svg('moon'))};
  var btn = document.getElementById('theme');
  function paint() { btn.innerHTML = root.getAttribute('data-theme') !== 'light' ? sun : moon; }
  paint();
  btn.addEventListener('click', function () {
    var next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('omni-theme', next); } catch (e) {}
    paint();
  });

  // Four marketplaces answer in seconds, and a full page navigation shows nothing until
  // they all do. Arming the skeleton on the click itself is what turns that wait from
  // "did it register?" into visible progress.
  var progress = document.getElementById('nav-progress');
  var loader = document.getElementById('loader');
  var loaderText = document.getElementById('loader-text');

  function beginNavigation(label) {
    progress.classList.add('on');
    if (label) loaderText.textContent = label;
    // A fast response should never flash a skeleton; only a wait worth explaining does.
    window.setTimeout(function () {
      if (progress.classList.contains('on')) loader.classList.add('on');
    }, 260);
  }

  function endNavigation() {
    progress.classList.remove('on');
    loader.classList.remove('on');
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest('a[href]');
    if (!link || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || link.target === '_blank') return;
    // A download never leaves this page, so a skeleton armed for it would never be put away.
    if (link.hasAttribute('download')) return;
    var href = link.getAttribute('href');
    if (!href || href.charAt(0) === '#') return;
    // mailto:, tel: and javascript: hand off to another app or run in place; the page stays
    // and a skeleton armed for them sat over it for good - the Pengguna tab's emails did.
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^https?:/i.test(href)) return;
    beginNavigation(link.classList.contains('viewtab') ? 'Loading ' + link.firstChild.textContent.trim() + '…' : 'Loading…');
  }, true);

  document.addEventListener('submit', function (e) {
    if (e.target.getAttribute('target') === '_blank') return;
    // A form whose answer is a file never navigates, so a skeleton armed here would stay
    // over the page until the next click. Same reason a download link is skipped above.
    if (e.target.hasAttribute('data-download')) return;
    beginNavigation('Saving…');
    // A listener further down the chain can still cancel this submit - every confirmation
    // on this dashboard does exactly that - and a navigation that never starts must not
    // leave a skeleton over the page forever. Checked on the next tick, by which time
    // every other handler has had its say.
    window.setTimeout(function () { if (e.defaultPrevented) endNavigation(); }, 0);
  }, true);

  // One press, one write.
  //
  // Arranging a batch takes seconds and nothing on the button changes while it does, so
  // the operator presses it again - ten times in ninety seconds, in the run that prompted
  // this. Every one of those is a real POST that ships real parcels, and the ones that
  // overlap are two shipments of the same order racing each other at the platform.
  //
  // Bound after the skeleton handler and in the bubble phase, so a confirmation dialog
  // that cancels the submit has already had its say and the button is never left dead on
  // a press that went nowhere.
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || form.hasAttribute('data-download') || form.getAttribute('target') === '_blank') return;
    var buttons = form.querySelectorAll('button[type="submit"], button:not([type])');
    window.setTimeout(function () {
      if (e.defaultPrevented) return;
      Array.prototype.forEach.call(buttons, function (button) {
        button.disabled = true;
        button.dataset.busy = '1';
      });
    }, 0);
  });

  // Coming back through history shows a cached page, and a button disabled by a submit
  // that has since finished would be a page nobody can use.
  window.addEventListener('pageshow', function () {
    progress.classList.remove('on');
    loader.classList.remove('on');
    Array.prototype.forEach.call(document.querySelectorAll('[data-busy]'), function (button) {
      button.disabled = false;
      delete button.dataset.busy;
    });
  });

  // A focused number input changes value on wheel. On a page that writes stock and
  // prices to live listings that is not a quirk, it is a silent data-entry fault: a
  // scroll past the form can turn 999999 into 1000246 with nothing on screen to say so.
  //
  // The guard sits on the input rather than the document because the value change is the
  // input's own default action, and it only engages while the field is focused - scrolling
  // the page with the mouse merely passing over an idle field still works normally.
  document.querySelectorAll('input[type="number"]').forEach(function (input) {
    input.addEventListener('wheel', function (e) {
      if (document.activeElement !== input) return;
      e.preventDefault();
      input.blur();
    }, { passive: false });
  });

  // Arrow keys stay: those are a deliberate keystroke, not a side effect of scrolling.

  /**
   * The house confirmation, in place of the browser's.
   *
   * One dialog for every irreversible button on the dashboard, so the question always
   * looks and behaves the same, and so the wording can carry the number actually about
   * to be written. Escape and the backdrop mean no, which is the safe answer.
   */
  var dialog = document.getElementById('confirm');
  var dialogText = document.getElementById('cf-text');
  var yes = document.getElementById('cf-yes');
  var no = document.getElementById('cf-no');

  function ask(text, danger) {
    if (!dialog || !dialog.showModal) return Promise.resolve(window.confirm(text));
    dialogText.textContent = text;
    dialog.classList.toggle('cf--bad', Boolean(danger));
    yes.textContent = danger ? 'Yes, continue' : 'Continue';
    return new Promise(function (resolve) {
      var done = false;
      function finish(answer) {
        if (done) return;
        done = true;
        dialog.removeEventListener('close', onClose);
        yes.removeEventListener('click', onYes);
        no.removeEventListener('click', onNo);
        dialog.removeEventListener('click', onBackdrop);
        if (dialog.open) dialog.close();
        resolve(answer);
      }
      function onYes() { finish(true); }
      function onNo() { finish(false); }
      function onClose() { finish(false); }
      function onBackdrop(e) { if (e.target === dialog) finish(false); }

      yes.addEventListener('click', onYes);
      no.addEventListener('click', onNo);
      dialog.addEventListener('close', onClose);
      dialog.addEventListener('click', onBackdrop);
      dialog.showModal();
      // The cautious option takes the focus, so a held Enter cannot answer yes for you.
      no.focus();
    });
  }
  window.treelogyConfirm = ask;

  /* A refusal, not a question: one button, same dialog. */
  var cfTitle = document.getElementById('cf-title');
  window.treelogyNotice = function (title, lines) {
    if (!dialog || !dialog.showModal) { window.alert(title + ' - ' + lines.join('; ')); return Promise.resolve(); }
    var oldTitle = cfTitle.textContent;
    cfTitle.textContent = title;
    dialogText.textContent = '';
    lines.forEach(function (l, i) { if (i) dialogText.appendChild(document.createElement('br')); dialogText.appendChild(document.createTextNode(l)); });
    dialog.classList.add('cf--bad');
    no.hidden = true; yes.textContent = 'OK';
    return new Promise(function (resolve) {
      function finish() {
        yes.removeEventListener('click', finish); dialog.removeEventListener('close', finish);
        if (dialog.open) dialog.close();
        no.hidden = false; cfTitle.textContent = oldTitle; resolve();
      }
      yes.addEventListener('click', finish); dialog.addEventListener('close', finish);
      dialog.showModal(); yes.focus();
    });
  };

  // A green note is a receipt, not a warning: two seconds on screen, then it leaves, and
  // its query flag goes with it so a reload does not bring it back. Errors stay put.
  Array.prototype.forEach.call(document.querySelectorAll('.alert[data-brief]'), function (note) {
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var gone = false;
    // Fixed to the window, not to whichever wrapper happens to hold it.
    if (note.classList.contains('alert--toast')) document.body.appendChild(note);
    function leave() {
      if (gone) return; gone = true;
      note.classList.add('is-going');
      window.setTimeout(function () { if (note.parentNode) note.parentNode.removeChild(note); }, calm ? 0 : 230);
    }
    var timer = window.setTimeout(leave, 2000);
    // Held while the pointer rests on it, so a long message can be read to the end.
    note.addEventListener('mouseenter', function () { window.clearTimeout(timer); });
    note.addEventListener('mouseleave', function () { timer = window.setTimeout(leave, 2500); });
    var x = note.querySelector('[data-dismiss]');
    if (x) x.addEventListener('click', leave);
  });
  try {
    var addr = new URL(window.location.href);
    if (addr.searchParams.has('done')) {
      addr.searchParams.delete('done');
      window.history.replaceState(null, '', addr.pathname + addr.search + addr.hash);
    }
  } catch (e) {}

  // The celebration closes itself, on a click, on Escape or Enter, and takes its own
  // query flag out of the address bar so a reload or the back button cannot replay it.
  var yay = document.getElementById('yay');
  if (yay) {
    var yayOk = document.getElementById('yay-ok');
    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var yayGone = false;
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (e) {}
    try {
      var here = new URL(window.location.href);
      if (here.searchParams.has('yay')) {
        here.searchParams.delete('yay');
        window.history.replaceState(null, '', here.pathname + here.search + here.hash);
      }
    } catch (e) {}
    function yayClose() {
      if (yayGone) return;
      yayGone = true;
      yay.classList.add('is-out');
      window.setTimeout(function () { if (yay.parentNode) yay.parentNode.removeChild(yay); }, calm ? 0 : 280);
    }
    yayOk.addEventListener('click', yayClose);
    yay.addEventListener('click', function (e) { if (e.target === yay) yayClose(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' || e.key === 'Enter') yayClose(); });
    window.setTimeout(yayClose, calm ? 1800 : 3200);
  }

  /*
   * Everything that asks before it writes, asked in one place.
   *
   * The question can sit on the form or on the button that submitted it - "Hapus Dewi?"
   * belongs to the delete button, not to the row - so the submitter is checked first.
   * {v} is replaced with the number the form is about to write, because "save 0" and
   * "save 240" deserve different answers.
   */
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (form.dataset.confirmed === '1') { form.dataset.confirmed = ''; return; }

    var submitter = e.submitter;
    var text = (submitter && submitter.dataset.confirmText) || form.dataset.confirmText || form.dataset.confirm;
    if (!text) return;

    var field = form.querySelector('input[type="number"]');
    e.preventDefault();
    ask(text.replace('{v}', field ? field.value : ''), Boolean(submitter && submitter.classList.contains('um__act--bad')))
      .then(function (ok) {
        if (!ok) return;
        form.dataset.confirmed = '1';
        if (form.requestSubmit) form.requestSubmit(submitter || undefined);
        else form.submit();
      });
  });
})();

/*
 * The doorbell.
 *
 * Everything else on this dashboard is pulled - a page opened, a list read. That is right
 * for almost all of it and wrong for an instant order, where the channel dispatches a
 * driver and the useful window is minutes. So one connection is held open and the server
 * speaks first.
 *
 * EventSource, not a poll and not a websocket: it reconnects by itself, replays the last
 * id it saw so a dropped connection costs nothing, and needs no upstream channel. Only
 * for a signed-in page; the login screen has nothing to be told.
 */
${can(user, 'orders') ? `(function () {
  if (!window.EventSource) return;
  var box = document.getElementById('alerts');
  if (!box) return;

  var SEEN = 'treelogy.alert.seen';
  function seen() { try { return Number(localStorage.getItem(SEEN)) || 0; } catch (e) { return 0; } }
  function remember(id) { try { localStorage.setItem(SEEN, String(id)); } catch (e) {} }

  function card(a) {
    var d = a.data || {};
    var el = document.createElement('article');
    el.className = 'al al--' + (a.tone || 'act');
    el.setAttribute('role', 'alert');
    /*
     * Escaped where it is built, not where it is used.
     *
     * A buyer's name is typed by a stranger on a marketplace and arrives here verbatim.
     * The first cut of this interpolated the value straight into innerHTML so that the
     * "3 item" separator could be an entity, and a headless-browser check caught
     * "Dewi <b>x</b>" rendering as markup. Every value is escaped as it goes into the
     * row, and only the separator - which this file wrote - is markup.
     */
    var rows = [
      d.courier ? ['Courier', esc(d.courier)] : null,
      d.buyer ? ['Buyer', esc(d.buyer)] : null,
      d.total ? ['Value', esc(d.total) + (d.items ? ' &middot; ' + esc(d.items) + ' item' : '')] : null,
      d.placedAt ? ['Placed', esc(d.placedAt) + ' WITA'] : null,
    ].filter(Boolean);

    el.innerHTML =
      '<div class="al__top"><span class="al__tag">' + esc(d.channelName || '') + '</span>' +
      '<span class="al__id">' + esc(d.id || '') + '</span>' +
      '<button type="button" class="al__x" aria-label="Close">&times;</button></div>' +
      '<h3 class="al__h">' + esc(a.title || '') + '</h3>' +
      '<dl class="al__d">' + rows.map(function (r) {
        return '<dt>' + esc(r[0]) + '</dt><dd>' + r[1] + '</dd>';
      }).join('') + '</dl>' +
      (samePath(a.href) ? '<a class="al__go" href="' + esc(a.href) + '">Open label list</a>' : '') +
      (blockedSound() ? '<button type="button" class="al__snd">🔔 Enable sound</button>' : '');

    el.querySelector('.al__x').addEventListener('click', function () { close(el); });
    var snd = el.querySelector('.al__snd');
    if (snd) snd.addEventListener('click', function () { unlock(); chime(); });
    return el;
  }

  /*
   * A path on this site, and nothing else.
   *
   * Written without a regular expression on purpose: this whole block is emitted from a
   * template literal, which eats backslashes, and a pattern like /^\/[\w-]*$/ arrives in
   * the browser as something that does not parse. That cost an evening once already over
   * an emoji filter; two character checks cannot be mangled. "//evil.com" is rejected
   * too - it starts with a slash and is somebody else's host.
   */
  function samePath(href) {
    var v = String(href == null ? '' : href);
    return v.charAt(0) === '/' && v.charAt(1) !== '/';
  }

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function close(el) {
    stopAlarm(el);
    el.classList.add('is-out');
    // Counted after the removal, not before it: the card is still in the box while it
    // animates out, so a title recounted here would keep showing the one just dismissed.
    setTimeout(function () { el.remove(); retitle(); }, 260);
  }

  /*
   * The sound, and the reason it is not one beep.
   *
   * The problem this exists for is a packer who does not notice, and then a Gojek driver
   * is standing at the bench. A popup only works on somebody who happens to be looking at
   * the screen; a single chime only works on somebody who happens to be in the room at
   * that second. So an instant order chimes on arrival and keeps chiming every eight
   * seconds until the card is dismissed or a minute has passed - a minute being about how
   * long it takes a driver to arrive once the platform has dispatched one.
   */
  var ac = null;
  function audio() {
    if (ac) return ac;
    var Ctor = window.AudioContext || window.webkitAudioContext;
    if (!Ctor) return null;
    try { ac = new Ctor(); } catch (e) { ac = null; }
    return ac;
  }

  /*
   * A browser will not make a sound on a page nobody has touched, and a dashboard left
   * open on a bench is exactly such a page. The context is resumed on the first click or
   * key anywhere, which costs the operator nothing and usually happens long before the
   * first parcel. Until it does, the card carries a button that says so, because silence
   * the operator cannot explain is worse than no sound at all.
   */
  function clearSoundButtons() {
    var blocked = document.querySelectorAll('.al__snd');
    for (var i = 0; i < blocked.length; i++) blocked[i].remove();
  }
  function unlock() {
    var a = audio();
    if (!a) return;
    // resume() is a promise, so the context is still 'suspended' for a tick after the
    // click that unlocked it. Clearing only synchronously left "Aktifkan suara" sitting
    // on a card whose sound was already working - which reads as a fault that is not one.
    if (a.state === 'suspended') {
      var resumed = a.resume();
      if (resumed && resumed.then) resumed.then(clearSoundButtons, function () {});
    }
    clearSoundButtons();
  }
  document.addEventListener('pointerdown', unlock, { once: false, passive: true });
  document.addEventListener('keydown', unlock, { once: false, passive: true });

  function blockedSound() {
    var a = audio();
    return !a || a.state !== 'running';
  }

  /** Two notes a fifth apart, twice - deliberately unlike a notification anybody ignores. */
  function chime() {
    var a = audio();
    if (!a || a.state !== 'running') return;
    var now = a.currentTime;
    var notes = [880, 1318.5, 880, 1318.5];
    for (var i = 0; i < notes.length; i++) {
      var at = now + i * 0.18;
      var osc = a.createOscillator();
      var gain = a.createGain();
      osc.type = 'triangle';
      osc.frequency.value = notes[i];
      // An envelope rather than a square start: a click at full volume reads as a fault.
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.35, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      osc.connect(gain);
      gain.connect(a.destination);
      osc.start(at);
      osc.stop(at + 0.18);
    }
  }

  var alarms = [];
  // Three chimes and then quiet, at the operator's request: the card stays on screen, the
  // sound does not go on for a minute.
  var MAX_RINGS = 3;
  function startAlarm(el) {
    chime();
    var rings = 1;
    var timer = setInterval(function () {
      rings += 1;
      if (rings > MAX_RINGS || !el.isConnected) { stopAlarm(el); return; }
      chime();
    }, 8000);
    alarms.push({ el: el, timer: timer });
  }
  function stopAlarm(el) {
    for (var i = alarms.length - 1; i >= 0; i--) {
      if (alarms[i].el !== el) continue;
      clearInterval(alarms[i].timer);
      alarms.splice(i, 1);
    }
  }

  /*
   * The tab title, for the packer who is on another tab entirely.
   *
   * The popup and the chime both assume this window is the one in front. Often it is not -
   * the bench has a browser open on the label page and somebody is in Seller Centre. A
   * counted title is the one signal that survives that.
   */
  var plainTitle = document.title;
  function retitle() {
    var n = box.children.length;
    document.title = n > 0 ? '(' + n + ') PICKUP - ' + plainTitle : plainTitle;
  }

  function show(a) {
    // A deploy's own check travels this stream so that the stream is what gets checked.
    // It is proved on the wire, not on a screen, so it never becomes a popup.
    if (a.kind === 'smoke') { if (a.id > 0) remember(a.id); return; }
    // Oldest at the bottom: a burst reads top-down in the order it arrived, and the one
    // that just landed is where the eye already is.
    var el = card(a);
    box.insertBefore(el, box.firstChild);
    // Trimmed rather than stacked forever. Six is more than anyone reads at once.
    while (box.children.length > 6) {
      stopAlarm(box.lastChild);
      box.lastChild.remove();
    }
    if (a.id > 0) remember(a.id);
    startAlarm(el);
    retitle();
    // Deliberately not auto-dismissed. A parcel does not stop needing packing because
    // nobody was looking at the screen for eight seconds.
  }

  /*
   * The bell in the top bar, and why it is not the CLI command it replaces.
   *
   * Whether the popup appears is a question about this codebase. Whether anybody hears it
   * is a question about the machine on the packing bench - its speakers, its volume, and
   * whether the browser has been touched since the tab was opened - and only the person
   * standing at that bench can answer it. Asking them to open a terminal to find out was
   * never going to happen, and the command itself only works where the production store
   * is, which is not their laptop.
   *
   * So the test is entirely local to this page: it draws a card and rings, touching no
   * server and no store. It proves the one thing that was ever in doubt.
   */
  /*
   * The bell tests the pipe, not this page.
   *
   * Drawing a card locally would answer "do the speakers work" and nothing else. The
   * question an operator has is whether an alert *arrives*, and that spans the server,
   * the store, the event stream and nginx - none of which can be tested from inside the
   * page. So the press asks the server to raise a real alert, and what comes back comes
   * back the way a Shopee pickup would: down the same stream, into the same card.
   *
   * If nothing arrives, that is the answer. A local card drawn as a consolation would
   * hide exactly the failure the operator pressed the button to find.
   */
  var test = document.getElementById('alerttest');
  if (test) test.addEventListener('click', function () {
    unlock();
    test.disabled = true;
    var arrived = false;
    var before = box.children.length;

    var body = new URLSearchParams();
    body.set('csrf', test.getAttribute('data-csrf') || '');

    fetch('/api/alert-test', { method: 'POST', body: body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); })
      .catch(function (e) { note('Failed to request the test: ' + e.message); })
      .then(function () {
        // Five seconds covers the stream's own poll, which is the slow path.
        setTimeout(function () {
          test.disabled = false;
          if (!arrived && box.children.length === before) {
            note('The test was sent but no alert came back - the notification path has a problem.');
          }
        }, 5000);
      });

    var watch = setInterval(function () {
      if (box.children.length > before) { arrived = true; clearInterval(watch); }
    }, 200);
    setTimeout(function () { clearInterval(watch); }, 6000);
  });

  function note(text) {
    show({ id: 0, tone: 'warn', title: text, data: { channelName: 'Uji', id: '-' } });
  }

  var src = new EventSource('/api/events?since=' + seen());
  src.addEventListener('alert', function (e) {
    try { show(JSON.parse(e.data)); } catch (err) {}
  });
  // The dashboard was closed for maintenance (src/maintenance.js): leave for the closed
  // page at once, so nobody keeps clicking a screen that no longer saves anything.
  src.addEventListener('maintenance', function () {
    try { src.close(); } catch (err) {}
    location.replace('/');
  });
})();` : ''}
</script>
${script ? `<script>
${script}
</script>` : ''}
</body></html>`;
}

/**
 * 12.12 so far, over the whole offer rather than the range on screen (src/omni.js
 * summarizePromo): revenue of the orders holding an offer pack, and the units of each
 * pack. It keeps itself current while the page is open (PROMO_STRIP_SCRIPT).
 */
export function promoStrip(promo) {
  if (!promo) return '';
  const metric = (key, value, label, title) => `<div class="p12s__m" title="${escape(title)}">
      <b class="p12s__v" data-p12="${key}">${escape(value)}</b><span class="p12s__l">${label}</span></div>`;
  const units = (n) => Number(n || 0).toLocaleString('id-ID');
  return `<section class="p12s" aria-label="12.12 so far">
    <span class="p12s__tag">12.12</span>
    ${metric('revenue', rupiah(promo.revenue), `12.12 revenue &middot; <i data-p12="orders">${units(promo.orders)}</i> orders`, 'Paid Shopify orders holding a 12.12 pack, since 10 Dec 00:01 WITA, whatever range is chosen above')}
    ${metric('caps', units(promo.units.caps), `Capsules 270 sold &middot; quota ${units(PROMO.caps.quota)}`, 'Capsules 3 months (OMC-270-001) units in paid 12.12 orders')}
    ${metric('io', units(promo.units.io), 'Inside Out sold', 'Inside Out Protocol and Inside Out 60 Days units in paid 12.12 orders')}
    <span class="p12s__at">live &middot; <i data-p12="at">${escape(clockWib(promo.at))}</i></span>
  </section>`;
}
function clockWib(ms) {
  return new Date(Number(ms) || Date.now()).toLocaleTimeString('en-GB', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
}
const PROMO_STRIP_SCRIPT = `
(function () {
  var strip = document.querySelector('.p12s');
  if (!strip || !window.fetch) return;
  var put = function (key, text) { var el = strip.querySelector('[data-p12="' + key + '"]'); if (el && el.textContent !== text) el.textContent = text; };
  var n = function (v) { return Number(v || 0).toLocaleString('id-ID'); };
  var clock = ${clockWib.toString()};
  var pull = function () {
    if (document.hidden) return;
    fetch('/api/dashboard?view=orders&promo1212=1', { credentials: 'same-origin', headers: { Accept: 'application/json' } })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
      .then(function (p) {
        put('revenue', 'Rp' + n(p.revenue));
        put('orders', n(p.orders));
        put('caps', n(p.units && p.units.caps));
        put('io', n(p.units && p.units.io));
        put('at', clock(p.at));
      })
      .catch(function () {});
  };
  // Twenty seconds: the orders behind it are cached for fifteen, so asking faster only
  // reads the same answer again.
  setInterval(pull, 20000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) pull(); });
})();
`;

/**
 * Orders view. `orders` is the filtered list for the range; `summary` is over the whole
 * range, so the cards and the chip counts keep describing the period while the table
 * shows one page of what the filters left. Filters and page live in the URL.
 *
 * @param {{filter?: {channel?: string, stage?: string, q?: string}, paging?: {page: number, perPage: number}, baseQuery?: string}} extra
 */
export function renderDashboard({
  orders, summary, errors, range, truncated = [], maxPerPlatform, shopeeShop, generatedAt,
  filter = {}, searching = false, refundCounts = null, paging = { page: 1, perPage: DEFAULT_PER_PAGE }, baseQuery = '', user = null, flash = null, csrf = null, swap = null, gifts = null, promo = null }) {
  // The popup's picture of each gift comes from the same catalogue the picker shows.
  const giftCtx = gifts ? { ...gifts, bySku: new Map((gifts.catalog ?? []).map((p) => [p.sku, p])) } : null;
  const { all, byChannel } = summary;
  const inTransit = all.stages.shipping;
  const channel = CHANNELS[filter.channel] || filter.channel === MANUAL_CHANNEL.id ? filter.channel : 'all';
  const stage = STAGES.includes(filter.stage) ? filter.stage : 'all';
  const q = String(filter.q ?? '').trim();

  // A chip is a link to the same view with one filter changed and the page reset.
  const link = (changes) => {
    const params = new URLSearchParams(baseQuery);
    for (const [k, v] of Object.entries(changes)) {
      if (v === 'all' || v === '') params.delete(k);
      else params.set(k, v);
    }
    return `?${params.toString()}`;
  };
  const chip = (label, on, href, accent = '') =>
    `<a class="chip ${on ? 'is-on' : ''}" href="${escape(href)}"${accent ? ` style="--chip:${accent}"` : ''}${on ? ' aria-current="true"' : ''}>${label}</a>`;

  const filters = [
    chip('All channels', channel === 'all', link({ channel: 'all' })),
    ...Object.keys(CHANNELS).map((id) => chip(escape(CHANNELS[id].label), channel === id, link({ channel: id }), CHANNELS[id].accent)),
    // Typed-in sales get a chip but no card: there is nothing to pull or ship for them.
    chip(escape(MANUAL_CHANNEL.label), channel === MANUAL_CHANNEL.id, link({ channel: MANUAL_CHANNEL.id }), MANUAL_CHANNEL.accent),
  ].join('');

  // Stage counts follow the channel chip, so "Siap kirim 11" means eleven on Shopee when
  // Shopee is selected, not eleven across the shop.
  const stages = channel === 'all' ? all.stages : (byChannel[channel]?.stages ?? {});
  // Refunded counts every refund, of any date (the others count the range on screen).
  const refundN = refundCounts ? (channel === 'all' ? refundCounts.all : (refundCounts.byChannel?.[channel] ?? 0)) : (stages.refunded ?? 0);
  const countOf = (s) => (s === 'refunded' ? refundN : stages[s] ?? 0);
  const stageChips = [
    chip('All statuses', stage === 'all', link({ stage: 'all' })),
    ...STAGES.filter((s) => countOf(s) > 0 || (s === 'refunded' && stage === 'refunded')).map(
      (s) => chip(`${escape(STAGE_META[s].label)} <b>${countOf(s)}</b>`, stage === s, link({ stage: s })),
    ),
  ].join('');

  // Everything but the search box travels as hidden fields, so submitting keeps the
  // range and the chips and only changes the query.
  const searchHidden = [...new URLSearchParams(baseQuery)]
    // A new search starts clean: the chips and the page are left behind (the date range is
    // kept for the rest of the dashboard, but a search does not use it).
    .filter(([k]) => !['q', 'channel', 'stage', 'page'].includes(k))
    .map(([k, v]) => `<input type="hidden" name="${escape(k)}" value="${escape(v)}">`)
    .join('');

  const paged = paginate(orders, paging);
  const noun = orders.fuzzy ? 'similar orders' : q || channel !== 'all' || stage !== 'all' ? 'matching orders' : 'orders';

  return shell({ user, flash,
    csrf,
    title: 'Omnichannel Orders',
    range, errors, truncated, maxPerPlatform, shopeeShop, generatedAt,
    view: 'orders',
    kpis: `<section class="kpis" aria-label="Summary">
    ${kpiCard({ iconName: 'wallet', label: 'Revenue', value: rupiah(all.received) })}
    ${kpiCard({ iconName: 'cube', label: 'Orders', value: String(all.count) })}
    ${kpiCard({ iconName: 'bell', label: 'Needs action', value: String(all.actionable), tone: all.actionable > 0 ? 'is-act' : '' })}
    ${kpiCard({ iconName: 'truck', label: 'In transit', value: String(inTransit) })}
  </section>`,
    body: `${promoStrip(promo)}<section class="chs" aria-label="Per channel">
    ${Object.keys(CHANNELS).map((id) => channelCard(id, byChannel[id])).join('')}
  </section>

  <section class="panel" aria-label="Order list">
    <div class="filters">
      ${filters}
      <form class="searchform" method="get" role="search">
        ${searchHidden}
        <input class="search" id="q" name="q" type="search" value="${escape(q)}" aria-label="Search orders by order ID, buyer, phone number or tracking number" placeholder="Search order ID, buyer, phone, tracking..." autocomplete="off">
        <button type="submit" aria-label="Search">${svg('search')}</button>
        ${q ? `<a class="chip" href="${escape(link({ q: '' }))}">Clear search</a>` : ''}
      </form>
    </div>
    <div class="filters">
      ${stageChips}
      <button class="exbtn" type="button" id="ex-open" aria-haspopup="dialog">${svg('export')}Export</button>
    </div>
${stage === 'refunded' && !searching ? `<div class="alert alert--soft fz" role="status">${svg('search')}<span>Showing refunded orders from all dates.</span></div>` : ''}
${searching && !orders.fuzzy ? `<div class="alert alert--soft fz" role="status">${svg('search')}<span>Searching all dates for <b>${escape(q)}</b> - channel, status and date filters are not applied.</span></div>` : ''}
${orders.fuzzy ? `<div class="alert alert--soft fz" role="status">${svg('search')}<span>Nothing matches <b>${escape(q)}</b> exactly - here are the ${orders.length} closest orders, nearest first.</span></div>` : ''}
        ${pager(paged, { baseQuery, noun }).replace('class="pager"', 'class="pager pager--top"')}
    <div class="scroll">
      ${paged.total ? `<table>
        <thead><tr>
          <th>Channel</th><th>Order ID</th><th>Time</th><th>Buyer</th>
          <th class="num">Total</th><th>Status</th><th>Courier</th><th>Tracking</th>
        </tr></thead>
        <tbody id="rows">${paged.items.map((o, i) => row(o, i)).join('')}</tbody>
      </table>` : '<p class="empty">No orders match the filter.</p>'}
    </div>
    <div id="od-store" hidden>${paged.items.map((o, i) => orderDetail(o, i, { csrf, back: baseQuery, gifts: giftCtx })).join('')}</div>
    ${giftPicker(giftCtx, csrf)}
    <dialog class="od" id="od">
      <button class="od__x" type="button" id="od-close" aria-label="Close">${svg('x')}</button>
      <div id="od-body"></div>
    </dialog>
    ${swapDialog(swap, csrf)}
    ${pager(paged, { baseQuery, noun })}
    <div class="foot">
      <span>${idNumber(all.count)} orders in this range</span>
      <span>Times follow each platform's own clock</span>
    </div>
  </section>

  ${exportDialog(range)}`,
    style: ORDER_DETAIL_STYLE + EXPORT_STYLE,
    script: ORDER_DETAIL_SCRIPT + EXPORT_SCRIPT + (promo ? PROMO_STRIP_SCRIPT : ''),
  });
}

/**
 * The stock swap offered once a resend is saved. Every number is a proposal: a person who
 * knows what is really on the shelf changes it, and a zero leaves that line out.
 */
function swapDialog(swap, csrf) {
  if (!swap) return '';
  const count = (n) => Number(n).toLocaleString('id-ID');
  const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${count(Math.abs(n))}`;
  const sum = (lines) => lines.reduce((n, line) => n + line.qty, 0);
  const minus = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12"/></svg>';
  const arrow = '<svg class="ico sw__to" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const rows = (lines, code, qty, sign) => lines.map((line, index) => `<div class="sw__row">
      <label class="sw__n" for="sw-${qty}-${index}">${escape(line.name)}<small class="mono">${escape(line.code)}</small></label>
      <div class="sw__step">
        <button class="sw__s" type="button" data-sw-step="-1" aria-label="Decrease ${escape(line.name)}">${minus}</button>
        <input type="hidden" name="${code}" value="${escape(line.code)}">
        <input class="sw__q mono" id="sw-${qty}-${index}" name="${qty}" type="number" min="0" max="100000" step="1" inputmode="numeric" required value="${escape(String(line.qty))}" data-sw-qty data-code="${escape(line.code)}" data-sign="${sign}">
        <button class="sw__s" type="button" data-sw-step="1" aria-label="Add ${escape(line.name)}">${svg('plus')}</button>
      </div>
      <small class="sw__u">${escape(line.uom ?? '')}</small>
    </div>`).join('');
  const part = (tone, title, lines, code, qty, sign, empty) => `<section class="sw__sec sw__sec--${tone}" data-sw-sec data-sign="${sign}">
      <header class="sw__h"><h3>${title}</h3><b class="mono" data-sw-sum>${lines.length ? signed(sign * sum(lines)) : ''}</b></header>
      ${lines.length ? rows(lines, code, qty, sign) : `<p class="sw__e">${empty}</p>`}
    </section>`;

  // What the shelf ends up holding: one line per item, however many parts it appears in.
  const result = new Map();
  const tally = (lines, sign) => {
    for (const line of lines) {
      const row = result.get(line.code) ?? { ...line, net: 0 };
      row.net += sign * line.qty;
      result.set(line.code, row);
    }
  };
  tally(swap.back, 1);
  tally(swap.out, -1);
  const outcome = [...result.values()].map((row) => {
    const after = (row.now ?? 0) + row.net;
    return `<li class="sw__r${after < 0 ? ' is-short' : ''}" data-sw-res="${escape(row.code)}" data-now="${escape(String(row.now ?? 0))}">
      <span class="sw__rn">${escape(row.name)}</span>
      <span class="sw__rv mono">${count(row.now ?? 0)} ${arrow} <b data-sw-after>${count(after)}</b></span>
      <span class="sw__rd mono" data-sw-delta>${signed(row.net)}</span>
    </li>`;
  }).join('');

  return `<dialog class="od sw" id="swapdlg" aria-labelledby="sw-title">
    <div>
      <h2 class="sw__t" id="sw-title">Adjust warehouse stock</h2>
      <p class="sw__p">Resend for order <b class="mono">${escape(swap.orderId)}</b>. Check the quantities and change them if needed.</p>
      <form method="post" data-sw-form>
        <input type="hidden" name="csrf" value="${escape(csrf ?? '')}">
        <input type="hidden" name="view" value="orders">
        <input type="hidden" name="action" value="wh_swap">
        <input type="hidden" name="resend" value="${escape(swap.resendId)}">
        ${part('in', 'Stock in: back to the shelf', swap.back, 'bcode', 'bqty', 1, 'This order was not recorded as leaving the warehouse.')}
        ${part('out', 'Stock out: wrong goods sent', swap.out, 'ocode', 'oqty', -1, 'No warehouse item matches the wrong goods sent.')}
        ${swap.unknown.length ? `<p class="sw__w">${svg('warn')}<span>No product contents yet, so not counted: ${escape(swap.unknown.join(', '))}</span></p>` : ''}
        ${outcome ? `<section class="sw__res" aria-live="polite"><h3 class="sw__rh">Stock after adjustment</h3><ul>${outcome}</ul></section>` : ''}
        <p class="sw__p sw__note">The resend goods are deducted from stock when its label is printed, like any other order.</p>
        <div class="sw__go">
          <button class="sw__b" type="button" data-swap-skip>Skip</button>
          <button class="sw__b sw__b--go" type="submit">${svg('check')}<span>OK, update stock</span></button>
        </div>
      </form>
    </div>
  </dialog>`;
}

/* --- the export sheet: what to take away, over which days, from which channels --- */

/**
 * The one place on this page that produces a file instead of a screen.
 *
 * Three decisions, in the order somebody makes them: what the rows should be, which days
 * to cover, and which channels count. Everything is a real radio or checkbox, so the
 * whole thing works without JavaScript and reads correctly to a screen reader; the script
 * only adds the conveniences - the quick date chips, the "all channels" toggle, and
 * keeping the page's loading skeleton out of the way of a download that never navigates.
 *
 * The dates are the range, always, rather than a preset with dates beside it that quietly
 * override each other. A chip sets the two inputs and that is all it does, so what the
 * form will send is on screen at every moment.
 */
function exportDialog(range) {
  const today = businessToday();
  const from = range?.from ?? today;
  const to = range?.to ?? today;

  const dataset = Object.values(DATASETS).map((spec, index) => `
    <label class="ex__pick">
      <input type="radio" name="dataset" value="${escape(spec.id)}"${spec.id === DEFAULT_DATASET ? ' checked autofocus' : ''}>
      <span class="ex__pickb">
        <span class="ex__pickt">${escape(spec.label)}</span>
        <span class="ex__pickh">${escape(spec.hint)}</span>
      </span>
    </label>`).join('');

  const channels = EXPORT_CHANNELS.map((meta) => `
    <label class="ex__ch" style="--chip:${meta.accent}">
      <input type="checkbox" name="channel" value="${escape(meta.id)}" checked data-ch>
      <span>${escape(meta.label)}</span>
    </label>`).join('');

  // Grouped the way the shelf is, because twenty-five checkboxes in catalogue order is a
  // list nobody reads. Every one starts ticked: the common export is all of them, and a
  // filter you have to switch on is a filter that gets forgotten.
  const byGroup = new Map();
  for (const product of EXPORT_PRODUCTS) {
    if (!byGroup.has(product.category)) byGroup.set(product.category, []);
    byGroup.get(product.category).push(product);
  }
  const products = [...byGroup.entries()].map(([group, items]) => `
    <div class="ex__grp">
      <span class="ex__grpt">${escape(PRODUCT_GROUPS[group] ?? group)}</span>
      <div class="ex__chs">${items.map((product) => `
        <label class="ex__ch ex__ch--p">
          <input type="checkbox" name="product" value="${escape(product.sku)}" checked data-pr>
          <span>${escape(product.name)}${product.variant ? ` <small>${escape(product.variant)}</small>` : ''}</span>
        </label>`).join('')}</div>
    </div>`).join('');

  const quick = [['Today', 0], ['7 days', 6], ['30 days', 29], ['90 days', 89]]
    .map(([label, back]) => `<button class="ex__q" type="button" data-back="${back}">${label}</button>`).join('');

  return `<dialog class="ex" id="export" aria-labelledby="ex-title">
  <form class="ex__box" method="get" action="/api/export" data-download>
    <button class="od__x" type="button" id="ex-x" aria-label="Close">${svg('x')}</button>
    <span class="ex__ico" aria-hidden="true">${svg('export')}</span>
    <h2 class="ex__title" id="ex-title">Export data</h2>
    <p class="ex__text">The filters on this page are not carried over &mdash; choose what to export yourself.</p>

    <fieldset class="ex__set">
      <legend class="ex__leg">File contents</legend>
      <div class="ex__picks">${dataset}</div>
    </fieldset>

    <fieldset class="ex__set">
      <legend class="ex__leg">Date range</legend>
      <div class="ex__quick">${quick}</div>
      <div class="ex__dates">
        <label>From <input type="date" name="from" id="ex-from" value="${escape(from)}" max="${escape(today)}" required></label>
        <label>to <input type="date" name="to" id="ex-to" value="${escape(to)}" max="${escape(today)}" required></label>
      </div>
      <p class="ex__note">Up to 90 days. A longer range is cut from the end date.</p>
    </fieldset>

    <fieldset class="ex__set">
      <legend class="ex__leg">Channels</legend>
      <div class="ex__chs">${channels}</div>
      <label class="ex__all"><input type="checkbox" id="ex-all" checked><span>All channels</span></label>
    </fieldset>

    <fieldset class="ex__set">
      <legend class="ex__leg">Products</legend>
      <div class="ex__prs scroll">${products}</div>
      <label class="ex__all"><input type="checkbox" id="ex-allp" checked><span>All products</span></label>
    </fieldset>

    <fieldset class="ex__set">
      <legend class="ex__leg">Format</legend>
      <div class="ex__seg">
        <label><input type="radio" name="format" value="xlsx" checked><span>XLSX<small>Excel, ready to pivot</small></span></label>
        <label><input type="radio" name="format" value="csv"><span>CSV<small>Text, for other tools</small></span></label>
      </div>
    </fieldset>

    <div class="ex__row">
      <button class="pu__no" type="button" id="ex-no">Cancel</button>
      <button class="pu__yes" type="submit">${svg('export')}Download</button>
    </div>
  </form>
</dialog>`;
}

const EXPORT_STYLE = `
.ex{width:min(38rem,calc(100vw - 2rem)); max-height:min(88vh,52rem); padding:0; border:1px solid var(--glass-line);
  border-radius:22px; background:color-mix(in srgb,var(--panel) 92%,transparent); color:var(--fg);
  backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4);
  box-shadow:0 40px 90px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.07)}
.ex::backdrop{background:color-mix(in srgb,#0A0F0D 62%,transparent); backdrop-filter:blur(6px)}
.ex[open]{animation:pop 280ms var(--ease-out) both}
.ex[open]::backdrop{animation:veil 240ms var(--ease-out) both}
/* Without showModal there is no top layer and no backdrop, so it centres itself. */
.ex:not(:modal){position:fixed; inset:auto; top:50%; left:50%; transform:translate(-50%,-50%); z-index:70;
  box-shadow:0 40px 90px -30px rgba(0,0,0,.9), 0 0 0 100vmax color-mix(in srgb,#0A0F0D 62%,transparent)}
.ex__box{display:flex; flex-direction:column; gap:1rem; padding:1.6rem; max-height:min(88vh,52rem); overflow:auto; position:relative}
/* It is scrollable, so the browser makes it focusable; a ring around the whole sheet is
   noise, and the controls inside it have rings of their own. */
.ex__box:focus{outline:none}
.ex__ico{width:44px; height:44px; border-radius:50%; display:grid; place-items:center; flex:none;
  color:var(--cta-hi); background:color-mix(in srgb,var(--cta-a) 16%,transparent);
  border:1px solid color-mix(in srgb,var(--cta-a) 40%,transparent)}
.ex__ico .ico{width:20px; height:20px}
.ex__title{margin:0; font-size:1.2rem; font-weight:600; letter-spacing:-.02em}
.ex__text{margin:-.5rem 0 0; font-size:.85rem; line-height:1.55; color:var(--muted)}
.ex__set{margin:0; padding:0; border:0; display:flex; flex-direction:column; gap:.55rem}
.ex__leg{padding:0; font-size:.68rem; font-weight:700; letter-spacing:.09em; text-transform:uppercase; color:var(--dim)}
.ex__picks{display:flex; flex-direction:column; gap:.4rem}
.ex__pick{display:block; cursor:pointer}
.ex__pick input{position:absolute; opacity:0; width:0; height:0}
.ex__pickb{display:block; padding:.7rem .9rem; border-radius:14px; border:1px solid var(--glass-line);
  background:var(--glass); transition:border-color var(--t-fast), background var(--t-fast)}
.ex__pick:hover .ex__pickb{background:var(--glass-2)}
.ex__pick input:checked + .ex__pickb{border-color:color-mix(in srgb,var(--cta-a) 65%,transparent);
  background:color-mix(in srgb,var(--cta-a) 13%,transparent)}
.ex__pick input:focus-visible + .ex__pickb{outline:2px solid var(--brand); outline-offset:2px}
.ex__pickt{display:block; font-size:.9rem; font-weight:600}
.ex__pickh{display:block; margin-top:.15rem; font-size:.76rem; line-height:1.45; color:var(--muted)}
.ex__quick{display:flex; flex-wrap:wrap; gap:.4rem}
.ex__q{font:inherit; font-size:.78rem; padding:.42rem .85rem; min-height:36px; border-radius:999px; cursor:pointer;
  border:1px solid var(--glass-line); background:var(--glass); color:var(--muted); transition:background var(--t-fast), color var(--t-fast)}
.ex__q:hover{background:var(--glass-2); color:var(--fg)}
.ex__q:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ex__dates{display:flex; flex-wrap:wrap; gap:.5rem}
.ex__dates label{flex:1 1 11rem; display:flex; align-items:center; gap:.5rem; font-size:.8rem; color:var(--muted);
  padding:.35rem .5rem .35rem .85rem; border-radius:14px; border:1px solid var(--glass-line); background:var(--glass)}
.ex__dates input{flex:1; min-width:0; min-height:38px; font:inherit; font-size:.84rem; color:var(--fg);
  background:transparent; border:0; color-scheme:dark}
.ex__dates input:focus-visible{outline:2px solid var(--brand); outline-offset:2px; border-radius:8px}
.ex__note{margin:0; font-size:.72rem; color:var(--dim)}
.ex__chs{display:flex; flex-wrap:wrap; gap:.4rem}
.ex__ch{display:inline-flex; align-items:center; gap:.45rem; padding:.42rem .85rem; min-height:38px; cursor:pointer;
  border-radius:999px; border:1px solid var(--glass-line); background:var(--glass); font-size:.8rem; color:var(--muted);
  transition:border-color var(--t-fast), background var(--t-fast), color var(--t-fast)}
.ex__ch input{position:absolute; opacity:0; width:0; height:0}
.ex__ch::before{content:''; width:9px; height:9px; border-radius:50%; background:var(--glass-line); flex:none; transition:background var(--t-fast)}
.ex__ch:has(input:checked){color:var(--fg); border-color:color-mix(in srgb,var(--chip,var(--brand)) 55%,transparent);
  background:color-mix(in srgb,var(--chip,var(--brand)) 14%,transparent)}
.ex__ch:has(input:checked)::before{background:var(--chip,var(--brand))}
.ex__ch:has(input:focus-visible){outline:2px solid var(--brand); outline-offset:2px}
.ex__prs{display:flex; flex-direction:column; gap:.6rem; max-height:13rem; overflow:auto;
  padding:.7rem .8rem; border-radius:14px; border:1px solid var(--glass-line); background:var(--glass)}
.ex__grp{display:flex; flex-direction:column; gap:.35rem}
.ex__grpt{font-size:.64rem; font-weight:700; letter-spacing:.09em; text-transform:uppercase; color:var(--dim)}
.ex__ch--p{background:var(--panel-2)}
.ex__ch--p:has(input:checked){border-color:color-mix(in srgb,var(--brand) 50%,transparent);
  background:color-mix(in srgb,var(--brand) 12%,transparent)}
.ex__ch--p:has(input:checked)::before{background:var(--brand)}
.ex__ch--p small{font-size:.72rem; font-weight:400; color:var(--muted); margin-left:.2rem}
.ex__all{display:inline-flex; align-items:center; gap:.5rem; font-size:.78rem; color:var(--muted); cursor:pointer}
.ex__all input{width:17px; height:17px; accent-color:var(--cta-a); cursor:pointer}
.ex__seg{display:flex; gap:.4rem}
.ex__seg label{flex:1; cursor:pointer}
.ex__seg input{position:absolute; opacity:0; width:0; height:0}
.ex__seg span{display:block; padding:.6rem .8rem; border-radius:14px; text-align:center; font-size:.86rem; font-weight:600;
  border:1px solid var(--glass-line); background:var(--glass); transition:border-color var(--t-fast), background var(--t-fast)}
.ex__seg small{display:block; margin-top:.1rem; font-size:.7rem; font-weight:400; color:var(--muted)}
.ex__seg label:hover span{background:var(--glass-2)}
.ex__seg input:checked + span{border-color:color-mix(in srgb,var(--cta-a) 65%,transparent);
  background:color-mix(in srgb,var(--cta-a) 13%,transparent)}
.ex__seg input:focus-visible + span{outline:2px solid var(--brand); outline-offset:2px}
/* The sheet got tall once the catalogue joined it, so the two buttons stay where the
   thumb is instead of at the bottom of a scroll. */
.ex__row{display:flex; gap:.6rem; position:sticky; bottom:0; z-index:2;
  margin:.2rem -1.6rem -1.6rem; padding:.9rem 1.6rem 1.6rem;
  /* Opaque, and blended with the page rather than with black, so it holds in both themes.
     A translucent bar let the product list read straight through the buttons. */
  background:color-mix(in srgb,var(--panel) 92%,var(--bg))}
.ex__row::before{content:''; position:absolute; left:0; right:0; bottom:100%; height:20px; pointer-events:none;
  background:linear-gradient(to top, color-mix(in srgb,var(--panel) 92%,var(--bg)), transparent)}
.ex__row .pu__yes{display:inline-flex; align-items:center; justify-content:center; gap:.45rem}
.ex__row .pu__yes .ico{width:16px; height:16px}
/* The button that opens it, parked in the space to the right of the status chips. */
.exbtn{margin-left:auto; display:inline-flex; align-items:center; gap:.45rem; font:inherit; font-size:.8rem; font-weight:600;
  padding:.45rem 1rem; min-height:38px; border-radius:999px; cursor:pointer; color:var(--fg);
  border:1px solid color-mix(in srgb,var(--cta-a) 45%,transparent);
  background:color-mix(in srgb,var(--cta-a) 12%,transparent);
  transition:background var(--t-fast), border-color var(--t-fast), transform var(--t-fast) var(--ease-out)}
.exbtn:hover{background:color-mix(in srgb,var(--cta-a) 20%,transparent); transform:translateY(-1px)}
.exbtn:active{transform:none}
.exbtn:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.exbtn .ico{width:16px; height:16px; color:var(--cta-hi)}
@media (max-width:640px){ .ex__box{padding:1.1rem} .exbtn{margin-left:0}
  .ex__row{margin:.2rem -1.1rem -1.1rem; padding:.9rem 1.1rem 1.1rem} }
`;

const EXPORT_SCRIPT = `
(function () {
  var dialog = document.getElementById('export');
  var open = document.getElementById('ex-open');
  if (!dialog || !open) return;
  var form = dialog.querySelector('form');

  function show() { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
  function hide() { if (dialog.close) dialog.close(); else dialog.removeAttribute('open'); }
  open.addEventListener('click', show);
  document.getElementById('ex-no').addEventListener('click', hide);
  document.getElementById('ex-x').addEventListener('click', hide);

  // The chips only move the two date inputs. Nothing is hidden from the operator: what
  // the form will send is exactly what the fields show.
  var from = document.getElementById('ex-from');
  var to = document.getElementById('ex-to');
  var day = 86400000;
  form.querySelectorAll('[data-back]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      var end = new Date();
      var start = new Date(end.getTime() - Number(chip.dataset.back) * day);
      to.value = end.toISOString().slice(0, 10);
      from.value = start.toISOString().slice(0, 10);
    });
  });

  // One master switch per group of tickboxes. The last one on cannot be turned off:
  // every channel or every product unticked is an empty file, which is never the ask.
  function couple(masterId, selector) {
    var all = document.getElementById(masterId);
    var boxes = Array.prototype.slice.call(form.querySelectorAll(selector));
    if (!all || boxes.length === 0) return;
    all.addEventListener('change', function () {
      boxes.forEach(function (box) { box.checked = all.checked; });
    });
    boxes.forEach(function (box) {
      box.addEventListener('change', function () {
        if (boxes.every(function (b) { return !b.checked; })) box.checked = true;
        all.checked = boxes.every(function (b) { return b.checked; });
      });
    });
  }
  couple('ex-all', '[data-ch]');
  couple('ex-allp', '[data-pr]');

  // The response is a file, so the page never navigates and the skeleton armed on submit
  // would sit over the dashboard forever. It closes instead, which is what "done" looks
  // like here.
  form.addEventListener('submit', function () { window.setTimeout(hide, 120); });
})();
`;

/* --- how long is left, said the way somebody standing at a bench would say it --- */

/**
 * "4 jam 12 mnt", "besok", "lewat 20 mnt".
 *
 * Coarse on purpose past a few hours: a deadline five days out does not want its minutes
 * counted, and a bench reading "2 hari" acts on it exactly as it would on "2 hari 3 jam".
 * Under an hour it goes to the minute, because that is when the number starts deciding
 * what gets packed next. The same function runs on the server and in the browser, so the
 * first paint and every tick after it say the same thing.
 */
export function untilText(deadline, now = Math.floor(Date.now() / 1000)) {
  const left = Math.floor(Number(deadline) || 0) - now;
  const say = (n, unit) => `${n} ${unit}`;
  const shape = (secs) => {
    const mins = Math.floor(secs / 60);
    if (mins < 60) return say(Math.max(mins, 0), 'min');
    const hours = Math.floor(mins / 60);
    if (hours < 24) {
      const rest = mins % 60;
      return rest ? `${say(hours, 'h')} ${say(rest, 'min')}` : say(hours, 'h');
    }
    return say(Math.floor(hours / 24), 'd');
  };
  if (left <= 0) return `${shape(-left)} late`;
  return `${shape(left)} left`;
}

/** How loudly to say it. Past, within the hour, within the day, or plenty. */
export function untilTone(deadline, now = Math.floor(Date.now() / 1000)) {
  const left = Math.floor(Number(deadline) || 0) - now;
  if (left <= 0) return 'over';
  if (left <= 3600) return 'now';
  if (left <= 6 * 3600) return 'soon';
  return 'calm';
}

/* --- the order popup: a row opens what the page already knows about that order --- */

const ORDER_DETAIL_STYLE = `
tbody#rows .row{cursor:pointer; transition:background var(--t-fast)}
tbody#rows .row:hover{background:var(--panel-2)}
tbody#rows .row:focus-visible{outline:2px solid var(--brand); outline-offset:-2px}
.od{width:min(34rem,calc(100vw - 2rem)); max-height:min(85vh,48rem); padding:0; border:1px solid var(--glass-line);
  border-radius:22px; background:color-mix(in srgb,var(--panel) 90%,transparent); color:var(--fg);
  backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4);
  box-shadow:0 40px 90px -30px rgba(0,0,0,.8), inset 0 1px 0 rgba(255,255,255,.07); overflow:visible}
.od::backdrop{background:color-mix(in srgb,#0A0F0D 62%,transparent); backdrop-filter:blur(6px)}
.od[open]{animation:pop 280ms var(--ease-out) both}
.od[open]::backdrop{animation:veil 240ms var(--ease-out) both}
.sw{width:min(36rem,calc(100vw - 2rem))} .sw:focus{outline:none}
.sw__t{margin:0 0 .3rem; font-size:1.2rem; letter-spacing:-.01em}
.sw__p{margin:0; font-size:.86rem; line-height:1.5; color:var(--muted)} .sw__p b{color:var(--fg); font-weight:600}
.sw__sec{--tone:var(--act); margin-top:.85rem; padding:.3rem .9rem .5rem; border:1px solid var(--line); border-left:3px solid var(--tone); border-radius:14px; background:var(--panel-2)}
.sw__sec--in{--tone:var(--good)}
.sw__h{display:flex; align-items:center; justify-content:space-between; gap:.75rem; min-height:2.3rem}
.sw__h h3{margin:0; font-size:.84rem; font-weight:600; color:var(--fg)}
.sw__h b{font-size:.95rem; font-weight:600; color:var(--tone); font-variant-numeric:tabular-nums}
.sw__row{display:grid; grid-template-columns:minmax(0,1fr) auto 2.4rem; align-items:center; gap:.65rem; padding:.45rem 0; border-top:1px solid var(--line)}
.sw__n{min-width:0; font-size:.92rem; line-height:1.3; cursor:pointer} .sw__n small{display:block; margin-top:.1rem; font-size:.72rem; color:var(--dim)}
.sw__step{display:flex; align-items:center; border:1px solid var(--line); border-radius:12px; background:var(--panel); overflow:hidden; transition:border-color 160ms}
.sw__step:focus-within{border-color:var(--brand)}
.sw__s{display:grid; place-items:center; width:44px; height:44px; padding:0; border:0; background:transparent; color:var(--muted); cursor:pointer; transition:color 160ms,background 160ms}
.sw__s .ico{width:16px; height:16px}
.sw__s:hover{color:var(--fg); background:var(--panel-2)}
.sw__s:focus-visible{outline:2px solid var(--brand); outline-offset:-2px; border-radius:10px}
.sw__q{width:3.6rem; height:44px; padding:0; border:0; outline:0; text-align:center; font:inherit; font-size:1rem; font-weight:600; font-variant-numeric:tabular-nums; color:var(--fg); background:transparent; -moz-appearance:textfield; appearance:textfield}
.sw__q::-webkit-outer-spin-button,.sw__q::-webkit-inner-spin-button{-webkit-appearance:none; margin:0}
.sw__u{font-size:.72rem; color:var(--dim)}
.sw__e{margin:0; padding:.45rem 0 .3rem; border-top:1px solid var(--line); font-size:.82rem; line-height:1.45; color:var(--muted)}
.sw__w{display:flex; gap:.5rem; margin:.85rem 0 0; font-size:.82rem; line-height:1.45; color:var(--fg)} .sw__w .ico{flex:none; width:16px; height:16px; margin-top:.12rem; color:var(--warn)}
.sw__res{margin-top:1.1rem}
.sw__rh{margin:0 0 .35rem; font-size:.84rem; font-weight:600}
.sw__res ul{margin:0; padding:0; list-style:none}
.sw__r{display:grid; grid-template-columns:minmax(0,1fr) auto 3.4rem; align-items:center; gap:.75rem; padding:.42rem 0; font-size:.88rem; border-top:1px solid var(--line)}
.sw__rn{min-width:0; overflow-wrap:anywhere}
.sw__rv{display:inline-flex; align-items:center; gap:.35rem; color:var(--muted); font-variant-numeric:tabular-nums} .sw__rv b{color:var(--fg); font-weight:600}
.sw__to{width:13px; height:13px; color:var(--dim)}
.sw__rd{text-align:right; color:var(--muted); font-variant-numeric:tabular-nums}
.sw__r.is-short .sw__rv b,.sw__r.is-short .sw__rd{color:var(--bad)}
.sw__note{margin-top:.8rem; font-size:.8rem}
.sw__b{display:inline-flex; align-items:center; justify-content:center; gap:.4rem; font:inherit; font-size:.9rem; font-weight:600; min-height:46px; padding:.55rem 1.25rem; border-radius:999px; cursor:pointer; color:var(--fg); background:transparent; border:1px solid var(--line); transition:filter 160ms,background 160ms}
.sw__b .ico{width:16px; height:16px}
.sw__b:hover{background:var(--panel-2)}
.sw__b--go{color:var(--bg); background:var(--brand); border-color:transparent}
.sw__b--go:hover{background:var(--brand); filter:brightness(1.08)}
.sw__b:disabled{opacity:.6; cursor:progress}
.sw__b:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.sw__go{position:sticky; bottom:0; z-index:1; display:flex; justify-content:flex-end; gap:.5rem; margin:.9rem -1.5rem 0; padding:.85rem 1.5rem 1.1rem; border-top:1px solid var(--line); background:var(--panel)}
@media (max-width:30rem){
  .sw__row{grid-template-columns:auto minmax(0,1fr)}
  .sw__n{grid-column:1/-1}
  .sw__q{font-size:16px}
  .sw__b{white-space:nowrap}
  .sw__b--go{flex:1}
}
@media (prefers-reduced-motion:reduce){.sw__step,.sw__s,.sw__b{transition:none}}
.od>div{padding:1.5rem; overflow:auto; max-height:min(85vh,48rem); border-radius:inherit}
.od.sw>div{padding-bottom:0} .od.sw>div:focus{outline:none}
.od__x{position:absolute; top:.75rem; right:.75rem; width:36px; height:36px; border-radius:50%; cursor:pointer;
  border:1px solid var(--glass-line); background:var(--glass); color:var(--muted); display:grid; place-items:center}
.od__x:hover{color:var(--fg); border-color:var(--brand)}
.od__x:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.od__x .ico{width:16px; height:16px}
.od__head{display:flex; align-items:center; gap:.5rem; flex-wrap:wrap; padding-right:2.4rem}
.od__when{font-size:.78rem; color:var(--dim)}
.od__id{margin:.5rem 0 1rem; font-size:1.05rem; font-weight:600; overflow-wrap:anywhere}
.od__grid{display:grid; grid-template-columns:repeat(auto-fit,minmax(11rem,1fr)); gap:.7rem 1rem; margin:0 0 1rem}
.od__grid--wide{grid-template-columns:1fr}
.od__wa{display:inline-flex; align-items:center; gap:.4rem; color:#5fd38a; text-decoration:none; border-bottom:1px dashed color-mix(in srgb, #25D366 45%, transparent); transition:color .18s}
.od__wa:hover{color:#7be3a2} .od__wa:focus-visible{outline:2px solid #25D366; outline-offset:2px; border-radius:3px}
.od__wa .ico{width:14px; height:14px}
.od__f dt{font-size:.7rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted)}
.od__f dd{margin:.1rem 0 0; font-size:.88rem; overflow-wrap:anywhere}
.od__items{width:100%; font-size:.84rem; margin:0 0 1rem}
.od__items th{position:static; background:none; border-bottom:1px solid var(--line); padding:.35rem .5rem}
.od__items td{padding:.5rem; border-top:1px solid var(--line); vertical-align:top}
.od__n{display:block; line-height:1.35}
.od__v{display:block; font-size:.76rem; color:var(--muted)}
.od__s{display:block; font-size:.72rem; color:var(--dim)}
.od__sum{display:flex; gap:1.5rem; flex-wrap:wrap; margin:0; padding-top:.9rem; border-top:1px solid var(--line)}
.od__sum dt{font-size:.7rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted)}
.od__sum dd{margin:.1rem 0 0; font-size:.95rem; font-weight:600}
.od__print{display:flex; align-items:center; justify-content:center; gap:.5rem; margin-top:1.1rem;
  padding:.7rem 1rem; min-height:46px; border-radius:999px; font-size:.9rem; font-weight:600;
  color:#fff; text-decoration:none; border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-base) var(--ease-out)}
.od__print:hover{filter:brightness(1.08)}
.od__print:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.od__print .ico{width:18px; height:18px}
.od__sync{margin:1.1rem 0 0; display:flex; flex-wrap:wrap; align-items:center; gap:.5rem .75rem}
.od__sync__b{font:inherit; font-size:.85rem; font-weight:500; display:inline-flex; align-items:center; gap:.45rem;
  padding:.5rem .9rem; min-height:38px; border-radius:9px; cursor:pointer;
  color:var(--fg); background:var(--panel-2); border:1px solid var(--line);
  transition:border-color var(--t-fast) var(--ease-out), color var(--t-fast) var(--ease-out)}
.od__sync__b:hover{border-color:var(--brand); color:var(--brand)}
.od__sync--bad .od__sync__b:hover{border-color:var(--bad); color:var(--bad)}
.od__sync--bad a.od__sync__b:hover{border-color:var(--brand); color:var(--brand)}
a.od__sync__b{text-decoration:none}
.od__edited{display:flex; align-items:center; gap:.45rem; margin:.1rem 0 .9rem;
  font-size:.82rem; color:var(--warn)}
.od__edited .ico{width:15px; height:15px; flex:none}
/* Which order this one is putting right. Without it a resend is a free parcel with no
   reason on it, and the reason is the only thing that explains the zero. */
.od__ref{display:flex; align-items:center; gap:.45rem; flex-wrap:wrap; margin:.1rem 0 .3rem;
  font-size:.84rem}
.od__ref__l{color:var(--muted)}
.od__ref__a{color:var(--brand); font-weight:600; text-decoration:none; border-bottom:1px dashed currentColor}
.od__ref__a:hover{border-bottom-style:solid}
.od__ref__v{margin-left:auto; font-size:.78rem; color:var(--warn)}
.od__wrong{list-style:none; margin:0 0 .9rem; padding:.45rem .7rem; border-radius:9px;
  background:color-mix(in srgb,var(--warn) 9%,transparent); border:1px solid color-mix(in srgb,var(--warn) 22%,transparent);
  font-size:.8rem; display:grid; gap:.2rem}
.od__wrong li{display:flex; gap:.6rem}
.od__wrong li b{margin-left:auto}
.od__sync__b[disabled]{opacity:.6; cursor:default}
.od__sync__b .ico{width:16px; height:16px}
.od__sync__n{font-size:.78rem; color:var(--dim); flex:1 1 14rem; min-width:0}
/* A discount sits under what it reduced: the line, then the order's codes, then the sum. */
.od__disc{display:block; margin-top:.2rem; font-size:.74rem; color:var(--good)}
.od__dp{display:block; font-size:.72rem; color:var(--good)}
.od__dl{list-style:none; margin:0 0 1rem; padding:.5rem .75rem; border-radius:9px; display:grid; gap:.3rem;
  background:color-mix(in srgb,var(--good) 8%,transparent); border:1px solid color-mix(in srgb,var(--good) 22%,transparent);
  font-size:.82rem}
.od__dl li{display:flex; align-items:baseline; gap:.6rem; flex-wrap:wrap}
.od__dl__n{display:inline-flex; align-items:baseline; gap:.4rem; min-width:0; overflow-wrap:anywhere}
.od__dl__t{font-size:.66rem; letter-spacing:.05em; text-transform:uppercase; color:var(--muted)}
.od__dl__v{color:var(--muted)}
.od__dl__a{margin-left:auto; color:var(--good)}
.od__sum--disc dd{color:var(--good)}
.od__total{margin-left:auto; text-align:right}
.od__total dd{font-size:1.15rem}
@media (max-width:640px){ .od{width:calc(100vw - 1rem)} .od>div{padding:1.1rem} }
/* --- gifts: what goes into the box besides what was bought --- */
.gift-mark{display:inline-grid; place-items:center; width:22px; height:22px; margin-left:.45rem; vertical-align:-5px;
  border-radius:7px; color:var(--warn); background:color-mix(in srgb,var(--warn) 14%,transparent);
  border:1px solid color-mix(in srgb,var(--warn) 30%,transparent)}
.gift-mark .ico{width:13px; height:13px}
.od:has(.gp){width:min(42rem,calc(100vw - 2rem))}
.gf{--gold:var(--warn); position:relative; margin:0 0 1rem; padding:.85rem .9rem .9rem; border-radius:16px;
  border:1px solid color-mix(in srgb,var(--gold) 26%,var(--line));
  background:linear-gradient(160deg,color-mix(in srgb,var(--gold) 9%,var(--panel-2)) 0%,var(--panel-2) 55%)}
.gf__h{display:flex; align-items:center; gap:.7rem}
.gf__ico{flex:none; display:grid; place-items:center; width:36px; height:36px; border-radius:11px; color:var(--gold);
  background:color-mix(in srgb,var(--gold) 16%,transparent); box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--gold) 34%,transparent)}
.gf__ico .ico{width:19px; height:19px}
.gf__t{display:grid; gap:.1rem; min-width:0}
.gf__t b{font-size:.92rem; font-weight:600; letter-spacing:-.005em}
.gf__t small{font-size:.74rem; color:var(--muted)}
.gf__count{margin-left:auto; flex:none; white-space:nowrap; padding:.2rem .6rem; border-radius:999px; font-size:.74rem; font-weight:600; color:var(--gold);
  background:color-mix(in srgb,var(--gold) 14%,transparent)}
.gf__list{list-style:none; margin:.75rem 0 0; padding:0; display:grid; gap:.4rem}
.gf__i{display:grid; grid-template-columns:40px minmax(0,1fr) auto auto; align-items:center; gap:.7rem;
  padding:.45rem .5rem .45rem .45rem; border-radius:12px; background:var(--panel); border:1px solid var(--line);
  animation:gfIn 220ms var(--ease-out) both}
.gf__img{display:grid; place-items:center; width:40px; height:40px; border-radius:10px; overflow:hidden; color:var(--dim);
  background:color-mix(in srgb,var(--fg) 6%,transparent)}
.gf__img img{width:100%; height:100%; object-fit:cover}
.gf__img .ico{width:18px; height:18px}
.gf__n{display:grid; min-width:0; line-height:1.3}
.gf__n b{font-size:.86rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.gf__n small{font-size:.74rem; color:var(--muted)}
.gf__q{font-size:.95rem; font-weight:600; color:var(--fg)}
.gf__rm{margin:0}
.gf__x{display:grid; place-items:center; width:44px; height:44px; margin:-.2rem -.2rem -.2rem 0; padding:0; border:0; border-radius:10px;
  background:transparent; color:var(--dim); cursor:pointer; transition:color var(--t-fast) var(--ease-out),background var(--t-fast) var(--ease-out)}
.gf__x .ico{width:16px; height:16px}
.gf__x:hover{color:var(--bad); background:color-mix(in srgb,var(--bad) 12%,transparent)}
.gf__x:focus-visible{outline:2px solid var(--bad); outline-offset:-2px}
.gf__add{display:flex; align-items:center; justify-content:center; gap:.5rem; width:100%; min-height:46px; margin-top:.75rem;
  padding:.55rem 1rem; border-radius:12px; font:inherit; font-size:.88rem; font-weight:600; cursor:pointer;
  color:var(--gold); background:transparent; border:1.5px dashed color-mix(in srgb,var(--gold) 55%,transparent);
  transition:background var(--t-fast) var(--ease-out),border-color var(--t-fast) var(--ease-out),color var(--t-fast) var(--ease-out)}
.gf__add .ico{width:17px; height:17px; transition:transform var(--t-base,200ms) var(--ease-out)}
.gf__add:hover{background:color-mix(in srgb,var(--gold) 10%,transparent); border-style:solid}
.gf__add:focus-visible{outline:2px solid var(--gold); outline-offset:2px}
.gf__add[aria-expanded="true"]{color:var(--muted); border-color:var(--line); border-style:solid}
.gf__add[aria-expanded="true"] .ico{transform:rotate(45deg)}
.gf__lock{display:flex; align-items:center; gap:.45rem; margin:.7rem 0 0; font-size:.78rem; color:var(--muted)}
.gf__lock .ico{flex:none; width:14px; height:14px}
@keyframes gfIn{from{opacity:0; transform:translateY(6px)} to{opacity:1; transform:none}}

.gp{margin-top:.75rem; padding-top:.75rem; border-top:1px solid color-mix(in srgb,var(--gold) 20%,var(--line)); animation:gfIn 240ms var(--ease-out) both}
.gp__bar{display:flex; gap:.5rem; align-items:center; flex-wrap:wrap}
.gp__search{flex:1 1 12rem; display:flex; align-items:center; gap:.5rem; min-height:44px; padding:0 .8rem; border-radius:12px;
  border:1px solid var(--line); background:var(--panel); color:var(--dim); transition:border-color var(--t-fast) var(--ease-out)}
.gp__search:focus-within{border-color:var(--brand)}
.gp__search .ico{flex:none; width:16px; height:16px}
.gp__search input{flex:1; min-width:0; height:42px; border:0; outline:0; background:transparent; color:var(--fg); font:inherit; font-size:.88rem}
.gp__only{min-height:44px; padding:0 .9rem; border-radius:12px; font:inherit; font-size:.8rem; font-weight:500; cursor:pointer;
  color:var(--muted); background:var(--panel); border:1px solid var(--line); transition:color var(--t-fast),border-color var(--t-fast),background var(--t-fast)}
.gp__only:hover{color:var(--fg)}
.gp__only[aria-pressed="true"]{color:var(--brand); border-color:var(--brand); background:color-mix(in srgb,var(--brand) 12%,transparent)}
.gp__only:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.gp__grid{display:grid; grid-template-columns:repeat(auto-fill,minmax(9.25rem,1fr)); gap:.55rem; margin-top:.65rem;
  max-height:min(19rem,42vh); overflow:auto; padding:2px; overscroll-behavior:contain}
.gp__card{position:relative; display:grid; grid-template-rows:auto auto 1fr; gap:.45rem; padding:.6rem; border-radius:14px; cursor:pointer;
  background:var(--panel); border:1px solid var(--line);
  transition:border-color var(--t-fast) var(--ease-out),background var(--t-fast) var(--ease-out),box-shadow var(--t-fast) var(--ease-out)}
.gp__card:hover{border-color:color-mix(in srgb,var(--brand) 60%,var(--line))}
.gp__radio{position:absolute; opacity:0; width:1px; height:1px; pointer-events:none}
.gp__card:has(.gp__radio:focus-visible){outline:2px solid var(--brand); outline-offset:2px}
.gp__card:has(.gp__radio:checked){border-color:var(--brand); background:color-mix(in srgb,var(--brand) 11%,var(--panel));
  box-shadow:0 0 0 1px var(--brand), 0 14px 28px -20px color-mix(in srgb,var(--brand) 90%,transparent)}
.gp__img{display:grid; place-items:center; aspect-ratio:4/3; width:100%; max-height:5.25rem; border-radius:10px; overflow:hidden; color:var(--dim);
  background:color-mix(in srgb,var(--fg) 5%,transparent)}
.gp__img img{width:100%; height:100%; object-fit:cover}
.gp__img .ico{width:26px; height:26px}
.gp__name{display:grid; gap:.05rem; min-width:0; line-height:1.28}
.gp__name b{font-size:.82rem; font-weight:600; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden}
.gp__name small{font-size:.72rem; color:var(--muted)}
.gp__stock{align-self:end; justify-self:start; display:inline-flex; align-items:center; gap:.3rem; padding:.18rem .5rem; border-radius:999px; font-size:.7rem; font-weight:500}
.gp__stock b{font-weight:700}
.gp__stock::before{content:""; width:6px; height:6px; border-radius:50%; background:currentColor}
.gp__stock--ok{color:var(--good); background:color-mix(in srgb,var(--good) 13%,transparent)}
.gp__stock--low{color:var(--warn); background:color-mix(in srgb,var(--warn) 14%,transparent)}
.gp__stock--out{color:var(--bad); background:color-mix(in srgb,var(--bad) 12%,transparent)}
.gp__tag{position:absolute; top:.95rem; left:.95rem; padding:.12rem .45rem; border-radius:6px; font-size:.62rem; font-weight:700; letter-spacing:.04em;
  text-transform:uppercase; color:#1E2A27; background:var(--warn)}
.gp__tick{position:absolute; top:.95rem; right:.95rem; display:grid; place-items:center; width:24px; height:24px; border-radius:50%;
  color:var(--bg); background:var(--brand); opacity:0; transform:scale(.6); transition:opacity var(--t-fast) var(--ease-out),transform var(--t-fast) var(--ease-out)}
.gp__tick .ico{width:14px; height:14px; stroke-width:2.4}
.gp__card:has(.gp__radio:checked) .gp__tick{opacity:1; transform:none}
.gp__card.is-out{cursor:not-allowed; opacity:.5}
.gp__card.is-out:hover{border-color:var(--line)}
.gp__card.is-out .gp__img img{filter:grayscale(1)}
.gp__card[hidden]{display:none}
.gp__none{margin:.8rem 0 0; font-size:.84rem; color:var(--muted); text-align:center}
.gp__foot{position:relative; display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; margin:.75rem -.9rem 0; padding:.75rem .9rem;
  border-top:1px solid var(--line); background:var(--panel-2); border-radius:0 0 16px 16px}
.gp__sel{flex:1 1 11rem; margin:0; min-width:0; font-size:.82rem; line-height:1.4; color:var(--muted)}
.gp__sel b{color:var(--fg); font-weight:600}
.gp__sel .gp__left{display:block; font-size:.74rem}
.gp__sel .is-short{color:var(--bad)}
.gp__step{flex:none}
.gp__go{display:inline-flex; align-items:center; justify-content:center; gap:.45rem; min-height:46px; padding:.55rem 1.2rem; border-radius:999px; cursor:pointer;
  font:inherit; font-size:.88rem; font-weight:600; color:#fff; border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-fast) var(--ease-out),opacity var(--t-fast) var(--ease-out)}
.gp__go .ico{width:17px; height:17px}
.gp__go:hover:not(:disabled){filter:brightness(1.08)}
.gp__go:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.gp__go:disabled{opacity:.45; cursor:not-allowed; box-shadow:none}
.gp__hint{display:flex; gap:.45rem; margin:.65rem 0 0; font-size:.74rem; line-height:1.45; color:var(--dim)}
.gp__hint .ico{flex:none; width:14px; height:14px; margin-top:.1rem}
@media (max-width:30rem){
  .gp__grid{grid-template-columns:repeat(2,minmax(0,1fr))}
  .gp__go{flex:1}
  .gp__search input{font-size:16px}
  .gf__i{grid-template-columns:36px minmax(0,1fr) auto auto}
}
@media (prefers-reduced-motion:reduce){.gf__i,.gp{animation:none} .gp__tick,.gf__add .ico{transition:none}}
`;

const ORDER_DETAIL_SCRIPT = `
(function () {
  var dialog = document.getElementById('od');
  var body = document.getElementById('od-body');
  var store = document.getElementById('od-store');
  if (!dialog || !body || !store) return;

  function open(row) {
    var source = store.querySelector('#' + row.dataset.detail);
    if (!source) return;
    body.innerHTML = source.innerHTML;
    // showModal gives focus trapping and Escape for free; a div could do neither.
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
  }

  document.querySelectorAll('tbody#rows .row').forEach(function (row) {
    row.addEventListener('click', function () { open(row); });
    row.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      open(row);
    });
  });

  document.getElementById('od-close').addEventListener('click', function () { dialog.close(); });
  var swapBox = document.getElementById('swapdlg');
  if (swapBox && swapBox.showModal) {
    swapBox.showModal();
    swapBox.querySelector('[data-swap-skip]').addEventListener('click', function () { swapBox.close(); });
    var swapCount = function (n) { return Number(n).toLocaleString('id-ID'); };
    var swapSigned = function (n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + swapCount(Math.abs(n)); };
    var swapValue = function (input) { var n = parseInt(input.value, 10); return n > 0 ? n : 0; };
    var swapTally = function () {
      var net = {};
      swapBox.querySelectorAll('[data-sw-qty]').forEach(function (input) {
        net[input.dataset.code] = (net[input.dataset.code] || 0) + Number(input.dataset.sign) * swapValue(input);
      });
      swapBox.querySelectorAll('[data-sw-sec]').forEach(function (sec) {
        var inputs = sec.querySelectorAll('[data-sw-qty]');
        if (!inputs.length) return;
        var total = 0;
        inputs.forEach(function (input) { total += swapValue(input); });
        sec.querySelector('[data-sw-sum]').textContent = swapSigned(Number(sec.dataset.sign) * total);
      });
      swapBox.querySelectorAll('[data-sw-res]').forEach(function (row) {
        var change = net[row.dataset.swRes] || 0;
        var after = Number(row.dataset.now) + change;
        row.querySelector('[data-sw-after]').textContent = swapCount(after);
        row.querySelector('[data-sw-delta]').textContent = swapSigned(change);
        row.classList.toggle('is-short', after < 0);
      });
    };
    swapBox.addEventListener('input', swapTally);
    swapBox.addEventListener('click', function (e) {
      var step = e.target.closest('[data-sw-step]');
      if (!step) return;
      var input = step.parentNode.querySelector('[data-sw-qty]');
      input.value = Math.min(100000, Math.max(0, swapValue(input) + Number(step.dataset.swStep)));
      swapTally();
    });
    swapBox.querySelector('[data-sw-form]').addEventListener('submit', function () {
      var go = swapBox.querySelector('.sw__b--go');
      window.setTimeout(function () { go.disabled = true; go.querySelector('span').textContent = 'Saving…'; }, 0);
    });
  }
  /*
   * Gifts. The picker is one template for the page; "Tambah hadiah" drops a copy into this
   * order's popup, says which order it is for, and keeps the button honest: nothing can
   * be sent until a product the shelf can still give is chosen, and never more of it than
   * the shelf has. The server measures the shelf again when it is saved.
   */
  var giftTpl = document.getElementById('gift-picker');
  var countText = function (n) { return Number(n).toLocaleString('id-ID'); };
  function giftForm(slot) { return slot.querySelector('[data-gift-form]'); }
  function giftSync(form) {
    var picked = form.querySelector('.gp__radio:checked');
    var qty = form.querySelector('[data-gp-qty]');
    var go = form.querySelector('[data-gp-go]');
    var sel = form.querySelector('[data-gp-sel]');
    if (!picked) {
      go.disabled = true;
      sel.textContent = 'Pick one product above.';
      form.dataset.confirmText = '';
      return;
    }
    var avail = Number(picked.dataset.avail) || 0;
    var cap = Math.max(1, Math.min(20, avail));
    qty.max = String(cap);
    var n = parseInt(qty.value, 10);
    if (!(n >= 1)) n = 1;
    if (n > cap) n = cap;
    if (String(n) !== qty.value) qty.value = String(n);
    var left = avail - n;
    sel.innerHTML = '';
    var b = document.createElement('b');
    b.textContent = n + '× ' + picked.dataset.label;
    sel.appendChild(b);
    var rest = document.createElement('span');
    rest.className = 'gp__left' + (left < 0 ? ' is-short' : '');
    rest.textContent = 'Stock available ' + countText(avail) + ' → left ' + countText(Math.max(0, left));
    sel.appendChild(rest);
    go.disabled = avail < 1 || n > avail;
    form.dataset.confirmText = 'Add ' + n + '× ' + picked.dataset.label + ' as a gift for order '
      + form.querySelector('[data-gp-order]').value + '? It is packed with the order and reduces warehouse stock (available ' + countText(avail) + ' → ' + countText(Math.max(0, left)) + ').';
  }
  function giftFilter(form) {
    var q = (form.querySelector('[data-gp-q]').value || '').trim().toLowerCase();
    var only = form.querySelector('[data-gp-only]').getAttribute('aria-pressed') === 'true';
    var shown = 0;
    form.querySelectorAll('.gp__card').forEach(function (card) {
      var hide = (q && card.dataset.find.indexOf(q) < 0) || (only && card.classList.contains('is-out'));
      card.hidden = Boolean(hide);
      if (!hide) shown += 1;
    });
    form.querySelector('.gp__none').hidden = shown > 0;
  }
  body.addEventListener('click', function (e) {
    var opener = e.target.closest('[data-gift-open]');
    if (opener && giftTpl) {
      var slot = opener.parentNode.querySelector('[data-gift-slot]');
      var form = giftForm(slot);
      if (form) {
        var shut = opener.getAttribute('aria-expanded') === 'true';
        form.hidden = shut;
        opener.setAttribute('aria-expanded', shut ? 'false' : 'true');
        if (!shut) form.querySelector('[data-gp-q]').focus();
        return;
      }
      slot.appendChild(giftTpl.content.cloneNode(true));
      form = giftForm(slot);
      form.querySelector('[data-gp-channel]').value = opener.dataset.channel;
      form.querySelector('[data-gp-order]').value = opener.dataset.order;
      form.querySelector('[data-gp-back]').value = opener.dataset.back || '';
      form.querySelector('input[name="token"]').value = opener.dataset.token;
      opener.setAttribute('aria-expanded', 'true');
      giftSync(form);
      var search = form.querySelector('[data-gp-q]');
      // A phone keyboard would cover the picker it is meant to filter.
      if (window.matchMedia && window.matchMedia('(pointer:fine)').matches) search.focus();
      return;
    }
    var only = e.target.closest('[data-gp-only]');
    if (only) {
      only.setAttribute('aria-pressed', only.getAttribute('aria-pressed') === 'true' ? 'false' : 'true');
      giftFilter(only.closest('[data-gift-form]'));
      return;
    }
    var step = e.target.closest('[data-gp-step]');
    if (step) {
      var f = step.closest('[data-gift-form]');
      var input = f.querySelector('[data-gp-qty]');
      input.value = String((parseInt(input.value, 10) || 1) + Number(step.dataset.gpStep));
      giftSync(f);
    }
  });
  body.addEventListener('change', function (e) {
    var f = e.target.closest && e.target.closest('[data-gift-form]');
    if (f) giftSync(f);
  });
  body.addEventListener('input', function (e) {
    var f = e.target.closest && e.target.closest('[data-gift-form]');
    if (!f) return;
    if (e.target.matches('[data-gp-q]')) giftFilter(f); else giftSync(f);
  });

  // Back from a gift change: the same order's popup opens again, so the result is seen
  // where it was made. The flag leaves the address bar so a reload does not repeat it.
  try {
    var here = new URL(window.location.href);
    var want = here.searchParams.get('od');
    if (want) {
      here.searchParams.delete('od');
      window.history.replaceState(null, '', here.pathname + here.search + here.hash);
      var match = null;
      document.querySelectorAll('tbody#rows .row').forEach(function (row) { if (row.dataset.key === want) match = row; });
      if (match) open(match);
    }
  } catch (e) {}

  // Clicking the backdrop lands on the dialog itself, never on its contents.
  dialog.addEventListener('click', function (e) { if (e.target === dialog) dialog.close(); });
})();
`;




const rangeQuery = (range) =>
  range.preset ? `&preset=${range.preset}` : `&from=${range.from}&to=${range.to}`;


/**
 * The fulfillment queue: what still needs a human, and the one move that advances it.
 *
 * Each channel stalls at a different point, so grouping by the action rather than by
 * channel is what makes the page a worklist instead of a report. Actions run one at a
 * time on purpose - shipping cannot be undone from here.
 */
/**
 * The question an instant courier forces: when should the driver come?
 *
 * Shopee dispatches a rider for GrabExpress and GoSend, and it will not accept the
 * order until it is told which slot. It offers them itself - "Now", or an hour-wide
 * window - minted per order and expiring, so this is asked at the moment of arranging
 * and answered in one place for the whole batch. One control sets every row, because
 * the usual answer is the same for all of them; each row can still differ, because the
 * one parcel that is not packed yet is exactly the one this exists for.
 *
 * Nothing is arranged until this is answered: the form carries the whole selection, so
 * the drop-off parcels in the same batch go out on the same press.
 */
function pickupDialog(pickup, csrf) {
  if (!pickup?.waiting?.length) return '';

  const slotTexts = [...new Set(pickup.waiting.flatMap(({ plan }) => (plan.slots ?? []).map((s) => s.text)))];
  const address = pickup.waiting.map(({ plan }) => plan.address).find(Boolean) ?? '';

  const rows = pickup.waiting.map(({ order, plan }) => {
    const chosen = pickup.chosen?.[order.id] ?? defaultSlot(plan)?.id ?? '';
    const options = (plan.slots ?? []).map((slot) =>
      `<option value="${escape(slot.id)}" data-text="${escape(slot.text)}"${slot.id === chosen ? ' selected' : ''}>${
        escape(slot.text)}${slot.recommended ? ' &middot; recommended' : ''}</option>`).join('');
    return `<tr>
      <td><span class="mono nowrap">${escape(order.id)}</span><span class="pick__s">${escape(order.buyer) || '&mdash;'}</span></td>
      <td class="nowrap">${escape(order.carrier) || '&mdash;'}</td>
      <td><select class="pu__slot" name="slot:${escape(order.id)}" data-slot required
                  aria-label="Pickup time ${escape(order.id)}">${options}</select></td>
    </tr>`;
  }).join('');

  const others = pickup.total - pickup.waiting.length;
  return `<dialog class="pu" id="pickup" open aria-labelledby="pu-title">
  <form class="pu__box" method="post" action="/api/dashboard">
    <input type="hidden" name="csrf" value="${escape(csrf)}">
    <input type="hidden" name="view" value="process">
    <input type="hidden" name="action" value="mass_arrange">
    ${pickup.selection.map((value) => `<input type="hidden" name="order" value="${escape(value)}">`).join('')}
    <span class="pu__ico" aria-hidden="true">${svg('truck')}</span>
    <h2 class="pu__title" id="pu-title">When does the courier pick up?</h2>
    <p class="pu__text">${pickup.waiting.length} orders use an instant courier, so Shopee sends a driver and holds the order until a pickup time is chosen.${
      others > 0 ? ` ${others} other orders only need to be dropped at an agent and are arranged together.` : ''}</p>
    ${address ? `<p class="pu__at">${svg('truck')}<span>Picked up at ${escape(address)}</span></p>` : ''}
    ${slotTexts.length > 1 ? `<label class="pu__all">
      <span>Apply to all</span>
      <select class="pu__slot" id="pu-all" aria-label="Pickup time for all orders">
        <option value="">Choose one by one</option>
        ${slotTexts.map((text) => `<option value="${escape(text)}">${escape(text)}</option>`).join('')}
      </select>
    </label>` : ''}
    <div class="pu__list scroll"><table class="dense">
      <thead><tr><th>Order</th><th>Courier</th><th>Pickup time</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <div class="pu__row">
      <a class="pu__no" href="?view=process">Cancel</a>
      <button class="pu__yes" type="submit">Arrange shipping for ${plural(pickup.total, 'order')}</button>
    </div>
  </form>
</dialog>`;
}

export function renderProcess({ orders, range, errors, shopeeShop, generatedAt, csrf, flash, arranged = {}, user = null, pickup = null, readAt = null, settleFailed = false }) {
  const rows = pending(orders, arranged);
  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}">`;

  const carriers = new Map();
  for (const { order } of rows) {
    const name = order.carrier || 'Not set yet';
    carriers.set(name, (carriers.get(name) ?? 0) + 1);
  }
  // The 12.12 packs, a filter of their own: the offer's parcels can be arranged first.
  const promoChips = PROMO_PACKS
    .map((pack) => [pack, rows.filter(({ order }) => promoPacksOf(order).includes(pack)).length])
    .filter(([, n]) => n > 0)
    .flatMap(([pack, n]) => {
      const only = rows.filter(({ order }) => promoOnlyOf(order).includes(pack)).length;
      const chip = (label, count, note) => `<button class="chip" type="button" data-promo="${escape(label)}" title="${escape(note)}"
      >${escape(label)} <b>${count}</b></button>`;
      return [chip(pack.label, n, pack.note), ...(only ? [chip(pack.label + ONLY, only, `${pack.label} and nothing else in the parcel`)] : [])];
    })
    .join('');
  const carrierChips = [...carriers.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, n]) => `<button class="chip" type="button" data-carrier="${escape(name)}"
      >${escape(name)} <b>${n}</b></button>`)
    .join('');

  // Waiting on the courier, not on us. Shown as a count so the page is not mistaken for
  // the whole picture, but never as a task.
  const waiting = orders.filter((o) => o.stage === 'to_ship' && !nextAction(o, arranged)).length;
  const moving = orders.filter((o) => o.stage === 'shipping').length;

  // A worklist, not a report. Raw platform statuses are dropped: AWAITING_SHIPMENT means
  // nothing to the person packing, and every row here needs the same single move anyway.
  // One form around everything, so the whole day's shipments go out on one click. Both
  // marketplace paths are handled server-side from the same selection - the operator
  // should not have to know that Shopee and TikTok batch differently.
  const cutoff = dispatchCutoff(Math.floor(generatedAt / 1000));
  const early = rows.filter(({ order }) => order.createdAt < cutoff).length;

  /**
   * How long is left, on the platform's own clock.
   *
   * Rendered with a real value so the page is correct before any script runs, and carried
   * as an epoch so the browser can keep counting without asking the server again. The
   * server's answer is only ever right for the instant it was sent; a queue left open on
   * a screen at the packing bench is looked at for hours.
   *
   * Shopify has no marketplace behind it and no deadline to miss, so it gets nothing
   * rather than a blank where a number should be.
   */
  const deadline = (o) => {
    const at = Number(o.shipBy) || 0;
    if (!at) return '';
    // Every marketplace's figure is now its own "ship by" deadline.
    const label = 'Ship by';
    return `<span class="sla" data-deadline="${at}" data-tone="${untilTone(at)}" title="${escape(label)}: ${escape(dateTime(at, o.channel))}">
      ${svg('clock')}<span class="sla__t">${escape(untilText(at))}</span>
      <span class="sla__at">${escape(label.toLowerCase())} ${escape(dateTime(at, o.channel))}</span>
    </span>`;
  };

  /**
   * One row per parcel, newest first.
   *
   * Cards grouped by channel read well with five orders and stop working at fifty: the
   * same six facts land in a different place on every card, the eye has to re-find them
   * each time, and three headings push the oldest work off the screen. A table puts each
   * fact in a column, so scanning forty rows for the one that is nearly late is one
   * downward glance rather than forty separate reads.
   *
   * The channel moves into a column rather than a heading. It still matters - it decides
   * which stack the label prints on - but it is not what the bench sorts by. Time is.
   *
   * `wo` and `wo__pick` are kept as the class names because the selection, the courier
   * filters and the cut-off filter all find their row with closest('.wo'), and a row is
   * as good a thing to find as a card.
   */
  const row = ({ order: o, next }) => `<tr class="wo" data-carrier="${escape(o.carrier || 'Not set yet')}"
     ${promoAttr(o)} data-early="${o.createdAt < cutoff ? '1' : '0'}">
      <td class="wtab__pick">
        ${next.action === 'seller_centre' ? '' : `<input class="wo__pick" type="checkbox" name="order" value="${escape(o.channel)}:${escape(o.id)}" checked
          aria-label="Select ${escape(o.id)}">`}
      </td>
      <td>${channelTag(o)}</td>
      <td class="nowrap"><span class="mono">${escape(o.id)}</span>${promoBadges(o)}</td>
      <td class="wtab__who">${escape(o.buyer) || '<span class="dim">no name</span>'}</td>
      <td class="dim nowrap">${escape(dateTime(o.createdAt, o.channel))}</td>
      <td class="num mono nowrap">${orderWorth(o)}</td>
      <td class="nowrap">${o.carrier
        ? `<span class="wtab__car">${svg('truck')}${escape(o.carrier)}</span>`
        // Shopify books its courier outside Shopify, so an empty one there is the normal
        // case rather than something missing.
        : (o.channel === 'shopify' ? '<span class="dim">&mdash;</span>' : '<span class="dim">not set yet</span>')}
        ${next.action === 'seller_centre' ? `<a class="wtab__retry" href="${SELLER_CENTRE_ORDERS}" target="_blank" rel="noopener">${svg('warn')}Pickup failed: rearrange in Seller Centre</a>` : ''}</td>
      <td class="wtab__sla">${deadline(o) || '<span class="dim">&mdash;</span>'}</td>
    </tr>`;

  // Newest first, which is the order `pending` already returns them in. Every channel
  // stamps in UTC+8 now, so comparing the epochs across them means what it looks like.
  const table = `<div class="scroll wtab__wrap">
    <table class="wtab">
      <thead><tr>
        <th class="wtab__pick"><span class="vh">Select</span></th>
        <th>Channel</th><th>Order</th><th>Buyer</th><th>Time</th>
        <th class="num">Total</th><th>Courier</th><th>Ship by</th>
      </tr></thead>
      <tbody>${rows.map(row).join('')}</tbody>
    </table>
  </div>`;

  return shell({ user,
    csrf,
    title: 'Process Orders',
    range, errors, shopeeShop, generatedAt,
    view: 'process',
    // A worklist, not a report: it shows everything still waiting, so a date filter here
    // would only hide work. See loadOutstanding.
    hideRangeControls: true, scope: 'everything not yet arranged',
    readAt, settleFailed,
    flash,
    kpis: `<div class="strip">
      ${stat('Needs arranging', String(rows.length), rows.length > 0 ? 'flag' : 'ok')}
      ${stat('Waiting for courier', String(waiting))}
      ${stat('In transit', String(moving))}
    </div>`,
    script: `
(function () {
  // The deadline, kept honest while the page is open.
  //
  // The chips are rendered with a real value, so the page is right before this runs and
  // right without it. What this adds is that it stays right: a queue is left open on a
  // screen at the bench for hours, and a number that was true when the page loaded is a
  // number that quietly lies for the rest of the shift.
  //
  // Nothing here invents a deadline. It only re-reads the epoch each chip already
  // carries, which came from the platform's own SLA field. An order without one has no
  // chip at all rather than a guess.
  var chips = Array.prototype.slice.call(document.querySelectorAll('.sla[data-deadline]'));
  if (chips.length > 0) {
    var said = ${untilText.toString()};
    var toned = ${untilTone.toString()};
    var tick = function () {
      var now = Math.floor(Date.now() / 1000);
      chips.forEach(function (chip) {
        var at = Number(chip.getAttribute('data-deadline')) || 0;
        if (!at) return;
        var text = chip.querySelector('.sla__t');
        var next = said(at, now);
        if (text && text.textContent !== next) text.textContent = next;
        var tone = toned(at, now);
        if (chip.getAttribute('data-tone') !== tone) chip.setAttribute('data-tone', tone);
      });
    };
    tick();
    // Every fifteen seconds is enough for a display whose smallest unit is a minute, and
    // cheap enough to leave running all day.
    var timer = window.setInterval(tick, 15000);
    // A laptop lid closed over lunch suspends the timer; the numbers are hours stale when
    // it opens, and the first thing anybody does is look at them.
    document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
    window.addEventListener('pageshow', tick);
    window.addEventListener('beforeunload', function () { window.clearInterval(timer); });
  }

  // The pickup step, when Shopee asked for one. Rendered open so it still works with no
  // JavaScript; upgraded to a real modal here for the backdrop, Escape and focus trap.
  var pu = document.getElementById('pickup');
  if (pu) {
    if (pu.showModal) { pu.close(); pu.showModal(); }
    var all = document.getElementById('pu-all');
    var slots = Array.prototype.slice.call(pu.querySelectorAll('select[data-slot]'));
    if (all) {
      all.addEventListener('change', function () {
        if (!all.value) return;
        slots.forEach(function (slot) {
          Array.prototype.forEach.call(slot.options, function (option) {
            if (option.dataset.text === all.value) slot.value = option.value;
          });
        });
      });
    }
  }

  var form = document.getElementById('massform');
  if (!form) return;
  var picks = Array.prototype.slice.call(form.querySelectorAll('.wo__pick'));
  var counter = document.getElementById('n');
  var go = document.getElementById('go');

  var toggle = document.getElementById('pickall');

  function sync() {
    var n = picks.filter(function (p) { return p.checked; }).length;
    counter.textContent = n;
    // Nothing selected means nothing to do; a live button would only produce an error.
    go.disabled = n === 0;
    form.dataset.confirm = 'Arrange shipping for ' + n + ' orders at once?';
    // One control, and it says what pressing it will do rather than what is true now.
    var allOn = n > 0 && n === picks.length;
    toggle.textContent = allOn ? 'Clear all' : 'Select all';
    toggle.setAttribute('aria-pressed', allOn ? 'true' : 'false');
  }
  function setAll(v) {
    // Only what the filter left. Ticking the dimmed rows too would send the whole day out
    // when the operator meant one counter's worth - and picking several couriers at once
    // makes that mistake easier to make, not harder.
    picks.forEach(function (p) {
      if (v && !wanted(p.closest('.wo'))) return;
      p.checked = v;
    });
    sync();
  }

  picks.forEach(function (p) { p.addEventListener('change', sync); });

  // The whole row picks, not just the seventeen pixels of the tickbox. A row is one
  // parcel, so anywhere on it is the same instruction - except the deadline chip, which
  // carries a title worth reading without changing what is selected.
  Array.prototype.forEach.call(form.querySelectorAll('tr.wo'), function (tr) {
    tr.addEventListener('click', function (e) {
      if (e.target.closest('input, a, button, .sla')) return;
      var pick = tr.querySelector('.wo__pick');
      if (!pick) return;
      pick.checked = !pick.checked;
      sync();
    });
  });
  toggle.addEventListener('click', function () {
    setAll(toggle.getAttribute('aria-pressed') !== 'true');
  });

  /*
   * Selecting rather than hiding: a dropoff run covers some couriers but not others, and
   * the rest of the day's orders stay visible so nothing is forgotten.
   *
   * Several couriers at once, because a run is rarely one of them - JNE and J&T go to the
   * same counter. Each chip toggles its own courier in or out of the set, "Semua kurir"
   * empties the set, and an empty set means no courier filter at all rather than none
   * selected.
   *
   * The cut-off chip is a different axis and narrows whatever the couriers left: "JNE and
   * J&T that made today's cut-off" is a real errand, and it is the only reading of two
   * filters at once that is of any use.
   */
  var courierChips = Array.prototype.slice.call(form.querySelectorAll('.wl__bar button[data-carrier]'));
  var earlyChip = form.querySelector('.wl__bar button[data-early]');
  // 12.12 is a third axis: the ticked packs, any of them (a row can hold both).
  var promoChips = Array.prototype.slice.call(form.querySelectorAll('.wl__bar button[data-promo]'));
  var chosen = [];
  var promos = [];
  var onlyEarly = false;

  function wanted(card) {
    if (onlyEarly && card.dataset.early !== '1') return false;
    if (promos.length) {
      var held = card.dataset.promo ? card.dataset.promo.split(${JSON.stringify(PROMO_SPLIT)}) : [];
      if (!held.some(function (p) { return promos.indexOf(p) !== -1; })) return false;
    }
    if (chosen.length === 0) return true;
    return chosen.indexOf(card.dataset.carrier) !== -1;
  }

  function paint() {
    var filtering = chosen.length > 0 || promos.length > 0 || onlyEarly;
    picks.forEach(function (p) {
      var card = p.closest('.wo');
      var hit = wanted(card);
      p.checked = hit;
      card.classList.toggle('wo--dim', filtering && !hit);
    });

    courierChips.forEach(function (c) {
      var name = c.dataset.carrier;
      // The "all" chip reads as on precisely when nothing narrows the couriers, which is
      // what it means rather than what it does.
      var on = name === '' ? chosen.length === 0 : chosen.indexOf(name) !== -1;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    promoChips.forEach(function (c) {
      var on = promos.indexOf(c.dataset.promo) !== -1;
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    if (earlyChip) {
      earlyChip.classList.toggle('is-on', onlyEarly);
      earlyChip.setAttribute('aria-pressed', onlyEarly ? 'true' : 'false');
    }
    sync();
  }

  courierChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var name = chip.dataset.carrier;
      if (name === '') {
        chosen = [];
      } else {
        var at = chosen.indexOf(name);
        if (at === -1) chosen.push(name); else chosen.splice(at, 1);
      }
      paint();
    });
  });
  promoChips.forEach(function (chip) {
    chip.addEventListener('click', function () {
      var at = promos.indexOf(chip.dataset.promo);
      if (at === -1) promos.push(chip.dataset.promo); else promos.splice(at, 1);
      paint();
    });
  });
  if (earlyChip) earlyChip.addEventListener('click', function () { onlyEarly = !onlyEarly; paint(); });

  paint();
})();\n`,
    body: pickupDialog(pickup, csrf) + (rows.length === 0
      ? `<p class="empty">All orders have their shipping arranged.${
          waiting > 0 ? ` ${waiting} waiting for courier pickup.` : ''}</p>`
      : `<form method="post" id="massform" data-confirm="Arrange shipping for {n} orders at once?">
          ${hidden}
          <input type="hidden" name="action" value="mass_arrange">
          <div class="wl__bar">
            <button class="chip is-on" type="button" data-carrier="">All couriers <b>${rows.length}</b></button>
            ${carrierChips}
            ${promoChips ? `<span class="wl__sep" aria-hidden="true"></span>${promoChips}` : ''}
            ${early > 0 && early < rows.length
              ? `<span class="wl__sep" aria-hidden="true"></span>
                 <button class="chip" type="button" data-early>In before ${DISPATCH_HOUR_WITA}.00 WITA <b>${early}</b></button>`
              : ''}
            <span class="strip__grow"></span>
            <button class="chip" type="button" id="pickall" aria-pressed="true">Clear all</button>
          </div>
          ${table}
          <div class="wl__go">
            <button class="wo__go" type="submit" id="go">Arrange shipping for <span id="n">${rows.length}</span> orders</button>
          </div>
        </form>`),
  });
}

/**
 * Every instant pickup that has come in, newest first.
 *
 * The bell used to ring one on purpose to prove the chime worked. That answered a
 * question nobody had twice a day, and left the one they did have unanswered: which
 * instant orders came in, and when. An instant courier means a driver was dispatched, so
 * this is also the list of every time somebody had to drop what they were doing.
 *
 * Read from the orders themselves rather than from the alert feed. The feed is a
 * doorbell - capped, and expiring after two hours - and a doorbell is not a record.
 *
 * The test button lives here now. A button about alerts belongs on the page about
 * alerts, not in the chrome of every other page.
 */
export function renderExpressLog({ orders, range, errors, shopeeShop, generatedAt, csrf, flash, user = null }) {
  const rows = orders
    .map((o) => ({ order: o, service: expressService(o) }))
    .filter((r) => r.service?.tier === EXPRESS_INSTANT)
    .sort((a, b) => b.order.createdAt - a.order.createdAt);

  const waiting = rows.filter((r) => AWAITING_PACKING.has(r.order.stage)).length;
  const today = businessToday();
  const todays = rows.filter((r) => channelDate(r.order.createdAt, r.order.channel) === today).length;

  const byCourier = new Map();
  for (const { service } of rows) byCourier.set(service.courier, (byCourier.get(service.courier) ?? 0) + 1);

  const body = rows.map(({ order: o, service }) => {
    const stage = STAGE_META[o.stage] ?? { label: o.stage ?? '-', tone: 'dim' };
    return `<tr>
      <td class="nowrap">${escape(dateTime(o.createdAt, o.channel))}</td>
      <td>${channelTag(o)}</td>
      <td><span class="mono nowrap">${escape(o.id)}</span></td>
      <td class="nowrap">${escape(o.buyer) || '<span class="dim">&mdash;</span>'}</td>
      <td class="nowrap"><span class="xp__c">${escape(service.courier)}</span></td>
      <td class="num nowrap">${orderWorth(o)}</td>
      <td class="nowrap"><span class="${stage.tone}">${escape(stage.label)}</span></td>
    </tr>`;
  }).join('');

  return shell({ user,
    title: 'Pickup Instant',
    range, errors, shopeeShop, generatedAt,
    view: 'express',
    scope: 'instant & priority instant orders',
    flash, csrf,
    kpis: `
      <div class="strip">
        ${stat('Instant today', String(todays))}
        ${stat('Not packed yet', String(waiting), waiting > 0 ? 'flag' : 'ok')}
        ${stat('In this range', String(rows.length))}
      </div>`,
    body: rows.length === 0
      ? `<p class="empty">No instant orders in this range yet.</p>
         <div class="apply">${testButton(csrf)}</div>`
      : `<div class="filters">
          ${[...byCourier.entries()].sort((a, b) => b[1] - a[1])
            .map(([name, n]) => `<span class="chip">${escape(name)} <b>${n}</b></span>`).join('')}
          <span class="grow"></span>
          ${testButton(csrf)}
        </div>
        <div class="scroll"><table class="dense">
          <thead><tr>
            <th>Placed</th><th>Channel</th><th>Order</th><th>Buyer</th><th>Courier</th>
            <th class="num">Total</th><th>Status</th>
          </tr></thead>
          <tbody>${body}</tbody>
        </table></div>
        <div class="foot"><span>The bell only rings for orders that are paid and not packed yet; this is the full history.</span></div>`,
  });
}

const testButton = (csrf) => `<button class="chip" type="button" id="alerttest" data-csrf="${escape(csrf ?? '')}"
  title="Sound a test alert through the server, like a real order">&#128276; Test alert sound</button>`;

/* --- the stock export: the warehouse movement log, as the team's old sheet filed it --- */

/**
 * The Stok page's Export button and the sheet it opens.
 *
 * Two decisions, the format and the days, and then the one thing somebody wants to know
 * before they wait for a file: what is in it. The page carries the movement count per
 * day (a few hundred bytes), so the name of the file and how much it holds are on screen
 * while the dates are still being chosen, and a range with nothing in it says so instead
 * of handing over an empty sheet.
 *
 * It downloads with fetch rather than by navigating, so the button can say what is
 * happening - preparing, done, or why not - and the page underneath never blinks.
 */
/**
 * The same dialog for the Stok page's movement history, so both doors open one file:
 * the dialog, its styles and its script, ready to drop into another page.
 */
/**
 * The download sheet the Stok page has, for any log that is a list of dated rows: a
 * format, a range with quick presets, the file it will be, and what the range holds.
 * `kind` names the instance so two can share a page; `stats` says how a day's counts
 * read; `days` is either the counts inline or a URL the sheet fetches when it opens.
 */
const EXPORT_KINDS = {
  inventory: {
    id: 'stock-export', p: 'ix', dataset: 'inventory', file: 'Inventory', title: 'Export warehouse stock',
    text: 'History of goods in and out of the warehouse, one row per movement &mdash; same format as the Inventory Movement sheet.',
    since: 'Warehouse recorded on the dashboard since', emptyBefore: 'The warehouse is only recorded from', emptyIn: 'No stock movements in this range',
    stats: [['', 'movements'], ['is-in', 'in', '+'], ['is-out', 'out', '&minus;']],
  },
  labels: {
    id: 'label-export', p: 'lx', dataset: 'labels', file: 'Log Cetak Label', title: 'Export label print log',
    text: 'Every label that was printed, marked or failed &mdash; who, when, which order. One row per order per print.',
    since: 'Print log recorded since', emptyBefore: 'The print log is only recorded from', emptyIn: 'No labels were printed in this range',
    stats: [['', 'labels'], ['is-in', 'printed'], ['is-out', 'failed']],
  },
};

export function stockExportKit(data) { return exportKit('inventory', data); }
/** Today on the house calendar, for a page that only has a clock in seconds. */
const businessTodayForPage = (nowSeconds) => new Date((nowSeconds + 8 * 3600) * 1000).toISOString().slice(0, 10);
export function labelExportKit(data) { return exportKit('labels', data); }

function exportKit(kind, data) {
  const k = EXPORT_KINDS[kind];
  return {
    button: `<button class="exbtn" type="button" id="${k.id}-open" aria-haspopup="dialog">${svg('export')}Download</button>`,
    dialog: logExportDialog(k, data),
    style: EXPORT_STYLE + STOCK_EXPORT_STYLE,
    script: exportScript(k),
  };
}

function logExportDialog(k, { today, first, days, daysUrl = '' }) {
  const formats = [
    ['xlsx', 'Excel', 'Ready to process & pivot'],
    ['csv', 'CSV', 'Text for other tools'],
  ].map(([value, label, hint], i) => `
      <label class="ix__fmt">
        <input type="radio" name="format" value="${value}"${i === 0 ? ' checked' : ''}>
        <span class="ix__fmtb">
          <span class="ix__doc ix__doc--${value}" aria-hidden="true"><i>${value.toUpperCase()}</i></span>
          <span class="ix__fmtt">${label}<small>${hint}</small></span>
          <span class="ix__tick" aria-hidden="true">${svg('check')}</span>
        </span>
      </label>`).join('');
  const presets = [['today', 'Today'], ['yesterday', 'Yesterday'], ['7d', '7 days'], ['month', 'This month'], ['last-month', 'Last month'], ['all', 'All']]
    .map(([key, label]) => `<button class="ix__q" type="button" data-preset="${key}" aria-pressed="${key === 'month'}">${label}</button>`).join('');
  const from = `${today.slice(0, 8)}01`;
  const p = k.p;

  return `<dialog class="ex ix" id="${k.id}" aria-labelledby="${p}-title" aria-describedby="${p}-text">
  <form class="ex__box ix__box" method="get" action="/api/export" data-download data-today="${escape(today)}" data-first="${escape(first)}"${daysUrl ? ` data-days-url="${escape(daysUrl)}"` : ''}>
    <input type="hidden" name="dataset" value="${k.dataset}">
    <button class="ix__x" type="button" data-ix-close aria-label="Close">${svg('x')}</button>
    <span class="ex__ico" aria-hidden="true">${svg('export')}</span>
    <h2 class="ex__title" id="${p}-title" tabindex="-1" autofocus>${k.title}</h2>
    <p class="ex__text" id="${p}-text">${k.text}</p>

    <fieldset class="ex__set">
      <legend class="ex__leg">Format</legend>
      <div class="ix__fmts">${formats}</div>
    </fieldset>

    <fieldset class="ex__set">
      <legend class="ex__leg">Date range</legend>
      <div class="ix__quick" role="group" aria-label="Quick options">${presets}</div>
      <div class="ix__dates">
        <label><span>From</span><input type="date" name="from" id="${p}-from" value="${escape(from)}" max="${escape(today)}" required></label>
        <span class="ix__arrow" aria-hidden="true">${svg('chevR')}</span>
        <label><span>To</span><input type="date" name="to" id="${p}-to" value="${escape(today)}" max="${escape(today)}" required></label>
      </div>
      <p class="ex__note">${k.since} <span id="${p}-since">${escape(new Date(`${first}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))}</span>.</p>
    </fieldset>

    <section class="ix__out" aria-live="polite">
      <span class="ix__doc ix__doc--xlsx ix__doc--lg" id="${p}-doc" aria-hidden="true"><i>XLSX</i></span>
      <div class="ix__outb">
        <span class="ix__outl">Will download</span>
        <b class="ix__name" id="${p}-name">${escape(k.file)}.xlsx</b>
        <span class="ix__stats" id="${p}-stats"></span>
      </div>
    </section>
    <p class="ix__err" id="${p}-err" role="alert" hidden></p>

    <div class="ex__row">
      <button class="pu__no" type="button" data-ix-close>Cancel</button>
      <button class="pu__yes ix__go" type="submit" id="${p}-go">
        <span class="ix__go-idle">${svg('export')}Download</span>
        <span class="ix__go-busy" aria-hidden="true"><i class="ix__spin"></i>Preparing&hellip;</span>
        <span class="ix__go-done" aria-hidden="true">${svg('check')}Terunduh</span>
      </button>
    </div>
  </form>
  <script type="application/json" id="${p}-days">${JSON.stringify(days ?? {}).replaceAll('<', '\\u003c')}</script>
</dialog>`;
}

const STOCK_EXPORT_STYLE = `
/* The top-right button: same pill as the orders page, without the push to the far edge
   the filter row needs - the page head already puts it there. */
.exbtn--head{margin-left:0}
.ix{width:min(34rem,calc(100vw - 2rem))}
.ix__box{gap:1.05rem}
.ix__x{position:absolute; top:.85rem; right:.85rem; width:40px; height:40px; border-radius:50%; cursor:pointer;
  display:grid; place-items:center; color:var(--muted); border:1px solid var(--glass-line); background:var(--glass);
  transition:color var(--t-fast), border-color var(--t-fast), background var(--t-fast)}
.ix__x:hover{color:var(--fg); border-color:var(--brand); background:var(--glass-2)}
.ix__x:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ix__x .ico{width:16px; height:16px}
/* The heading takes the first focus so the sheet opens without a ring on any control;
   Tab goes on to the formats from there. */
.ix .ex__title:focus{outline:none}
/* Short enough not to scroll, so the button row sits in the flow: the orders sheet's
   sticky footer, with its fade and negative margins, rode up over the preview here. */
.ix .ex__row{position:static; margin:.35rem 0 0; padding:0; background:none}
.ix .ex__row::before{display:none}
.ix__fmts{display:grid; grid-template-columns:1fr 1fr; gap:.5rem}
.ix__fmt{display:block; cursor:pointer; position:relative}
.ix__fmt input{position:absolute; opacity:0; width:0; height:0}
.ix__fmtb{display:flex; align-items:center; gap:.75rem; padding:.75rem .85rem; min-height:64px; border-radius:16px;
  border:1px solid var(--glass-line); background:var(--glass);
  transition:border-color var(--t-fast), background var(--t-fast), box-shadow var(--t-base) var(--ease-out)}
.ix__fmt:hover .ix__fmtb{background:var(--glass-2)}
.ix__fmt input:checked + .ix__fmtb{border-color:color-mix(in srgb,var(--cta-a) 65%,transparent);
  background:color-mix(in srgb,var(--cta-a) 12%,transparent);
  box-shadow:0 10px 26px -18px color-mix(in srgb,var(--cta-a) 90%,transparent)}
.ix__fmt input:focus-visible + .ix__fmtb{outline:2px solid var(--brand); outline-offset:2px}
.ix__fmtt{display:flex; flex-direction:column; font-size:.9rem; font-weight:600; line-height:1.25; min-width:0}
.ix__fmtt small{font-size:.72rem; font-weight:400; color:var(--muted); margin-top:.12rem}
.ix__tick{margin-left:auto; width:22px; height:22px; flex:none; border-radius:50%; display:grid; place-items:center;
  border:1px solid var(--glass-line); color:transparent;
  transition:background var(--t-fast), border-color var(--t-fast), color var(--t-fast), transform var(--t-base) var(--ease-out)}
.ix__tick .ico{width:13px; height:13px; stroke-width:2.4}
.ix__fmt input:checked + .ix__fmtb .ix__tick{background:var(--cta-a); border-color:var(--cta-a); color:#fff; transform:scale(1.04)}
/* A sheet of paper with its corner folded and the format stamped on it: the format is
   recognised before it is read. Excel's green and a neutral slate for plain text. */
.ix__doc{--tone:#1D7A47; position:relative; flex:none; width:34px; height:42px; border-radius:6px 11px 6px 6px;
  background:linear-gradient(160deg,#FFFFFF,#E4E8E1);
  box-shadow:0 6px 14px -8px rgba(0,0,0,.55), inset 0 0 0 1px rgba(20,30,25,.10)}
.ix__doc::before{content:''; position:absolute; top:0; right:0; width:11px; height:11px; border-bottom-left-radius:4px;
  background:linear-gradient(225deg,transparent 50%,#C9CFC6 50%)}
.ix__doc::after{content:''; position:absolute; left:7px; right:7px; top:12px; height:10px;
  background:repeating-linear-gradient(to bottom, color-mix(in srgb,var(--tone) 35%,transparent) 0 1.5px, transparent 1.5px 4px)}
.ix__doc i{position:absolute; left:-5px; bottom:5px; padding:1px 4px; border-radius:4px; font-style:normal;
  font-size:.56rem; font-weight:800; letter-spacing:.04em; color:#fff; background:var(--tone);
  box-shadow:0 3px 8px -3px color-mix(in srgb,var(--tone) 80%,transparent); transition:background var(--t-base)}
.ix__doc--csv{--tone:#5B6B79}
.ix__doc--lg{width:46px; height:58px; border-radius:8px 14px 8px 8px}
.ix__doc--lg::before{width:15px; height:15px}
.ix__doc--lg::after{left:9px; right:9px; top:17px; height:16px}
.ix__doc--lg i{font-size:.66rem; bottom:8px; left:-7px; padding:2px 5px}
.ix__quick{display:flex; flex-wrap:wrap; gap:.4rem}
.ix__q{font:inherit; font-size:.78rem; padding:.42rem .85rem; min-height:36px; border-radius:999px; cursor:pointer;
  border:1px solid var(--glass-line); background:var(--glass); color:var(--muted);
  transition:background var(--t-fast), color var(--t-fast), border-color var(--t-fast)}
.ix__q:hover{background:var(--glass-2); color:var(--fg)}
.ix__q[aria-pressed="true"]{color:var(--fg); border-color:color-mix(in srgb,var(--brand) 60%,transparent);
  background:color-mix(in srgb,var(--brand) 16%,transparent)}
.ix__q:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.ix__dates{display:flex; align-items:stretch; gap:.4rem}
.ix__dates label{flex:1; min-width:0; display:flex; flex-direction:column; gap:.1rem; padding:.45rem .8rem;
  border-radius:14px; border:1px solid var(--glass-line); background:var(--glass); cursor:text;
  transition:border-color var(--t-fast), background var(--t-fast)}
.ix__dates label:focus-within{border-color:color-mix(in srgb,var(--brand) 65%,transparent); background:var(--glass-2)}
.ix__dates span{font-size:.64rem; font-weight:700; letter-spacing:.08em; text-transform:uppercase; color:var(--dim)}
.ix__dates input{min-width:0; min-height:30px; font:inherit; font-size:.9rem; font-weight:600; color:var(--fg);
  background:transparent; border:0; padding:0}
.ix__dates input:focus-visible{outline:none}
.ix__arrow{display:grid; place-items:center; color:var(--dim); flex:none}
.ix__arrow .ico{width:16px; height:16px}
.ix__out{display:flex; align-items:center; gap:1rem; padding:1rem 1.1rem; border-radius:18px;
  border:1px solid color-mix(in srgb,var(--brand) 30%,var(--glass-line));
  background:radial-gradient(120% 140% at 0% 0%, color-mix(in srgb,var(--brand) 16%,transparent), transparent 60%), var(--glass)}
.ix__outb{display:flex; flex-direction:column; gap:.18rem; min-width:0}
.ix__outl{font-size:.64rem; font-weight:700; letter-spacing:.09em; text-transform:uppercase; color:var(--dim)}
.ix__name{font-size:.98rem; font-weight:650; letter-spacing:-.01em; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.ix__stats{display:flex; flex-wrap:wrap; gap:.25rem .8rem; font-size:.78rem; color:var(--muted)}
.ix__stats b{color:var(--fg); font-weight:650; font-variant-numeric:tabular-nums}
.ix__stats .is-in b{color:var(--good)}
.ix__stats .is-out b{color:var(--act)}
.ix__stats .is-empty{color:var(--warn)}
.ix__stats.is-fresh{animation:ixfresh var(--t-base) var(--ease-out)}
@keyframes ixfresh{from{opacity:.25; transform:translateY(3px)}to{opacity:1; transform:none}}
.ix__err{margin:-.4rem 0 0; font-size:.8rem; color:var(--bad)}
.ix__go{position:relative}
.ix__go > span{display:inline-flex; align-items:center; justify-content:center; gap:.45rem}
.ix__go-busy,.ix__go-done{display:none !important}
.ix__go[data-state="busy"] .ix__go-idle,.ix__go[data-state="done"] .ix__go-idle{display:none}
.ix__go[data-state="busy"] .ix__go-busy,.ix__go[data-state="done"] .ix__go-done{display:inline-flex !important}
.ix__go[data-state="busy"]{cursor:progress; opacity:.92}
.ix__go[data-state="done"]{background:linear-gradient(155deg,#3E8F5E,#2C6E47)}
.ix__go:disabled:not([data-state]){opacity:.45; cursor:not-allowed; filter:saturate(.4)}
.ix__go .ico{width:16px; height:16px}
.ix__spin{width:15px; height:15px; border-radius:50%; border:2px solid rgba(255,255,255,.35); border-top-color:#fff;
  animation:ixspin .7s linear infinite}
@keyframes ixspin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){
  .ix__stats.is-fresh{animation:none}
  .ix__spin{animation-duration:1.6s}
  .ix__fmtb,.ix__tick,.ix__q{transition:none}
}
@media (max-width:520px){
  .ix__fmts{grid-template-columns:1fr}
  .ix__dates{flex-direction:column}
  .ix__arrow{display:none}
}
`;

function exportScript(k) {
  return `
(function () {
  var dialog = document.getElementById('${k.id}');
  var open = document.getElementById('${k.id}-open');
  if (!dialog || !open) return;
  var form = dialog.querySelector('form');
  var from = document.getElementById('${k.p}-from');
  var to = document.getElementById('${k.p}-to');
  var go = document.getElementById('${k.p}-go');
  var nameEl = document.getElementById('${k.p}-name');
  var stats = document.getElementById('${k.p}-stats');
  var doc = document.getElementById('${k.p}-doc');
  var err = document.getElementById('${k.p}-err');
  // Read as attributes: the hidden input named "dataset" shadows form.dataset.
  var today = form.getAttribute('data-today');
  var first = form.getAttribute('data-first');
  var days = {};
  try { days = JSON.parse(document.getElementById('${k.p}-days').textContent) || {}; } catch (e) {}
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var idNum = function (n) { return Number(n).toLocaleString('id-ID'); };
  var busy = false;

  // A log too costly to count on every page load says where its counts are; they are
  // fetched the first time the sheet opens.
  var daysUrl = form.getAttribute('data-days-url'), daysLoaded = !daysUrl;
  function show() {
    reset(); if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', '');
    if (!daysLoaded) {
      daysLoaded = true; stats.innerHTML = '<span class="is-empty">Counting…</span>';
      fetch(daysUrl, { credentials: 'same-origin', cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; })
        .then(function (d) {
          days = d.days || {};
          if (d.first) {
            first = d.first;
            var since = document.getElementById('${k.p}-since');
            if (since) since.textContent = new Date(first + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
          }
          render();
        }).catch(function () { render(); });
    }
  }
  function hide() { if (busy) return; if (dialog.close) dialog.close(); else dialog.removeAttribute('open'); }
  open.addEventListener('click', show);
  dialog.querySelectorAll('[data-ix-close]').forEach(function (b) { b.addEventListener('click', hide); });
  dialog.addEventListener('cancel', function (e) { if (busy) e.preventDefault(); });
  dialog.addEventListener('click', function (e) { if (e.target === dialog) hide(); });

  // Dates are plain YYYY-MM-DD strings in the house calendar; arithmetic happens at UTC
  // midnight so no browser timezone can shift a day.
  function shift(d, n) { return new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10); }
  var PRESETS = {
    today: function () { return [today, today]; },
    yesterday: function () { var y = shift(today, -1); return [y, y]; },
    '7d': function () { return [shift(today, -6), today]; },
    month: function () { return [today.slice(0, 8) + '01', today]; },
    'last-month': function () { var end = shift(today.slice(0, 8) + '01', -1); return [end.slice(0, 8) + '01', end]; },
    all: function () { return [first, today]; },
  };

  // The same name the server gives the file: "Inventory 1 - 29 Oct 2026.xlsx".
  function filename(a, b, ext) {
    var p = a.split('-').map(Number), q = b.split('-').map(Number);
    var day = function (y, m, d) { return d + ' ' + MONTHS[m - 1] + ' ' + y; };
    var span;
    if (a === b) span = day(q[0], q[1], q[2]);
    else if (p[0] === q[0] && p[1] === q[1]) span = p[2] + ' - ' + day(q[0], q[1], q[2]);
    else if (p[0] === q[0]) span = p[2] + ' ' + MONTHS[p[1] - 1] + ' - ' + day(q[0], q[1], q[2]);
    else span = day(p[0], p[1], p[2]) + ' - ' + day(q[0], q[1], q[2]);
    return ${JSON.stringify(k.file)} + ' ' + span + '.' + ext;
  }
  function format() { return form.querySelector('input[name=format]:checked').value; }
  // What the server will be asked for: in order and not past today. The days asked for
  // name the file even where the log has nothing yet - "1 - 29 Oct" is the month the
  // team means, though the warehouse only started on the 6th.
  function range() {
    var a = from.value || today, b = to.value || today;
    if (a > b) { var t = a; a = b; b = t; }
    if (b > today) b = today;
    if (a > today) a = today;
    return { from: a, to: b, empty: b < first };
  }

  function render() {
    var r = range(), ext = format();
    nameEl.textContent = filename(r.from, r.to, ext);
    nameEl.title = nameEl.textContent;
    doc.className = 'ix__doc ix__doc--lg ix__doc--' + ext;
    doc.firstChild.textContent = ext.toUpperCase();
    var n = 0, inU = 0, outU = 0;
    if (!r.empty) for (var d = r.from; d <= r.to; d = shift(d, 1)) {
      var v = days[d];
      if (v) { n += v[0]; inU += v[1]; outU += v[2]; }
    }
    stats.innerHTML = n
      ? '<span><b>' + idNum(n) + '</b> ${k.stats[0][1]}</span>'
        + (inU ? '<span class="${k.stats[1][0]}"><b>${k.stats[1][2] || ''}' + idNum(inU) + '</b> ${k.stats[1][1]}</span>' : '')
        + (outU ? '<span class="${k.stats[2][0]}"><b>${k.stats[2][2] || ''}' + idNum(outU) + '</b> ${k.stats[2][1]}</span>' : '')
      : '<span class="is-empty">' + (r.empty ? '${k.emptyBefore} ' + first.split('-').reverse().join('/') : '${k.emptyIn}') + '</span>';
    stats.classList.remove('is-fresh'); void stats.offsetWidth; stats.classList.add('is-fresh');
    go.disabled = !n;
    err.hidden = true;
  }
  function press(key) {
    dialog.querySelectorAll('[data-preset]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.preset === key)); });
  }
  function reset() { busy = false; go.removeAttribute('data-state'); render(); }

  dialog.querySelectorAll('[data-preset]').forEach(function (b) {
    b.addEventListener('click', function () {
      var r = PRESETS[b.dataset.preset]();
      from.value = r[0]; to.value = r[1];
      press(b.dataset.preset); render();
    });
  });
  [from, to].forEach(function (input) {
    input.addEventListener('change', function () {
      if (from.value && to.value && from.value > to.value) { var t = from.value; from.value = to.value; to.value = t; }
      // Typed past today: the field says what will be used.
      if (from.value > today) from.value = today;
      if (to.value > today) to.value = today;
      press(''); render();
    });
  });
  form.querySelectorAll('input[name=format]').forEach(function (r) { r.addEventListener('change', render); });

  // Fetched, not navigated: the button can say "preparing" and then "done", an error
  // stays in the sheet next to the button, and the page's loading veil never arms.
  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy || go.disabled) return;
    var r = range(), ext = format();
    var url = form.getAttribute('action') + '?dataset=${k.dataset}&format=' + ext + '&from=' + r.from + '&to=' + r.to;
    busy = true; go.setAttribute('data-state', 'busy'); err.hidden = true;
    fetch(url, { credentials: 'same-origin' }).then(function (res) {
      if (!res.ok) throw new Error(res.status === 401 ? 'Session expired - sign in again and retry.' : 'Server refused (' + res.status + '). Try again in a moment.');
      return res.blob();
    }).then(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = filename(r.from, r.to, ext);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
      go.setAttribute('data-state', 'done');
      setTimeout(function () { busy = false; hide(); }, 1100);
    }).catch(function (error) {
      busy = false; go.removeAttribute('data-state');
      err.textContent = error.message || 'Download failed.'; err.hidden = false;
    });
  });
  render();
})();
`;
}

/** Stock view: the ledger is the master, and every deviation is named. */



/**
 * The form for a sale that never went through a marketplace.
 *
 * Built for someone entering a stack of consignment slips, so it optimises for the tenth
 * entry rather than the first: the source is one click, the code is already filled in,
 * the money columns are monospaced and right-aligned so a missing zero is visible, and
 * the running total never scrolls off. Every number is checked again on the server - the
 * live arithmetic here is a courtesy, not the authority.
 */
/* The consignment shop picker on the Transaksi manual form. */
const CSX_STYLE = `
.csx__card{margin-top:.85rem; padding:.9rem 1rem; border-radius:14px; border:1px solid var(--line); background:color-mix(in srgb, var(--fg) 2.5%, var(--panel)); display:flex; flex-direction:column; gap:.75rem; animation:rise .24s var(--ease-out, ease) both}
.csx__card[hidden]{display:none}
.csx__row{display:grid; grid-template-columns:2.6rem minmax(0,1fr) auto; gap:.85rem; align-items:center}
.csx__mono{display:grid; place-items:center; width:2.6rem; height:2.6rem; border-radius:12px; font-size:.78rem; font-weight:600; letter-spacing:.04em; color:var(--brand); background:color-mix(in srgb, var(--brand) 12%, transparent); border:1px solid color-mix(in srgb, var(--brand) 22%, transparent)}
.csx__who{display:flex; flex-direction:column; gap:.2rem; min-width:0}
.csx__who b{font-size:.95rem; font-weight:500}
.csx__who span{display:flex; align-items:center; gap:.3rem; font-size:.76rem; color:var(--dim); min-width:0}
.csx__who .ico{width:13px; height:13px; flex:none}
.csx__wa{display:inline-flex; align-items:center; gap:.45rem; min-height:40px; padding:.3rem .85rem .3rem .65rem; border-radius:999px; font-size:.8rem; white-space:nowrap; text-decoration:none; color:#5fd38a; background:color-mix(in srgb, #25D366 10%, transparent); border:1px solid color-mix(in srgb, #25D366 28%, transparent); transition:background-color .18s, border-color .18s}
a.csx__wa:hover{background:color-mix(in srgb, #25D366 18%, transparent); border-color:color-mix(in srgb, #25D366 50%, transparent)}
a.csx__wa:focus-visible{outline:2px solid #25D366; outline-offset:2px}
.csx__wa .ico{width:16px; height:16px}
.csx__wa--none{color:var(--warn); background:none; border-color:var(--line)}
.csx__stock{display:flex; flex-wrap:wrap; align-items:center; gap:.35rem; padding-top:.7rem; border-top:1px solid var(--line)}
.csx__lbl{font-size:.66rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--dim); margin-right:.3rem}
.csx__chip{display:inline-flex; align-items:center; gap:.35rem; font-size:.76rem; padding:.22rem .65rem; border-radius:999px; border:1px solid var(--line); color:var(--muted); background:var(--panel)}
.csx__chip b{color:var(--good); font-weight:600} .csx__chip.is-short b{color:var(--bad)}
.csx__chip--empty{border-style:dashed}
.fset[data-cust-cs] .fld__hint a{color:var(--brand)}
@media (max-width:640px){ .csx__row{grid-template-columns:2.4rem minmax(0,1fr)} .csx__wa{grid-column:1 / -1; justify-self:start} }
@media (prefers-reduced-motion:reduce){ .csx__card{animation:none} }
`;

export function renderManual({
  range, errors, shopeeShop, generatedAt, csrf, flash, source, code, today, contacts = [],
  existingCodes = [], images = {}, seqTail = '', prices = {}, user = null, editing = null, consignees = [],
}) {
  /*
   * The same form, filled in, when an order is being corrected rather than entered.
   *
   * Two things are deliberately not editable. The code is the order's identity in the
   * orders table, so changing it would orphan the row it names and let a second one be
   * created beside it. And the source decides the tag and the term; changing it is not a
   * correction but a different sale, which is what delete-and-re-enter is for.
   */
  const edit = editing ?? null;
  const chosen = SOURCE_OPTIONS.find((o) => o.prefix === (edit ? String(edit.source ?? '').toUpperCase() : source))
    ?? SOURCE_OPTIONS[0];

  const sources = SOURCE_OPTIONS
    .filter((o) => !edit || o.prefix === chosen.prefix)
    .map((o) => `
    <label class="src__o${edit ? ' src__o--fixed' : ''}">
      <input type="radio" name="source" value="${o.prefix}" ${o.prefix === chosen.prefix ? 'checked' : ''}
             ${edit ? 'readonly tabindex="-1"' : ''}
             data-term="${o.termDays}" data-label="${escape(o.label)}">
      <span class="src__b">
        <span class="src__p">${o.prefix}</span>
        <span class="src__l">${escape(o.label)}</span>
        <span class="src__t">Net ${o.termDays}</span>
      </span>
    </label>`).join('');

  /** The author suffix is added again on save, so it must not be edited back in by hand. */
  const noteOf = (order) => String(order?.note ?? '')
    .replace(/\s*-\s*(ditambahkan|diubah) oleh .*$/u, '')
    .trim();

  const editLines = edit ? (edit.finance?.lines?.length ? edit.finance.lines : (edit.lines ?? [])) : [];

  /*
   * Only what the storefront sells.
   *
   * The list used to be the whole master catalogue, which meant somebody entering a
   * consignment slip was offered a Shopee-only listing, two superseded spellings of the
   * protocol, and four free gifts - nine products with no price to write them up at.
   *
   * The fallback is deliberate rather than defensive: if the price sync has never run,
   * an empty dropdown would be a form nobody can use, so the full catalogue comes back
   * and the banner says why the prices are missing.
   */
  const offered = sellableInShopify(prices);
  const fromShopify = offered.length > 0;
  let catalogue = fromShopify
    ? offered
    : SELLABLE.map((p) => ({ ...p, price: 0 }));

  /*
   * A line already on the order keeps its product, whatever the storefront sells today.
   *
   * The list is narrowed to what Shopify prices, and an edited order can carry a gift SKU
   * or a listing that has since been retired. Dropping those options would silently empty
   * the select on a row the operator never touched, and the save would then rebuild the
   * sale without it.
   */
  if (edit) {
    const have = new Set(catalogue.map((p) => p.sku));
    for (const line of editLines) {
      const sku = String(line.sku ?? '').trim();
      if (!sku || have.has(sku)) continue;
      have.add(sku);
      const known = SELLABLE.find((p) => p.sku === sku);
      catalogue = [...catalogue, {
        sku,
        name: known?.name ?? line.name ?? sku,
        category: known?.category ?? 'gift',
        price: Number(line.unitPrice) || 0,
      }];
    }
  }

  // Grouped so a long flat list does not have to be read top to bottom every time.
  const byCategory = new Map();
  for (const product of catalogue) {
    if (!byCategory.has(product.category)) byCategory.set(product.category, []);
    byCategory.get(product.category).push(product);
  }
  // Each option carries the price Shopify sells it at, copied into our own store by the
  // daily job. The field is still editable - a consignment is often discounted - but
  // nobody has to go and look the number up.
  const productOptions = [...byCategory.entries()]
    .map(([category, items]) => `<optgroup label="${escape(CATEGORIES[category] ?? category)}">${
      items.map((p) => `<option value="${escape(p.sku)}" data-price="${p.price}">${escape(p.name)}</option>`).join('')
    }</optgroup>`)
    .join('');

  const lineRow = (index, line = null) => {
    // A discount typed as a percentage is stored as rupiah and remembered as a percent.
    // Restoring it as rupiah would be arithmetically identical and still wrong: the
    // operator gave an instruction, and the form should show the instruction back.
    const percent = line && Number.isFinite(Number(line.discountPercent));
    const discount = percent ? Number(line.discountPercent) : Number(line?.unitDiscount ?? 0);
    const picture = line ? (images[line.sku]?.thumb || images[line.sku]?.url || '') : '';
    return `
    <div class="ln" data-row>
      <span class="ln__prod">
        <img class="ln__pic" alt="" width="38" height="38" ${picture ? `src="${escape(picture)}"` : 'hidden'}>
        <select name="sku" aria-label="Product row ${index + 1}">
          <option value="">Choose a product&hellip;</option>
          ${line ? productOptions.replace(`value="${escape(String(line.sku ?? ''))}"`, `value="${escape(String(line.sku ?? ''))}" selected`) : productOptions}
        </select>
      </span>
      <input type="number" name="qty" value="${escape(String(line?.qty ?? 1))}" min="1" step="1" inputmode="numeric" aria-label="Quantity">
      <input type="number" name="unitPrice" value="${line ? escape(String(Number(line.unitPrice) || 0)) : ''}" min="0" step="1" inputmode="numeric" placeholder="Price" aria-label="Unit price">
      <span class="ln__disc">
        <input type="number" name="unitDiscount" value="${escape(String(discount || 0))}" min="0" step="1" inputmode="numeric"
               ${percent ? 'max="100"' : ''} aria-label="Discount row ${index + 1}">
        <span class="seg" role="group" aria-label="Discount unit row ${index + 1}">
          <button class="seg__b${percent ? '' : ' is-on'}" type="button" data-mode="rp" aria-pressed="${percent ? 'false' : 'true'}">Rp</button>
          <button class="seg__b${percent ? ' is-on' : ''}" type="button" data-mode="pct" aria-pressed="${percent ? 'true' : 'false'}">%</button>
        </span>
        <input type="hidden" name="discountMode" value="${percent ? 'pct' : 'rp'}">
      </span>
      <span class="ln__t" data-line-total>&mdash;</span>
      <button class="ln__x" type="button" data-remove aria-label="Remove row ${index + 1}">&times;</button>
    </div>`;
  };

  /*
   * The half of a resend that no other source has.
   *
   * Rendered always and shown by the source radio, because choosing RS must not cost a
   * page load - the operator is standing in front of a mistake and the whole form is
   * already open.
   *
   * Two things live here. The order being put right, which a resend without is a free
   * parcel with no reason recorded. And the goods that went out wrongly, priced, because
   * they are not coming back and their value is the only thing this transaction owes the
   * books. The replacement above is free whatever is typed into it; the server zeroes it.
   */
  const wrongRow = (index) => `
    <div class="ln ln--wrong" data-wrong>
      <span class="ln__prod">
        <img class="ln__pic" alt="" width="38" height="38" hidden>
        <select name="wsku" aria-label="Goods already sent, row ${index + 1}">
          <option value="">Choose a product&hellip;</option>
          ${productOptions}
        </select>
      </span>
      <input type="number" name="wqty" value="1" min="1" step="1" inputmode="numeric" aria-label="Quantity of goods already sent">
      <input type="number" name="wunitPrice" value="" min="0" step="1" inputmode="numeric" placeholder="Value" aria-label="Unit value">
      <span class="ln__t" data-wrong-total>&mdash;</span>
      <button class="ln__x" type="button" data-remove-wrong aria-label="Remove row ${index + 1}">&times;</button>
    </div>`;

  /*
   * Which order went wrong comes first, because everything else is read off it.
   *
   * The customer, the address and the replacement goods are all answered by that one
   * question, and two of them fill themselves in the moment it is answered. Asking it
   * after the product rows had the operator typing things the form was about to know.
   */
  const resendRef = edit ? '' : `
    <div class="fset" id="rsref" hidden>
      <h3 class="fset__h">Original order</h3>
      <div class="flds flds--one">
        <div class="fld rsf">
          <label for="resendFor">Original order ID</label>
          <input id="resendFor" name="resendFor" maxlength="64" autocomplete="off" spellcheck="false"
                 role="combobox" aria-expanded="false" aria-controls="rs-picks" aria-autocomplete="list"
                 placeholder="e.g. 2609ABCDE or #11143">
          <input type="hidden" name="resendChannel" id="resendChannel">
          <ul class="pick0s" id="rs-picks" role="listbox" aria-label="Matching orders" hidden></ul>
          <span class="fld__hint" id="rs-status" role="status" aria-live="polite">Type part of the order ID &mdash; choices appear as you type.</span>
          <div class="rsprev" id="rs-preview" hidden></div>
        </div>
      </div>
    </div>`;

  const resendFieldset = edit ? '' : `
    <div class="fset fset--key fset--sent" id="rsfields" hidden>
      <h3 class="fset__h"><span class="fset__i" aria-hidden="true">${svg('cube')}</span>
        <span>Goods already sent to the customer</span><span class="req" data-req-wrong>Required</span></h3>
      <p class="fld__hint rs__note">The goods below were already sent to the customer. Per SOP they are not taken back -
        so their value is booked as a damaged-goods expense, not as a sale. The goods to resend
        above are the replacement, and it is free.</p>
      <div class="lnh lnh--wrong"><span>Product</span><span>Qty</span><span>Value</span><span>Subtotal</span><span></span></div>
      <div id="wlines">${wrongRow(0)}</div>
      <button class="addln" type="button" id="addwln">+ Add row</button>
    </div>`;

  /*
   * A consignment slip is billed to one of our consignment shops, picked from the list on
   * Stok → Consignment, and comes off that shop's stock. So for CS the customer block is
   * this one dropdown: name, phone and address are the shop's own, read by the server
   * from its record. A slip typed before shops were named is edited the old way.
   */
  const csMode = !edit || Boolean(edit.consignee);
  const picked = edit?.consignee ?? '';
  const shopCard = (s) => {
    const link = waLink(s.phone);
    const stock = (s.stock ?? []).filter((x) => x.qty !== 0);
    return `<div class="csx__card" data-card-for="${escape(s.id)}"${s.id === picked ? '' : ' hidden'}>
      <div class="csx__row">
        <span class="csx__mono" aria-hidden="true">${escape(String(s.name).replace(/\(.*?\)/g, ' ').split(/[\s&]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase())}</span>
        <span class="csx__who"><b>${escape(s.name)}</b><span>${s.address ? `${svg('pin')}${escape(s.address)}` : 'Address not set'}</span></span>
        ${link ? `<a class="csx__wa" href="${escape(link)}" target="_blank" rel="noopener noreferrer" aria-label="Chat on WhatsApp ${escape(s.name)}">${svg('chat')}<span class="mono">${escape(phoneDisplay(s.phone))}</span></a>`
          : `<span class="csx__wa csx__wa--none">${s.phoneRaw ? `${svg('warn')}<span class="mono">${escape(s.phoneRaw)}</span>` : 'No number'}</span>`}
      </div>
      <div class="csx__stock"><span class="csx__lbl">Stock at the shop</span>${stock.length
        ? stock.map((x) => `<span class="csx__chip${x.qty < 0 ? ' is-short' : ''}"><b class="mono">${escape(String(x.qty))}</b> ${escape(x.name)}</span>`).join('')
        : '<span class="csx__chip csx__chip--empty">No goods yet - send some first from Stock → Consignment</span>'}</div>
    </div>`;
  };
  const shopPicker = !csMode ? '' : `
            <div class="fset" data-cust-cs${chosen.prefix === 'CS' ? '' : ' hidden'}>
              <h3 class="fset__h"><span class="fset__i" aria-hidden="true">${svg('store')}</span><span>Consignment shop</span></h3>
              <div class="fld">
                <label for="consignee">Shop</label>
                <select id="consignee" name="consignee" required${chosen.prefix === 'CS' ? '' : ' disabled'}>
                  <option value="">${consignees.length ? 'Choose a consignment shop&hellip;' : 'The shop list could not be read - reload the page'}</option>
                  ${consignees.map((s) => `<option value="${escape(s.id)}"${s.id === picked ? ' selected' : ''}>${escape(s.name)}</option>`).join('')}
                </select>
                <span class="fld__hint">Billed in this shop's name, and <b>this shop's</b> stock is the one reduced &mdash; not the warehouse stock. New shops are added under <a href="?view=stock&amp;tab=consignment">Stock &rarr; Consignment</a>.</span>
              </div>
              ${consignees.map(shopCard).join('')}
            </div>`;

  return shell({ user,
    csrf,
    style: CSX_STYLE,
    title: edit ? `Edit ${edit.id}` : 'Manual transaction',
    range,
    errors,
    shopeeShop,
    generatedAt,
    view: 'manual',
    flash,
    hideRangeControls: true,
    kpis: '<div class="backbar"><a class="chip" href="?view=orders">&larr; Back</a></div>',
    body: `
      ${fromShopify ? '' : `<div class="alert alert--soft">${svg('warn')}<span>Shopify prices are not synced yet, so the product list still shows the whole catalogue and prices must be entered by hand.</span></div>`}
      <form method="post" id="mxform" data-confirm="${edit
        ? `Save changes to ${escape(edit.id)}?`
        : 'Save this transaction?'}">
        <input type="hidden" name="csrf" value="${escape(csrf)}">
        <input type="hidden" name="view" value="manual">
        <input type="hidden" name="action" value="${edit ? 'manual_update' : 'manual_invoice'}">
        ${edit ? '' : '<input type="hidden" name="back" value="?view=manual">'}

        <div class="mx">
          <div class="panel">
            <div class="fset">
              <h3 class="fset__h">Source</h3>
              <div class="src">${sources}</div>
            </div>

            ${resendRef}

            <div class="fset">
              <h3 class="fset__h">Detail</h3>
              <div class="flds">
                <div class="fld fld--mono">
                  <label for="code">Transaction code</label>
                  <!-- The hyphen is escaped: browsers compile pattern with the v flag, where a bare
                       trailing "-" in a class is a syntax error and the whole pattern is silently
                       dropped. Unescaped, this checked nothing, and LB-260921-000011~ got through. -->
                  <input id="code" name="code" value="${escape(edit ? edit.id : code)}" required maxlength="43"
                         pattern="[A-Za-z]{2}-[A-Za-z0-9\\-]{1,40}" ${edit ? 'readonly' : 'data-code'}>
                  ${edit ? '<span class="fld__hint">The code cannot be changed: it identifies this transaction.</span>' : ''}
                </div>
                <div class="fld">
                  <label for="date">Date</label>
                  <input id="date" name="date" type="date" value="${escape(edit ? channelDate(edit.createdAt, BENCH_CHANNEL) : today)}" max="${escape(today)}" required>
                </div>
                <div class="fld">
                  <label for="shipping">Shipping</label>
                  <input id="shipping" name="shipping" type="number" value="${escape(String(edit?.finance?.shipping ?? 0))}" min="0" step="1" inputmode="numeric">
                </div>
              </div>
            </div>

            ${shopPicker}

            <div class="fset" data-cust-other${csMode && chosen.prefix === 'CS' ? ' hidden' : ''}>
              <h3 class="fset__h">Customer</h3>
              <div class="flds">
                <div class="fld">
                  <label for="buyer">Customer name</label>
                  <input id="buyer" name="buyer" list="mxcontacts" maxlength="120" autocomplete="off"
                         value="${escape(edit?.buyer ?? '')}" placeholder="Name of a person or shop" data-customer>
                  <span class="fld__hint" data-customer-hint>Empty: billed in the name of ${escape(chosen.label)}</span>
                </div>
                <div class="fld">
                  <label for="buyerPhone">Phone number</label>
                  <input id="buyerPhone" name="buyerPhone" type="tel" maxlength="40" autocomplete="off" value="${escape(edit?.buyerPhone ?? '')}" placeholder="08...">
                </div>
                <div class="fld">
                  <label for="buyerEmail">Email</label>
                  <!-- The browser calls ika@treelogy a valid address and the server does not, so a typed-in
                       sale was refused after submit and the whole form lost. The pattern is the
                       server's own rule (src/sales/manual.js), caught before anything is sent. -->
                  <input id="buyerEmail" name="buyerEmail" type="email" maxlength="120" autocomplete="off" value="${escape(edit?.buyerEmail ?? '')}" placeholder="name@example.com"
                         pattern="[^\\s@]+@[^\\s@]+\\.[^\\s@]+" title="Full email with domain, e.g. name@treelogy.com">
                </div>
                <div class="fld">
                  <label for="carrier">Courier</label>
                  <select id="carrier" name="carrier">
                    <option value="">Not set yet</option>
                    ${MANUAL_CARRIERS.map((name) => `<option value="${escape(name)}"${edit?.carrier === name ? ' selected' : ''}>${escape(name)}</option>`).join('')}
                  </select>
                </div>
              </div>
              <div class="flds flds--one">
                <div class="fld">
                  <label for="shipTo">Address</label>
                  <textarea id="shipTo" name="shipTo" rows="2" maxlength="400"
                            placeholder="Street, village, district, city, province, postal code">${escape(edit?.shipTo ?? '')}</textarea>
                </div>
              </div>
              <datalist id="mxcontacts">${
                contacts.map((c) => `<option value="${escape(c)}"></option>`).join('')
              }</datalist>
            </div>

            <div class="fset" data-lines-set>
              <h3 class="fset__h"><span class="fset__i" aria-hidden="true">${svg('truck')}</span>
                <span data-lines-h>Products</span><span class="req" data-req-lines>Required</span></h3>
              <div class="lnh">
                <span>Product</span><span>Qty</span><span>Price</span><span>Discount</span><span>Subtotal</span><span></span>
              </div>
              <div id="lines">${editLines.length > 0 ? editLines.map((line, i) => lineRow(i, line)).join('') : lineRow(0)}</div>
              <button class="addln" type="button" id="addln">+ Add row</button>
            </div>

            ${resendFieldset}

            <div class="fset">
              <h3 class="fset__h">Note</h3>
              <div class="fld">
                <label for="note">Note</label>
                <input id="note" name="note" maxlength="200" value="${escape(noteOf(edit))}" placeholder="e.g. left at shop A, 7-day terms">
              </div>
            </div>
          </div>

          <aside class="mx__side">
            <div class="panel sum">
              <div class="sum__r"><span>Products</span><b data-sum-goods>Rp0</b></div>
              <div class="sum__r"><span>Shipping</span><b data-sum-ship>Rp0</b></div>
              <div class="sum__r"><span>Terms</span><b data-sum-term>Net ${chosen.termDays}</b></div>
              <div class="sum__r"><span>Due</span><b data-sum-due>&mdash;</b></div>
              <div class="sum__r sum__r--wrong" data-wrong-row hidden><span>Value of goods sent</span><b data-sum-wrong>Rp0</b></div>
              <div class="sum__t"><span data-total-label>Total</span><b data-sum-total>Rp0</b></div>
              <input type="hidden" name="total" data-total-field value="0">
              <button class="sum__go" type="submit" id="mxgo" data-sell="${edit ? 'Save changes' : 'Save'}"
                disabled>${edit ? 'Save changes' : 'Save'}</button>
            </div>
          </aside>
        </div>
      </form>`,
    script: `
(function () {
  var form = document.getElementById('mxform');
  if (!form) return;

  var lines = document.getElementById('lines');
  var template = lines.firstElementChild.cloneNode(true);
  var codeField = form.querySelector('[data-code]');
  // Editing an existing transaction rather than entering a new one. The code is fixed,
  // the source is fixed, and the rows arrive already filled in.
  var editing = form.querySelector('[name="action"]').value === 'manual_update';
  var code = form.querySelector('[name="code"]').value;
  var customerHint = form.querySelector('[data-customer-hint]');
  var dateField = form.querySelector('input[name="date"]');
  var shipField = form.querySelector('input[name="shipping"]');
  var go = document.getElementById('mxgo');
  // Everything a resend adds. Absent while editing, which is why each use is guarded.
  var rsFields = document.getElementById('rsfields');
  var rsRef = document.getElementById('rsref');
  var wlines = document.getElementById('wlines');
  var linked = document.getElementById('resendFor');
  var resending = function () { return source().value === 'RS'; };
  var existing = ${JSON.stringify(existingCodes)};
  // Thumbnails by SKU, so picking a product shows what it looks like - a check against
  // choosing the 90-gram powder when the slip says 180.
  var pictures = ${JSON.stringify(Object.fromEntries(Object.entries(images).map(([k, v]) => [k, v.thumb || v.url || ''])))};
  function showPicture(row) {
    var pic = row.querySelector('.ln__pic'); var sku = row.querySelector('select').value;
    if (pictures[sku]) { pic.src = pictures[sku]; pic.hidden = false; } else { pic.hidden = true; pic.removeAttribute('src'); }
  }
  // The code is only regenerated while it still looks generated. The moment someone
  // types their own, the source and date stop overwriting it.
  var codeIsOurs = true;

  var rupiah = function (n) { return 'Rp' + Math.round(n).toLocaleString('id-ID'); };

  /**
   * What the discount on this row is worth per unit, in rupiah.
   *
   * A percentage is only ever a way of saying an amount, so it is turned into one here
   * and again on the server - which is the side that decides. Over 100% is clamped
   * rather than allowed to make the line negative.
   */
  function discountOf(row, price) {
    var field = row.querySelector('[name="unitDiscount"]');
    var mode = row.querySelector('[name="discountMode"]').value;
    var value = Number(field && field.value);
    if (!isFinite(value) || value <= 0) return 0;
    if (mode !== 'pct') return value;
    return Math.round(price * Math.min(value, 100) / 100);
  }
  var num = function (el) { var v = Number(el && el.value); return isFinite(v) ? v : 0; };

  function source() {
    var picked = form.querySelector('input[name="source"]:checked');
    return picked || form.querySelector('input[name="source"]');
  }

  // The reserved tail is what makes the code unique; source and date only dress it.
  var seqTail = ${JSON.stringify(seqTail)};
  function suggest() {
    var prefix = source().value;
    var d = (dateField.value || '').replace(/-/g, '').slice(2);
    var stem = prefix + '-' + d + '-';
    if (seqTail) return stem + seqTail;
    var used = existing.filter(function (c) { return c.indexOf(stem) === 0; })
      .map(function (c) { return Number(c.slice(stem.length)); })
      .filter(function (n) { return isFinite(n); });
    var next = used.length ? Math.max.apply(null, used) + 1 : 1;
    return stem + String(next).padStart(3, '0');
  }

  function refreshCode() {
    // Absent while editing: the code is shown read-only, so there is nothing here to regenerate.
    if (codeIsOurs && codeField) codeField.value = suggest();
  }

  /** Every wrong-goods row that names a product and a value, in rupiah. */
  function wrongTotal() {
    if (!wlines) return 0;
    var sum = 0;
    Array.prototype.forEach.call(wlines.querySelectorAll('[data-wrong]'), function (row) {
      var sku = row.querySelector('select').value;
      var qty = num(row.querySelector('[name="wqty"]'));
      var field = row.querySelector('[name="wunitPrice"]');
      var rate = num(field);
      var cell = row.querySelector('[data-wrong-total]');
      if (!sku || qty <= 0 || field.value === '' || rate <= 0) { cell.textContent = '\\u2014'; return; }
      cell.textContent = rupiah(rate * qty);
      sum += rate * qty;
    });
    return sum;
  }

  /** The badge on a resend heading: still to do, or done. */
  function markDone(badge, ok) {
    if (!badge) return;
    badge.classList.toggle('is-ok', ok);
    badge.textContent = ok ? 'Filled' : 'Required';
  }

  /** At least one line that actually names something to put in the box. */
  function hasReplacement() {
    return Array.prototype.slice.call(lines.querySelectorAll('[data-row]'))
      .some(function (row) { return row.querySelector('select').value && num(row.querySelector('[name="qty"]')) > 0; });
  }

  /*
   * The form changes shape when the source does.
   *
   * A resend charges nobody, so the money rows say nothing useful and the one number worth
   * watching is what the mistake cost. Hiding the price boxes on the replacement lines
   * would be a lie of a different kind - the operator does want to see what they are
   * sending is worth - so they stay, and the server is what makes them free.
   */
  // CS bills a consignment shop picked from the list; every other source types a customer.
  var custCs = form.querySelector('[data-cust-cs]'), custOther = form.querySelector('[data-cust-other]');
  var shopSelect = form.querySelector('[name="consignee"]');
  function custShape() {
    if (!custCs) return;
    var cs = source().value === 'CS';
    custCs.hidden = !cs; custOther.hidden = cs;
    shopSelect.disabled = !cs;
    Array.prototype.forEach.call(custOther.querySelectorAll('input, select, textarea'), function (f) { f.disabled = cs; });
    showShop();
  }
  function showShop() {
    if (!custCs) return;
    Array.prototype.forEach.call(custCs.querySelectorAll('[data-card-for]'), function (c) { c.hidden = c.getAttribute('data-card-for') !== shopSelect.value; });
  }
  if (shopSelect) shopSelect.addEventListener('change', showShop);

  function shape() {
    custShape();
    if (!rsFields) return;
    var on = resending();
    rsFields.hidden = !on;
    if (rsRef) rsRef.hidden = !on;
    form.querySelector('[data-wrong-row]').hidden = !on;
    form.querySelector('[data-total-label]').textContent = on ? 'Billed' : 'Total';
    form.querySelector('[data-lines-h]').textContent = on ? 'Goods to resend' : 'Products';
    form.querySelector('[data-lines-set]').classList.toggle('fset--key', on);
    // "kirim ulang" never sends an invoice, and a button that says it does is the kind of
    // small lie somebody eventually repeats to an accountant.
    go.textContent = on ? 'Save resend' : go.dataset.sell;
    if (linked) linked.required = on;
  }

  var baseline = null;
  function fingerprint() {
    var parts = [];
    new FormData(form).forEach(function (value, name) {
      if (name === 'csrf' || name === 'total' || name === 'back') return;
      parts.push(name + '=' + String(value).trim());
    });
    return parts.join('&');
  }
  function unchanged() {
    if (!editing || baseline === null || go.disabled) return;
    var same = fingerprint() === baseline;
    go.disabled = same;
    go.title = same ? 'Nothing has been changed' : '';
  }

  function total() {
    var goods = 0;
    var complete = 0;
    Array.prototype.forEach.call(lines.querySelectorAll('[data-row]'), function (row) {
      var sku = row.querySelector('select').value;
      var qty = num(row.querySelector('[name="qty"]'));
      var priceField = row.querySelector('[name="unitPrice"]');
      var price = num(priceField);
      var disc = discountOf(row, price);
      var cell = row.querySelector('[data-line-total]');
      /*
       * A row nobody has finished contributes nothing and says so, rather than quietly
       * counting as zero in a total that looks complete.
       *
       * An empty price box is unfinished. A price of zero is not: a free gift is a real
       * line worth nothing, and reading the two the same way is what kept Travel Pouch
       * showing a dash beside a product that had been chosen on purpose.
       */
      if (!sku || qty <= 0 || priceField.value === '' || price < 0) { cell.textContent = '\\u2014'; return; }
      var net = Math.max(0, price - disc) * qty;
      cell.textContent = rupiah(net);
      goods += net;
      complete += 1;
    });

    var ship = Math.max(0, num(shipField));
    var term = Number(source().dataset.term) || 14;

    form.querySelector('[data-sum-goods]').textContent = rupiah(goods);
    form.querySelector('[data-sum-ship]').textContent = rupiah(ship);
    form.querySelector('[data-sum-term]').textContent = 'Net ' + term;
    form.querySelector('[data-sum-total]').textContent = rupiah(goods + ship);
    form.querySelector('[data-total-field]').value = String(goods + ship);

    var due = form.querySelector('[data-sum-due]');
    if (dateField.value) {
      var d = new Date(dateField.value + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() + term);
      due.textContent = d.toISOString().slice(0, 10);
    } else {
      due.textContent = '\\u2014';
    }

    /*
     * A resend has no total to be above zero, so it cannot be gated on one.
     *
     * What it needs instead is the three things that make it a resend at all: the order it
     * is putting right, something to send, and something to book. Any one of them missing
     * and the button stays down, because each produces a different kind of wrong record -
     * a free parcel with no reason, an empty parcel, or a mistake nobody ever costed.
     */
    if (resending()) {
      var wrongValue = wrongTotal();
      form.querySelector('[data-sum-wrong]').textContent = rupiah(wrongValue);
      markDone(form.querySelector('[data-req-lines]'), hasReplacement());
      markDone(form.querySelector('[data-req-wrong]'), wrongValue > 0);
      /*
       * Nobody is charged for a resend, and the panel must not say otherwise.
       *
       * The replacement lines carry prices - what is being sent is worth knowing, and the
       * figures arrive by themselves when the contents are copied over - but the server
       * zeroes every one of them on save. Leaving the running total showing Rp1.940.000
       * beside the word "Ditagih" would be the screen disagreeing with the record it is
       * about to write, which is the one thing a form like this cannot do.
       */
      form.querySelector('[data-sum-total]').textContent = rupiah(0);
      form.querySelector('[data-total-field]').value = '0';
      go.disabled = !(hasReplacement() && wrongValue > 0 && linked.value.trim().length > 0);
    } else {
      /*
       * Gated on a finished line, not on a total above zero.
       *
       * A sample or a gift is typed in at full price with a 100% discount, so that the
       * sale shows what went out and what it was worth; the server takes a
       * Rp0 total. Requiring a positive total kept that one honest entry unsaveable.
       */
      go.disabled = complete === 0;
    }
    unchanged();
    // The confirmation quotes what is actually about to be written - the house rule for
    // anything that writes - so it is rebuilt whenever the numbers change.
    form.dataset.confirm = editing
      ? 'Save changes to ' + code + ' worth ' + rupiah(goods + ship) + '?'
      : 'Save ' + ((codeField && codeField.value) || 'transaction') +
        ' worth ' + rupiah(goods + ship) + '?';
    return goods + ship;
  }

  function wire(row) {
    row.querySelectorAll('input[type="number"]').forEach(function (input) {
      // Same rule as everywhere else on this dashboard: a focused number field must not
      // change value because the page scrolled past it.
      input.addEventListener('wheel', function (e) {
        if (document.activeElement !== input) return;
        e.preventDefault();
        input.blur();
      }, { passive: false });
    });
    // Rp or %, one click, and the field's own limits follow: a percentage over a
    // hundred is not a discount, it is a mistake the browser can catch on the spot.
    row.querySelectorAll('.seg__b').forEach(function (button) {
      button.addEventListener('click', function () {
        var hidden = row.querySelector('[name="discountMode"]');
        if (hidden.value === button.dataset.mode) return;
        hidden.value = button.dataset.mode;
        row.querySelectorAll('.seg__b').forEach(function (other) {
          var on = other === button;
          other.classList.toggle('is-on', on);
          other.setAttribute('aria-pressed', on ? 'true' : 'false');
        });
        var field = row.querySelector('[name="unitDiscount"]');
        if (button.dataset.mode === 'pct') field.setAttribute('max', '100');
        else field.removeAttribute('max');
        total();
      });
    });

    row.querySelector('[data-remove]').addEventListener('click', function () {
      if (lines.querySelectorAll('[data-row]').length === 1) {
        row.querySelector('select').value = '';
        row.querySelector('[name="unitPrice"]').value = '';
      } else {
        row.remove();
      }
      total();
    });
  }

  // Every row, not just the first: an edited transaction opens with as many rows as it
  // has lines, and the ones past the first had no working remove button or discount
  // toggle at all.
  Array.prototype.forEach.call(lines.querySelectorAll('[data-row]'), wire);

  document.getElementById('addln').addEventListener('click', function () {
    var row = template.cloneNode(true);
    // Emptied field by field, because when editing, the row this was cloned from is a
    // filled one - a new line that arrives carrying somebody else's quantity and
    // discount is worse than no shortcut at all.
    row.querySelector('select').value = '';
    row.querySelector('[name="unitPrice"]').value = '';
    row.querySelector('[name="qty"]').value = '1';
    var discount = row.querySelector('[name="unitDiscount"]');
    discount.value = '0';
    discount.removeAttribute('max');
    row.querySelector('[name="discountMode"]').value = 'rp';
    Array.prototype.forEach.call(row.querySelectorAll('.seg__b'), function (button) {
      var on = button.dataset.mode === 'rp';
      button.classList.toggle('is-on', on);
      button.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    var picture = row.querySelector('.ln__pic');
    picture.hidden = true;
    picture.removeAttribute('src');
    row.querySelector('[data-line-total]').textContent = '\\u2014';
    lines.appendChild(row);
    wire(row);
    row.querySelector('select').focus();
    total();
  });

  form.addEventListener('input', function (e) {
    if (e.target === codeField) codeIsOurs = false;
    total();
  });
  /**
   * Changing the product changes the price with it.
   *
   * It used to fill an empty field only, and leave anything already typed alone. That
   * read as careful and was wrong: switch a row from the 60-day protocol to a 30 ml oil
   * and the line still said Rp1.265.000, because the price belonged to the product that
   * had just been replaced. A price is a fact about one product, so it follows the
   * product; a consignment discount is typed after the choice, not before it.
   *
   * Clearing the product clears the price too, for the same reason.
   */
  function syncPrice(select) {
    var row = select.closest('[data-row]');
    var field = row.querySelector('[name="unitPrice"]');
    var option = select.options[select.selectedIndex];
    var price = option ? Number(option.dataset.price) : 0;
    // Zero is written, not left blank: the storefront gives this away, and an empty box
    // would look like a price nobody had filled in yet.
    field.value = select.value ? String(price) : '';
  }

  form.addEventListener('change', function (e) {
    if (e.target.name === 'sku') { showPicture(e.target.closest('[data-row]')); syncPrice(e.target); }
    if (e.target.name === 'source') {
      // An empty name bills the source itself, and the hint says which.
      if (customerHint) customerHint.textContent = 'Empty: billed in the name of ' + e.target.dataset.label;
      refreshCode();
    }
    if (e.target === dateField) refreshCode();
    if (e.target.name === 'source') shape();
    total();
  });

  if (wlines) {
    var wTemplate = wlines.firstElementChild.cloneNode(true);
    document.getElementById('addwln').addEventListener('click', function () {
      var row = wTemplate.cloneNode(true);
      row.querySelector('select').value = '';
      row.querySelector('[name="wunitPrice"]').value = '';
      row.querySelector('[name="wqty"]').value = '1';
      row.querySelector('[data-wrong-total]').textContent = '\\u2014';
      showPicture(row);
      wlines.appendChild(row);
      wireWrong(row);
      row.querySelector('select').focus();
      total();
    });
    Array.prototype.forEach.call(wlines.querySelectorAll('[data-wrong]'), wireWrong);
  }

  // The value of a wrong parcel is what the storefront sells it for, which the option
  // already carries - so picking the product is enough and nobody has to look it up.
  function wireWrong(row) {
    row.querySelector('select').addEventListener('change', function (e) {
      var option = e.target.options[e.target.selectedIndex];
      var price = option ? Number(option.dataset.price) : 0;
      row.querySelector('[name="wunitPrice"]').value = e.target.value ? String(price) : '';
      showPicture(row);
      total();
    });
    row.querySelector('[data-remove-wrong]').addEventListener('click', function () {
      if (wlines.querySelectorAll('[data-wrong]').length === 1) {
        row.querySelector('select').value = '';
        row.querySelector('[name="wunitPrice"]').value = '';
        showPicture(row);
      } else {
        row.remove();
      }
      total();
    });
    row.querySelectorAll('input[type="number"]').forEach(function (input) {
      input.addEventListener('wheel', function (e) {
        if (document.activeElement !== input) return;
        e.preventDefault();
        input.blur();
      }, { passive: false });
    });
  }

  /*
   * Choosing the order a mistake belongs to, while it is being typed.
   *
   * Recording a resend against the wrong order is a worse mistake than the one being
   * recorded, so this never asks anybody to remember an order number exactly. Four
   * characters is enough to ask the server - fewer matches everything and is a scan of the
   * whole table for nothing - and what comes back is shown with the buyer and the contents,
   * which is what a person actually recognises an order by.
   *
   * Keyboard throughout: a combobox that can only be used with a mouse is one half the
   * bench cannot use at all.
   */
  if (linked) {
    var picks = document.getElementById('rs-picks');
    var status = document.getElementById('rs-status');
    var preview = document.getElementById('rs-preview');
    var channelField = document.getElementById('resendChannel');
    var pickTimer = null;
    var pickSeq = 0;
    var active = -1;

    var options = function () { return Array.prototype.slice.call(picks.querySelectorAll('.pick0')); };

    function closeList() {
      picks.hidden = true;
      linked.setAttribute('aria-expanded', 'false');
      linked.removeAttribute('aria-activedescendant');
      active = -1;
    }

    function highlight(next) {
      var rows = options();
      if (rows.length === 0) return;
      active = (next + rows.length) % rows.length;
      rows.forEach(function (row, i) {
        var on = i === active;
        row.classList.toggle('is-on', on);
        row.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) {
          linked.setAttribute('aria-activedescendant', row.id);
          row.scrollIntoView({ block: 'nearest' });
        }
      });
    }

    /** Whether anybody has named a replacement product yet. */
    function replacementEmpty() {
      return Array.prototype.slice.call(lines.querySelectorAll('[data-row]'))
        .every(function (row) { return !row.querySelector('select').value; });
    }

    /** Back to one blank row, for when the chosen order is swapped for another. */
    function clearReplacement() {
      var rows = Array.prototype.slice.call(lines.querySelectorAll('[data-row]'));
      rows.slice(1).forEach(function (row) { row.remove(); });
      var first = lines.querySelector('[data-row]');
      first.querySelector('select').value = '';
      first.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
      first.querySelector('[name="qty"]').value = '1';
    }

    /**
     * Fill a replacement row per line of the chosen order.
     *
     * What the customer ordered is what now has to be sent - that is the whole of a
     * resend - so it is done on choosing rather than offered as a button to press. It
     * never overwrites: a row somebody has already named a product in is a decision, and
     * the only thing that may undo it is the button saying so in as many words.
     */
    function useContents(card, button) {
      var pairs = (card.dataset.fill || '').split(',').filter(Boolean);
      if (pairs.length === 0) return false;
      var rows = Array.prototype.slice.call(lines.querySelectorAll('[data-row]'));
      pairs.forEach(function (pair, i) {
        var bits = pair.split(':');
        // The first line reuses the row already on screen; the rest add their own.
        if (i >= rows.length) document.getElementById('addln').click();
        var row = lines.querySelectorAll('[data-row]')[i];
        row.querySelector('select').value = bits[0];
        row.querySelector('select').dispatchEvent(new Event('change', { bubbles: true }));
        row.querySelector('[name="qty"]').value = bits[1] || '1';
      });
      if (button) {
        button.textContent = pairs.length + ' replacement rows filled from this order';
        button.classList.add('is-done');
        button.disabled = true;
      }
      total();
      return true;
    }

    function choose(row) {
      linked.value = row.dataset.id;
      channelField.value = row.dataset.channel;
      // A template's children live in a document fragment, so they are cloned out of
      // .content - innerHTML on the element itself hands back markup, not nodes.
      var card0 = row.querySelector('.pick0__prev');
      preview.innerHTML = '';
      preview.appendChild(card0.content.cloneNode(true));
      preview.hidden = false;
      status.textContent = 'Selected: ' + row.dataset.channel + ' ' + row.dataset.id;

      var card = preview.querySelector('.prev');
      // The parcel goes to the same person at the same address as the one that went wrong.
      // Filled in rather than left for the server, so the operator can see and correct it.
      [['buyer', 'buyer'], ['buyerPhone', 'phone'], ['buyerEmail', 'email'], ['shipTo', 'shipto']]
        .forEach(function (pair) {
          var field = form.querySelector('[name="' + pair[0] + '"]');
          if (field && !field.value && card.dataset[pair[1]]) field.value = card.dataset[pair[1]];
        });

      var use = preview.querySelector('[data-use]');
      // Done, not offered. The button stays for the case this skipped - rows already
      // filled in by hand, which are a decision and not an empty space to write into.
      var filled = replacementEmpty() && useContents(card, use);

      var swap = preview.querySelector('[data-swap]');
      if (swap) {
        swap.addEventListener('click', function () {
          // Whatever this filled in belongs to the order being swapped away, so it goes
          // with it. Anything typed by hand is left exactly where it is.
          if (filled) clearReplacement();
          preview.hidden = true;
          channelField.value = '';
          linked.value = '';
          linked.focus();
          status.textContent = 'Type at least 4 characters of the order ID';
          total();
        });
      }
      if (use && !filled) use.addEventListener('click', function () { useContents(card, use); });

      closeList();
      total();
    }

    function lookup(fragment) {
      var mine = ++pickSeq;
      status.textContent = 'Searching\u2026';
      fetch('?view=manual&lookup=' + encodeURIComponent(fragment), { headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json(); })
        .then(function (data) {
          // An answer to a fragment the operator has already typed past is not an answer.
          if (mine !== pickSeq) return;
          picks.innerHTML = data.rows || '';
          picks.hidden = false;
          linked.setAttribute('aria-expanded', 'true');
          active = -1;
          var rows = options();
          rows.forEach(function (row) {
            row.addEventListener('mousedown', function (e) { e.preventDefault(); });
            row.addEventListener('click', function () { choose(row); });
          });
          /*
           * One match is not a choice.
           *
           * Leaving a single row to be clicked is asking somebody to confirm the only
           * possible answer, and the list closes the moment the field loses focus - which
           * is how an operator typed a whole order number, read "1 pesanan cocok", and was
           * shown nothing at all.
           */
          if (data.count === 1) { choose(rows[0]); return; }
          status.textContent = data.count > 0
            ? data.count + ' orders match - pick one'
            : 'No order with that order ID';
        })
        .catch(function () {
          if (mine !== pickSeq) return;
          status.textContent = 'Search failed - try again in a moment';
        });
    }

    linked.addEventListener('input', function () {
      channelField.value = '';
      preview.hidden = true;
      window.clearTimeout(pickTimer);
      var bare = linked.value.replace(/[^A-Za-z0-9-]/g, '');
      if (bare.length < 4) {
        closeList();
        status.textContent = 'Type at least 4 characters of the order ID';
        total();
        return;
      }
      // Long enough to not chase every keystroke, short enough that it still feels typed.
      pickTimer = window.setTimeout(function () { lookup(bare); }, 250);
      total();
    });

    linked.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { closeList(); return; }
      if (picks.hidden) return;
      if (e.key === 'ArrowDown') { e.preventDefault(); highlight(active + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlight(active - 1); }
      else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); choose(options()[active]); }
    });

    // Leaving the field closes the list; mousedown on a row is prevented above, so a click
    // on one lands before this ever runs.
    linked.addEventListener('blur', function () { window.setTimeout(closeList, 150); });
    // And coming back to a field with results still in it reopens them, rather than
    // leaving a status line describing a list that is no longer there.
    linked.addEventListener('focus', function () {
      if (preview.hidden && options().length > 0) {
        picks.hidden = false;
        linked.setAttribute('aria-expanded', 'true');
      }
    });
  }

  /*
   * What was typed survives a refusal.
   *
   * A sale the server turns down comes back to this form with the reason on top, and it
   * used to come back empty: the email Ika typed was wrong, and the products, prices and
   * the 100% discount went with it. The draft is kept in this tab only, written on the
   * press and dropped the moment a save goes through; the code is not restored, because
   * a fresh one is reserved for every opening of the form.
   */
  // The phone is tidied as soon as it is typed or pasted, the way the label will print it.
  var phoneForCourier = ${phoneForCourier.toString()};
  var phoneField = form.querySelector('[name="buyerPhone"]');
  if (phoneField) phoneField.addEventListener('change', function () {
    var tidy = phoneForCourier(phoneField.value);
    phoneField.setCustomValidity(tidy === null ? 'Invalid phone number - example: 081234567890' : '');
    if (tidy !== null) phoneField.value = tidy; else phoneField.reportValidity();
  });
  /*
   * A consignment slip is checked against the chosen shop's own stock before anything is
   * asked or saved: short goods stop here with a popup naming the item and what is left.
   * Capturing, and ahead of the house confirmation, so a refused slip is never asked about.
   * The server checks again when it saves; this is the polite version of the same refusal.
   */
  form.addEventListener('submit', function (e) {
    if (form.dataset.stocked === '1') { form.dataset.stocked = ''; return; }
    var src = form.querySelector('input[name="source"]:checked');
    if (!src || src.value !== 'CS') return;
    e.preventDefault(); e.stopImmediatePropagation();
    var submitter = e.submitter;
    var data = new URLSearchParams(new FormData(form));
    data.set('precheck', '1');
    go.disabled = true;
    fetch(form.getAttribute('action') || location.pathname + location.search, { method: 'POST', body: data, credentials: 'same-origin', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })
      .then(function (r) { return r.json(); })
      .catch(function () { return { ok: false, short: [] }; })
      .then(function (res) {
        go.disabled = false;
        if (res.short && res.short.length) return window.treelogyNotice('Failed', res.short);
        // Fine, or a problem that is not stock: carry on, the normal path says which.
        form.dataset.stocked = '1';
        if (form.requestSubmit) form.requestSubmit(submitter || undefined); else form.submit();
      });
  }, true);
  var DRAFT = 'mx-draft';
  var params = new URLSearchParams(location.search);
  if (form.querySelector('[name="action"]').value === 'manual_invoice') {
    if (params.has('error')) {
      var draft = null;
      try { draft = JSON.parse(sessionStorage.getItem(DRAFT) || 'null'); } catch (e) {}
      if (draft && draft.source !== 'RS') {
        var pick = form.querySelector('input[name="source"][value="' + draft.source + '"]');
        if (pick) { pick.checked = true; pick.dispatchEvent(new Event('change', { bubbles: true })); }
        ['date', 'shipping', 'consignee', 'buyer', 'buyerPhone', 'buyerEmail', 'shipTo', 'carrier', 'note'].forEach(function (name) {
          var field = form.querySelector('[name="' + name + '"]:not([type="hidden"])') || form.querySelector('[name="' + name + '"]');
          if (field && draft.fields && draft.fields[name] !== undefined) field.value = draft.fields[name];
        });
        (draft.lines || []).forEach(function (line, index) {
          if (index > 0) document.getElementById('addln').click();
          var row = lines.querySelectorAll('[data-row]')[index];
          if (!row) return;
          var select = row.querySelector('select');
          select.value = line.sku;
          showPicture(row);
          row.querySelector('[name="qty"]').value = line.qty;
          row.querySelector('[name="unitPrice"]').value = line.unitPrice;
          row.querySelector('[name="unitDiscount"]').value = line.unitDiscount;
          var mode = row.querySelector('.seg__b[data-mode="' + (line.discountMode === 'pct' ? 'pct' : 'rp') + '"]');
          if (mode) mode.click();
        });
        if (dateField.value) refreshCode();
      }
    } else {
      try { sessionStorage.removeItem(DRAFT); } catch (e) {}
    }
    form.addEventListener('submit', function () {
      var source = form.querySelector('input[name="source"]:checked');
      var fields = {};
      ['date', 'shipping', 'consignee', 'buyer', 'buyerPhone', 'buyerEmail', 'shipTo', 'carrier', 'note'].forEach(function (name) {
        var field = form.querySelector('[name="' + name + '"]:not([type="hidden"])') || form.querySelector('[name="' + name + '"]');
        if (field) fields[name] = field.value;
      });
      var kept = Array.prototype.map.call(lines.querySelectorAll('[data-row]'), function (row) {
        return {
          sku: row.querySelector('select').value,
          qty: row.querySelector('[name="qty"]').value,
          unitPrice: row.querySelector('[name="unitPrice"]').value,
          unitDiscount: row.querySelector('[name="unitDiscount"]').value,
          discountMode: row.querySelector('[name="discountMode"]').value,
        };
      }).filter(function (l) { return l.sku; });
      try { sessionStorage.setItem(DRAFT, JSON.stringify({ source: source ? source.value : '', fields: fields, lines: kept })); } catch (e) {}
    });
  }

  shape();

  total();

  // Editing: nothing to save until something differs from what was loaded. Compared on
  // the whole form, so a field typed back to its old value disables the button again.
  if (editing) {
    baseline = fingerprint();
    unchanged();
    form.addEventListener('input', function () { total(); });
    form.addEventListener('change', function () { total(); });
  }
}());`,
  });
}

const URGENCY_META = {
  stockout: { label: 'Out', tone: 'stockout' },
  critical: { label: 'Critical', tone: 'critical' },
  watch: { label: 'Watch', tone: 'watch' },
  ok: { label: 'Safe', tone: 'ok' },
  idle: { label: 'Idle', tone: 'idle' },
};

/**
 * Twelve weeks of demand as a sparkline, drawn inline.
 *
 * No chart library: one path is less code than loading one, and the page has no external
 * requests beyond its font. A flat series draws a flat line rather than dividing by zero.
 */
function sparkline(weekly = []) {
  if (weekly.length < 2) return '<span class="dim">&mdash;</span>';
  const w = 92;
  const h = 26;
  const max = Math.max(...weekly, 1);
  const step = w / (weekly.length - 1);
  const points = weekly.map((v, i) => `${(i * step).toFixed(1)},${(h - (v / max) * (h - 3) - 1.5).toFixed(1)}`);
  return `<svg class="fc__spark" viewBox="0 0 ${w} ${h}" role="img" aria-label="Demand over the last 12 weeks, peak ${max}">
    <path d="M${points.join(' L')}"/>
  </svg>`;
}

/**
 * Forecast view: what will sell, and what to do about it.
 *
 * Every number carries the accuracy it was measured at. A row whose model never beat
 * "same as last week" says so, because the honest reading of that is "this SKU is not
 * predictable, use judgement" - not a figure to order against.
 */
export function renderForecast({ forecast, range, errors, shopeeShop, generatedAt, csrf, flash, user = null }) {
  if (!forecast) {
    return shell({ user,
      csrf,
      title: 'Stock forecast', range, errors, shopeeShop, generatedAt, view: 'forecast', flash,
      hideRangeControls: true,
      body: '<p class="empty">No forecast yet.</p>',
    });
  }

  const h = forecast.history;
  const counts = forecast.counts ?? {};
  const rows = (forecast.rows ?? []).map((r) => {
    const u = URGENCY_META[r.urgency] ?? URGENCY_META.idle;
    if (r.status !== 'ok') {
      return `<tr>
        <td><span class="pick__n">${escape(r.name)}</span><span class="pick__s mono">${escape(r.sku)}</span></td>
        <td class="num mono">${r.onHand ?? '<span class="dim">&mdash;</span>'}</td>
        <td colspan="5" class="dim">Not enough history (${r.historyDays} days; needs 42) &mdash; no forecast can be checked yet</td>
      </tr>`;
    }
    const f30 = r.forecasts[30] ?? {};
    const a30 = r.accuracy[30] ?? {};
    const stock = r.stock ?? {};
    const maseClass = a30.beatsNaive ? 'fc__mase--good' : 'fc__mase--poor';
    return `<tr>
      <td>
        <span class="pick__n">${escape(r.name)}</span>
        <span class="pick__s mono">${escape(r.sku)}</span>
      </td>
      <td class="num mono">${r.onHand ?? '<span class="dim">&mdash;</span>'}</td>
      <td class="num mono">${stock.daysOfCover ?? '<span class="dim">&mdash;</span>'}
        ${stock.stockoutDate ? `<span class="fc__why">${escape(stock.stockoutDate)}</span>` : ''}</td>
      <td class="num">
        <b class="fc__p50 mono">${f30.p50 ?? '&mdash;'}</b>
        <span class="fc__range">${f30.p10 ?? '?'}&ndash;${f30.p90 ?? '?'}</span>
      </td>
      <td>${sparkline(r.weekly)}</td>
      <td class="num"><b class="fc__qty">${stock.reorderQty > 0 ? stock.reorderQty : '<span class="dim">0</span>'}</b></td>
      <td>
        <span class="fc__u fc__u--${u.tone}">${escape(u.label)}</span>
        <span class="fc__why">${escape(a30.modelName ?? '')} &middot; MASE <span class="${maseClass}">${a30.mase ?? '?'}</span>${
          a30.beatsNaive ? '' : ' &middot; no better than last week\'s pattern'}</span>
      </td>
    </tr>`;
  }).join('');

  return shell({ user,
    csrf,
    title: 'Stock forecast',
    range, errors, shopeeShop, generatedAt, view: 'forecast', flash,
    hideRangeControls: true,
    kpis: `
      <div class="strip">
        ${stat('Out', String(counts.stockout ?? 0), counts.stockout ? 'stop' : '')}
        ${stat('Critical', String(counts.critical ?? 0), counts.critical ? 'stop' : '')}
        ${stat('Watch', String(counts.watch ?? 0), counts.watch ? 'flag' : '')}
        ${stat('Safe', String(counts.ok ?? 0), 'ok')}
        <span class="strip__grow"></span>
        <span class="note">Lead time ${forecast.policy.leadTimeDays} days &middot; review ${forecast.policy.reviewDays} days</span>
      </div>`,
    body: `
      <div class="fc__note">
        Calculated from <b>${Number(h.orders).toLocaleString('id-ID')}</b> paid orders
        (${escape(h.from ?? '?')} to ${escape(h.to ?? '?')}), ${Number(h.excluded).toLocaleString('id-ID')} cancelled/returned excluded.
        Bundles are split into their components &mdash; what is forecast is what is actually produced.
        Every figure carries its <b>MASE</b>: below 1 means better than guessing &ldquo;same as last week&rdquo;.
        The p10&ndash;p90 range comes from this model's own errors on held-out data, not from assumptions.
        Last calculated ${escape(wibStamp(forecast.generated_at))}.
      </div>
      ${rows ? `<div class="scroll"><table class="dense">
        <thead><tr>
          <th>Product</th><th class="num">Stock</th><th class="num">Days left</th>
          <th class="num">30 days (p10&ndash;p90)</th><th>12 weeks</th><th class="num">Order</th><th>Status &amp; accuracy</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table></div>` : '<p class="empty">No SKUs to forecast.</p>'}
      <div class="foot"><span>${(forecast.rows ?? []).length} component SKUs</span></div>`,
  });
}

const STAR_PATH = 'M12 2.5l2.9 6.1 6.7.8-4.9 4.6 1.3 6.6L12 17.3l-6 3.3 1.3-6.6L2.4 9.4l6.7-.8L12 2.5z';
const rvIcon = {
  camera: '<path d="M6.8 7.5h1.4l1.1-2h5.4l1.1 2h1.4A2.3 2.3 0 0 1 19.5 9.8v7A2.3 2.3 0 0 1 17.2 19H6.8a2.3 2.3 0 0 1-2.3-2.3v-7a2.3 2.3 0 0 1 2.3-2.2Z"/><circle cx="12" cy="13" r="3"/>',
  play: '<path d="M8 6.5v11l9-5.5-9-5.5Z"/>',
  reply: '<path d="M9.5 8 5 12.5l4.5 4.5M5.5 12.5H14a5 5 0 0 1 5 5V19"/>',
  external: '<path d="M14 5h5v5M19 5l-8.5 8.5M17 13.5V17a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h3.5"/>',
  chevronL: '<path d="m15 5-7 7 7 7"/>',
  chevronR: '<path d="m9 5 7 7-7 7"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  thumb: '<path d="M7 11v9H4v-9h3Zm3 9h6.6a2 2 0 0 0 2-1.6l1.2-6A2 2 0 0 0 17.8 10H14V6.2A2.2 2.2 0 0 0 11.8 4L10 11v9Z"/>',
  download: '<path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
};
const rvSvg = (name, cls = '') =>
  `<svg class="ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${rvIcon[name]}</svg>`;

/** Five stars as one accessible figure; the fill colour says low or fine, the label says the number. */
const rvStars = (n, low) =>
  `<span class="rv__stars ${low ? 'rv__stars--low' : ''}" role="img" aria-label="${n} of 5 stars">${
    [1, 2, 3, 4, 5].map((i) => `<svg viewBox="0 0 24 24" class="rv__star ${i <= n ? 'is-on' : ''}" aria-hidden="true"><path d="${STAR_PATH}"/></svg>`).join('')
  }</span>`;

const REVIEW_RATING_OPTIONS = [
  ['', 'All stars'], ['1,2,3', '≤ 3 stars'], ['4', '4 stars'], ['5', '5 stars'],
];
const REVIEW_DAYS_OPTIONS = [['', 'All time'], ['7', '7 days'], ['30', '30 days'], ['90', '90 days'], ['365', '1 year']];
const REVIEW_CHANNEL_OPTIONS = [['', 'All channels'], ...Object.entries(REVIEW_CHANNELS).map(([id, m]) => [id, m.label])];

const channelBadge = (channel) => {
  const meta = REVIEW_CHANNELS[channel] ?? REVIEW_CHANNELS.tokopedia;
  return `<span class="rv__ch rv__ch--${escape(channel)}" style="--ch:${meta.accent}"><span class="rv__ch-dot" aria-hidden="true"></span>${escape(meta.label)}</span>`;
};

const initialOf = (name) => {
  const s = String(name ?? '').trim();
  return s ? s[0].toUpperCase() : '?';
};

/** One review card. Photos link to our media cache and open in the lightbox. */
function reviewCard(r, mediaUrl) {
  const low = r.rating <= 3;
  const when = r.createdAt
    ? `<time datetime="${escape(r.createdAt)}">${dateTime(r.createdAtEpoch, r.channel)}</time>${
        r.createdAtPrecision === 'approx' ? ' <span class="rv__approx" title="estimated from relative text">~</span>' : ''}`
    : '<span class="dim">&mdash;</span>';
  const name = r.anonymous ? 'Anonymous' : r.reviewerName || 'Buyer';
  const channel = r.channel ?? 'tokopedia';
  const productLabel = r.variantName ? `${r.variantName}` : r.productName;
  const productHref = channel === 'tokopedia' ? `${r.productUrl}/review` : r.productUrl;
  const product = r.productUrl
    ? `<a class="rv__product" href="${escape(productHref)}" target="_blank" rel="noopener" title="${escape(r.productName)}">${escape(productLabel)}${rvSvg('external', 'rv__ext')}</a>`
    : `<span class="rv__product" title="${escape(r.productName)}">${escape(productLabel)}</span>`;

  const photos = (r.images ?? []).map((img, i, all) => `
        <button type="button" class="rv__photo" data-full="${escape(mediaUrl(img.id, 'full'))}" data-caption="${escape(`${name} · ${productLabel} · photo ${i + 1} of ${all.length}`)}" aria-label="Open photo ${i + 1} of ${all.length}">
          <img src="${escape(mediaUrl(img.id, 'thumb'))}" alt="Review photo ${i + 1} by ${escape(name)}" width="84" height="84" loading="lazy" decoding="async">
        </button>`).join('');
  const videos = (r.videos ?? []).filter((v) => v.url).map((v, i) => `
        <a class="rv__video" href="${escape(v.url)}" target="_blank" rel="noopener">${rvSvg('play')}Video ${i + 1}</a>`).join('');
  const gallery = photos || videos ? `<div class="rv__gallery" role="group" aria-label="Review attachments">${photos}${videos}</div>` : '';

  const status = r.reply
    ? `<span class="rv__pill rv__pill--done">${rvSvg('reply')}Replied</span>`
    : `<span class="rv__pill ${low ? 'rv__pill--bad' : 'rv__pill--warn'}">Not replied</span>`;

  return `<article class="rv ${low ? 'rv--low' : ''} ${low && !r.reply ? 'rv--open' : ''}">
      <header class="rv__head">
        <div class="rv__who">
          <span class="rv__avatar" aria-hidden="true">${escape(initialOf(name))}</span>
          <div>
            <span class="rv__name">${escape(name)}</span>
            <span class="rv__when">${when}</span>
          </div>
        </div>
        ${rvStars(r.rating, low)}
        <div class="rv__sku">
          ${channelBadge(channel)}
          ${r.sku ? `<span class="rv__chip mono">${escape(r.sku)}</span>` : '<span class="rv__chip rv__chip--none">no SKU</span>'}
          ${product}
        </div>
        <div class="rv__status">${r.hidden ? '<span class="rv__pill">Hidden</span>' : ''}${status}</div>
      </header>
      <div class="rv__body">
        ${r.text ? `<p class="rv__text">${escape(r.text)}</p>` : '<p class="rv__text rv__text--none">No text, stars only.</p>'}
        ${r.badRatingReason ? `<p class="rv__reason">${escape(r.badRatingReason)}</p>` : ''}
        ${gallery}
        ${r.likes ? `<span class="rv__likes">${rvSvg('thumb')}${r.likes} found helpful</span>` : ''}
        ${r.reply ? `<blockquote class="rv__reply"><span class="rv__reply-tag">${rvSvg('reply')}Shop reply${r.reply.relative ? ` · ${escape(r.reply.relative)}` : ''}</span>${escape(r.reply.text)}</blockquote>` : ''}
      </div>
    </article>`;
}

const REVIEW_LIGHTBOX_SCRIPT = `
// After "Unduh baru" the reviews it carried are no longer new; reload so the count says so.
document.addEventListener('click', (e) => {
  if (e.target.closest && e.target.closest('[data-reload-after]')) setTimeout(() => location.reload(), 2500);
});
(() => {
  const lb = document.getElementById('rv-lightbox');
  if (!lb || typeof lb.showModal !== 'function') return;
  const img = lb.querySelector('img');
  const cap = lb.querySelector('.rv__lb-cap');
  const count = lb.querySelector('.rv__lb-count');
  const buttons = () => Array.from(document.querySelectorAll('.rv__photo'));
  let set = [], at = 0, opener = null;
  const show = (i) => {
    at = (i + set.length) % set.length;
    const b = set[at];
    img.src = b.dataset.full; img.alt = b.querySelector('img').alt;
    cap.textContent = b.dataset.caption;
    count.textContent = set.length > 1 ? (at + 1) + ' / ' + set.length : '';
    lb.querySelector('.rv__lb-prev').hidden = set.length < 2;
    lb.querySelector('.rv__lb-next').hidden = set.length < 2;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.rv__photo');
    if (!b) return;
    const group = b.closest('.rv__gallery');
    set = Array.from(group.querySelectorAll('.rv__photo'));
    opener = b;
    show(set.indexOf(b));
    lb.showModal();
  });
  lb.querySelector('.rv__lb-prev').addEventListener('click', () => show(at - 1));
  lb.querySelector('.rv__lb-next').addEventListener('click', () => show(at + 1));
  lb.querySelector('.rv__lb-close').addEventListener('click', () => lb.close());
  lb.addEventListener('click', (e) => { if (e.target === lb) lb.close(); });
  lb.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') show(at - 1);
    if (e.key === 'ArrowRight') show(at + 1);
  });
  lb.addEventListener('close', () => { img.removeAttribute('src'); if (opener) opener.focus(); });
})();`;

/**
 * Reviews view: what buyers wrote on Tokopedia and Shopee, newest first, photos included.
 *
 * The page only reads the documents the nightly syncs wrote; a click here never touches
 * a marketplace. Photos come from our own cache (see media.js), so they do not break
 * when Tokopedia's signed URLs expire. Low ratings are the reason the page exists: they
 * are marked on the card, counted in the strip, and one filter click away.
 */
/**
 * Two downloads: only what no earlier file carried, and everything the filters show.
 * The count is of the reviews the current filters leave, so it matches the file.
 */
export function klaviyoButtons({ baseQuery = '', klaviyo = null } = {}) {
  const href = (extra) => escape(`?${baseQuery}${baseQuery ? '&' : 'view=reviews&'}export=klaviyo${extra}`);
  const fresh = klaviyo?.fresh ?? null;
  const last = klaviyo?.last ?? null;
  const when = last ? new Date(last.at * 1000).toLocaleString('en-GB', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  const newButton = fresh === 0
    ? `<span class="chip rv__csv is-off" aria-disabled="true" title="Every review in this filter has already been downloaded">${rvSvg('download')}No new reviews</span>`
    : `<a class="cta rv__csv" href="${href('&only=new')}" download data-reload-after>${rvSvg('download')}Download new for Klaviyo${fresh !== null ? ` · ${fresh}` : ''}</a>`;
  return `${newButton}
          <a class="chip rv__csv" href="${href('')}" download title="Every review in this filter, including ones already downloaded">${rvSvg('download')}Download all</a>
          ${last ? `<span class="note">Last downloaded ${escape(when)} WIB · ${last.count} reviews</span>` : ''}`;
}

export function renderReviews({
  doc, stats, reviews, filter = {}, range, errors = {}, shopeeShop, generatedAt, csrf, flash, mediaUrl = defaultMediaUrl,
  paging = { page: 1, perPage: DEFAULT_PER_PAGE }, baseQuery = '', user = null, klaviyo = null,
}) {
  if (!doc?.syncedAt) {
    return shell({ user,
      csrf,
      title: 'Reviews', range, errors, shopeeShop, generatedAt, view: 'reviews', flash,
      hideRangeControls: true,
      body: '<p class="empty">No reviews stored yet.</p>',
    });
  }

  const channels = doc.channels ?? {};
  // Star counts across both marketplaces: Tokopedia's come from its shop summary (the
  // storefront lists only written reviews), Shopee's from the ratings themselves.
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const c of Object.values(channels)) {
    for (const [star, n] of Object.entries(c.summary?.distribution ?? {})) dist[star] = (dist[star] ?? 0) + (n ?? 0);
  }
  const distTotal = Object.values(dist).reduce((a, b) => a + b, 0);
  const distRows = [5, 4, 3, 2, 1].map((n) => {
    const count = dist[n] ?? 0;
    const pct = distTotal ? Math.round((count / distTotal) * 1000) / 10 : 0;
    return `<a class="rv__dist-row" href="?view=reviews&rating=${n}" title="See ${n}-star reviews">
      <span class="rv__dist-label">${n}<svg viewBox="0 0 24 24" class="rv__star is-on rv__star--sm" aria-hidden="true"><path d="${STAR_PATH}"/></svg></span>
      <span class="rv__dist-bar"><span class="rv__dist-fill ${n <= 3 ? 'is-low' : ''}" style="width:${pct}%"></span></span>
      <span class="rv__dist-n mono">${count.toLocaleString('id-ID')}<span class="dim"> · ${pct}%</span></span>
    </a>`;
  }).join('');

  const skuOptions = Object.entries(stats.bySku ?? {})
    .filter(([sku]) => !sku.startsWith('(tanpa SKU)'))
    .map(([sku, b]) => `<option value="${escape(sku)}" ${filter.sku === sku ? 'selected' : ''}>${escape(sku)} (${b.count})</option>`)
    .join('');
  const options = (list, current) =>
    list.map(([v, label]) => `<option value="${v}" ${(current ?? '') === v ? 'selected' : ''}>${escape(label)}</option>`).join('');

  const withPhotos = reviews.filter((r) => r.images?.length).length;
  const paged = paginate(reviews, paging);
  const cards = paged.items.map((r) => reviewCard(r, mediaUrl)).join('');
  const reviewPager = (top) => pager(paged, { baseQuery, noun: 'reviews' }).replace('class="pager"', top ? 'class="pager pager--top"' : 'class="pager"');

  const skuRows = Object.entries(stats.bySku ?? {}).map(([sku, b]) => `<tr>
      <td>${sku.startsWith('(tanpa SKU)') ? `<span class="dim">${escape(sku)}</span>` : `<a class="mono" href="?view=reviews&sku=${escape(encodeURIComponent(sku))}">${escape(sku)}</a>`}</td>
      <td class="num mono">${b.count}</td>
      <td class="num mono">${b.average ?? '&mdash;'}</td>
      <td class="num mono ${b.low ? 'stop' : ''}">${b.low}</td>
    </tr>`).join('');

  const lightbox = `
    <dialog id="rv-lightbox" class="rv__lb" aria-label="Review photo">
      <button type="button" class="rv__lb-btn rv__lb-close" aria-label="Close">${rvSvg('close')}</button>
      <button type="button" class="rv__lb-btn rv__lb-prev" aria-label="Previous photo">${rvSvg('chevronL')}</button>
      <figure class="rv__lb-fig">
        <img alt="" decoding="async">
        <figcaption><span class="rv__lb-cap"></span><span class="rv__lb-count mono"></span></figcaption>
      </figure>
      <button type="button" class="rv__lb-btn rv__lb-next" aria-label="Next photo">${rvSvg('chevronR')}</button>
    </dialog>`;

  const channelStats = Object.entries(REVIEW_CHANNELS)
    .filter(([id]) => channels[id]?.syncedAt)
    .map(([id, meta]) => {
      const c = channels[id];
      const score = c.summary?.score ? String(c.summary.score) : '—';
      return stat(meta.label, `${score} · ${(c.summary?.totalRatings ?? 0).toLocaleString('id-ID')}`, 'ok');
    })
    .join('');
  const syncNotes = Object.entries(REVIEW_CHANNELS)
    .map(([id, meta]) => channels[id]?.syncedAt ? `${meta.label} ${wibStamp(channels[id].syncedAt)}` : `${meta.label} not synced yet`)
    .join(' · ');
  const tokopediaLink = `<a href="https://www.tokopedia.com/${escape(loadTokopediaSlug())}/review" target="_blank" rel="noopener">${escape(channels.tokopedia?.shopName || 'Tokopedia')}${rvSvg('external', 'rv__ext')}</a>`;
  const shopeeNote = channels.shopee?.syncedAt
    ? `Shopee through the official Open API, <b>including ratings without text</b>.`
    : 'Shopee is not synced yet.';

  return shell({ user,
    csrf,
    title: 'Reviews',
    range, errors, shopeeShop, generatedAt, view: 'reviews', flash,
    hideRangeControls: true,
    script: REVIEW_LIGHTBOX_SCRIPT,
    kpis: `
      <div class="strip">
        ${channelStats}
        ${stat('Reviews', String(stats.written.count))}
        ${stat('≤ 3 stars', String(stats.written.low), stats.written.low ? 'flag' : '')}
        ${stat('Not replied', String(stats.unreplied), stats.unreplied ? 'flag' : '')}
        ${stat('30 days', `${stats.last30Days.count} · ${stats.last30Days.average ?? '—'}`, stats.last30Days.low ? 'stop' : '')}
        <span class="strip__grow"></span>
        <span class="rv__acts">
          <span class="note">Synced ${escape(syncNotes)}</span>
          ${csrf ? `<form method="post" action="/api/dashboard" class="rv__sync">
            <input type="hidden" name="csrf" value="${escape(csrf)}">
            <input type="hidden" name="view" value="reviews">
            <button class="cta" type="submit" name="action" value="reviews_sync"
                    data-confirm-text="Fetch new reviews from Tokopedia and Shopee now? Takes about a minute.">${svg('refresh')}<span>Fetch new reviews</span></button>
          </form>` : ''}
          ${klaviyoButtons({ baseQuery, klaviyo })}
        </span>
      </div>`,
    body: `
      <section class="rv__top">
        <div class="rv__dist" aria-label="Star distribution">${distRows}</div>
        <div class="rv__about">
          <p>Tokopedia is read from the shop page ${tokopediaLink}: only <b>written</b> reviews appear as cards, star ratings without text only count towards the totals${channels.tokopedia?.summary?.aggregatedWithTikTok ? ' (combined with TikTok Shop)' : ''}.
          ${shopeeNote}
          Photos are stored on our own server, so they stay available even if the marketplace link expires. A date with <b>~</b> is an estimate.</p>
        </div>
      </section>
      <form class="rv__filters" method="get" role="search" aria-label="Filter reviews">
        <input type="hidden" name="view" value="reviews">
        <label class="rv__field"><span>Channel</span><select name="channel">${options(REVIEW_CHANNEL_OPTIONS, filter.channel)}</select></label>
        <label class="rv__field"><span>Stars</span><select name="rating">${options(REVIEW_RATING_OPTIONS, filter.rating)}</select></label>
        <label class="rv__field"><span>Range</span><select name="days">${options(REVIEW_DAYS_OPTIONS, filter.days)}</select></label>
        <label class="rv__field"><span>SKU</span><select name="sku"><option value="">All SKUs</option>${skuOptions}</select></label>
        <label class="rv__check"><input type="checkbox" name="text" value="1" ${filter.text ? 'checked' : ''}> only with text</label>
        <button type="submit" class="rv__btn">${rvSvg('search')}Filter</button>
        <span class="rv__count">${idNumber(reviews.length)} reviews${withPhotos ? ` · ${idNumber(withPhotos)} with photos` : ''}</span>
      </form>
      ${cards ? `${reviewPager(true)}<div class="rv__list">${cards}</div>${reviewPager(false)}` : '<p class="empty">No reviews match the filter.</p>'}
      <div class="fc__note"><b>Per SKU</b> &mdash; all stored reviews, not only the filtered ones. Click an SKU to filter.</div>
      <div class="scroll"><table class="dense">
        <thead><tr><th>SKU</th><th class="num">Reviews</th><th class="num">Average</th><th class="num">≤ 3★</th></tr></thead>
        <tbody>${skuRows}</tbody>
      </table></div>
      <div class="foot"><span>${stats.written.count} reviews stored${
        Object.entries(stats.byChannel ?? {}).map(([id, b]) => ` &middot; ${escape(REVIEW_CHANNELS[id]?.label ?? id)} ${b.count}`).join('')
      } &middot; export: <span class="mono">npm run reviews:export</span></span></div>
      ${lightbox}`,
  });
}

const loadTokopediaSlug = () => process.env.TOKOPEDIA_SHOP_SLUG || 'treelogy-moringa';
const defaultMediaUrl = (id, size) => `/api/tokopedia/media?id=${encodeURIComponent(id)}&s=${size}`;

const READY_TONE = { needsPrint: 'ok', reprint: 'flag' };

/**
 * One row of the label table.
 *
 * Shared by the list and by the search across every order, so a row found by searching
 * looks, ticks and prints exactly like one that was already on the page. A row with no
 * checkbox (`gone`) is one that cannot be printed, and `extra` says why underneath.
 */
/**
 * What the shelf cannot give this parcel: its turn in the queue when the page has one
 * (src/warehouse-reserve.js shortagesInTurn - parcels handed out earlier hold their goods
 * first), else the parcel held against the shelf on its own.
 */
const shortOnShelf = (shelf, turn, o) => turn?.get(`${o.channel}:${o.id}`) ?? shortagesFor(shelf, o);

/**
 * What a row takes off the shelf and what is in it, on its checkbox, for the stock check
 * that runs before a bulk hand-out or print: {code: qty}, and the goods in catalogue names.
 */
function stockData(shelf, o, assigned) {
  if (!shelf) return '';
  const need = needsFor(shelf, o);
  if (!Object.keys(need).length) return '';
  const goods = boardGoods(goodsLinesOf(o)).map((g) => ({ n: `${g.gift ? 'Gift: ' : ''}${[g.name, g.variant].filter(Boolean).join(' ')}`, q: g.qty }));
  return ` data-need="${escape(JSON.stringify(need))}" data-goods="${escape(JSON.stringify(goods))}" data-buyer="${escape(o.buyer ?? '')}"${assigned ? ' data-assigned="1"' : ''}`;
}

function labelRowHtml({ order: o, readiness, entry = null, assigned = null }, { batchKey = null, out = false, on = true, gone = false, extra = '', viewer = null, short = [], stock = '' } = {}) {
  // The stage pill is redundant here - every row on this page is printable by
  // definition, and the readiness note already says what matters.
  const times = Number(entry?.times ?? 0);
  // Handed to a packer: theirs to print (mayPrint). Still tickable, for Tugaskan/Lepas,
  // but never ticked for a print and never sent with one.
  const held = Boolean(viewer && assigned && !mayPrint(viewer, assigned, { printed: printedStill(entry) }));
  const heldBy = held ? (assigned.name || assigned.to) : '';
  // Nothing on the shelf to pack (src/shelf-gate.js): not printed, not handed out.
  const isShort = short.length > 0;
  if (held || isShort) on = false;
  const why = [extra || (readiness.unavailable ? 'label cannot be reprinted after pickup' : ''), held ? `printed by ${heldBy} - release their task first to print it yourself` : ''].filter(Boolean).join(' · ');
  return `<tr data-id="${escape(String(o.id).toLowerCase())}" data-ch="${escape(channelLabel(o))}" data-carrier="${escape(carrierOf(o))}" data-products="${escape(soleProductOf(o))}"${promoAttr(o)}${batchKey ? ` data-batch="${escape(batchKey)}"` : ''}${out ? ' data-out="1" hidden' : ''}>
      <td>${gone ? '' : `<input class="pick" type="checkbox" name="order" value="${escape(o.channel)}:${escape(o.id)}"${on ? ' checked' : ''}${held ? ` data-held="${escape(heldBy)}"` : ''}${isShort ? ' data-short="1"' : ''}${stock}
        ${batchKey ? `data-batch="${escape(batchKey)}"` : ''}${out ? ' disabled' : ''} aria-label="Print label ${escape(o.id)}">`}</td>
      <td>${channelTag(o)}</td>
      <td>
        <span class="mono nowrap">${escape(o.id)}</span>${promoBadges(o)}
        <span class="pick__s">${escape(dateTime(o.createdAt, o.channel))} &middot; ${escape(o.carrier) || 'no courier yet'}</span>
      </td>
      <td class="nowrap">${escape(o.buyer) || '<span class="dim">&mdash;</span>'}</td>
      <td class="nowrap">${
        // Its own column: handed out or not, and to whom, read down the page at a glance.
        assigned ? `<span class="lb-to" title="Assigned to ${escape(assigned.name || assigned.to)}"><span class="lb-to__a" aria-hidden="true">${escape(String(assigned.name || assigned.to).trim().charAt(0).toUpperCase())}</span>${escape(assigned.name || assigned.to)}${
          // Taken back from this one row, without ticking anything: handing the wrong
          // parcel out is fixed where it is seen.
          viewer && viewer.role !== 'packer' && can(viewer, 'assign') ? `<button class="lb-free" type="submit" formaction="/api/dashboard" formtarget="_self" formnovalidate name="unassign" value="${escape(o.channel)}:${escape(o.id)}" data-ask="${escape(o.id)} from ${escape(assigned.name || assigned.to)}" title="Release from ${escape(assigned.name || assigned.to)}" aria-label="Release ${escape(o.id)} from ${escape(assigned.name || assigned.to)}">${svg('close')}</button>` : ''}</span>` : '<span class="lb-none">Not yet</span>'}</td>
      <td class="nowrap"><span class="${readiness.changed ? 'stop' : (READY_TONE[readiness.state] ?? 'dim')}">${escape(readiness.note)}</span>${
        // What moved is a hover away, so the row stays one short line.
        readiness.what?.length ? ` <span class="lb-tip" tabindex="0" role="img" aria-label="${escape(`Changed: ${readiness.what.join(', ')}`)}" data-tip="${escape(`Changed: ${readiness.what.join(', ')}`)}">${svg('info')}</span>` : ''}${
        times > 1 ? ` <span class="dim">&middot; ${times}&times;</span>` : ''}${
        why ? `<br><span class="dim">${escape(why)}</span>` : ''}${
        isShort ? `<br><span class="stop lb-short">${svg('warn')}${escape(shortageText(short))}</span>` : ''}</td>
    </tr>`;
}

/**
 * Rows for an order-ID search across every order, not just the worklist.
 *
 * The list on screen is what is worth printing today; a search is somebody holding one
 * parcel, and they want it found whatever state it is in. What can be fetched gets a
 * ticked checkbox, everything else is listed without one and says why - and when it was
 * last printed, by whom, which is usually the question.
 */
/**
 * The orders a typed fragment matched, as a list somebody can choose from.
 *
 * Recording a mistake against the wrong order is a worse mistake than the one being
 * recorded, so each row carries enough to be recognised without opening anything: the
 * channel it came from, when it was placed, who it went to, and what was in it. The
 * preview that appears after choosing is folded into the row, so picking costs no second
 * request and works at the speed of a click.
 *
 * Markup rather than data, answered by the same server that drew the page, because the
 * alternative is a second escaping routine living in a template literal.
 */
export function renderOrderPicks({ orders }) {
  if (orders.length === 0) {
    return '<p class="pick0__none" role="status">No order with that order ID.</p>';
  }
  return orders.map((order, index) => {
    const lines = order.finance?.lines?.length ? order.finance.lines : (order.lines ?? []);
    const what = lines.map((l) => `${l.name || l.sku}${Number(l.qty) > 1 ? ` ×${l.qty}` : ''}`).join(', ');
    return `<li class="pick0" role="option" id="pick0-${index}" tabindex="-1"
        data-channel="${escape(order.channel)}" data-id="${escape(order.id)}" aria-selected="false">
      <span class="pick0__head">
        ${channelTag(order)}
        <span class="pick0__id mono">${escape(order.id)}</span>
        <span class="pick0__when">${escape(dateTime(order.createdAt, order.channel))}</span>
      </span>
      <span class="pick0__who">${escape(order.buyer) || '<span class="dim">no name</span>'}</span>
      <span class="pick0__what">${escape(what) || '<span class="dim">no details</span>'}</span>
      <!-- A template, not a hidden span: its contents are inert and invisible to any
           querySelector on the document, so the card's buttons exist exactly once - the
           copy that was chosen. It still travels with the row, so choosing costs no
           second request. -->
      <template class="pick0__prev">${orderPreview(order)}</template>
    </li>`;
  }).join('');
}

/**
 * The order a mistake is being recorded against, once it has been chosen.
 *
 * The one card on this form that exists purely to be read before a decision, so it is
 * written to be read: who the parcel went to, where, and what was supposed to be in it.
 * The last of those is the point - "they ordered capsules" is the fact that makes the row
 * above it obviously wrong, and it is one click away from filling the replacement lines,
 * because what the customer ordered is almost always exactly what now has to be sent.
 *
 * `data-fill` carries the SKU and quantity of each line, so that click needs nothing from
 * the server and nothing parsed back out of the markup.
 */
function orderPreview(order) {
  const lines = order.finance?.lines?.length ? order.finance.lines : (order.lines ?? []);
  const field = (label, value) => (value
    ? `<div class="prev__f"><dt>${escape(label)}</dt><dd>${escape(value)}</dd></div>` : '');
  const fill = lines
    .map((l) => `${String(l.sku ?? '').trim()}:${Number(l.qty) || 0}`)
    .filter((pair) => !pair.startsWith(':'))
    .join(',');

  return `<span class="prev" data-fill="${escape(fill)}"
      data-buyer="${escape(order.buyer ?? '')}" data-phone="${escape(order.buyerPhone ?? '')}"
      data-email="${escape(order.buyerEmail ?? '')}" data-shipto="${escape(order.shipTo ?? '')}">
    <span class="prev__top">
      <!-- The fieldset above already names this card; repeating it here would be the
           same words twice in two inches. What is worth saying is that it is settled. -->
      <span class="prev__eyebrow">Selected</span>
      <button class="prev__swap" type="button" data-swap>Replace</button>
    </span>
    <span class="prev__h">
      ${channelTag(order)}
      <b class="mono prev__id">${escape(order.id)}</b>
      <span class="dim">${escape(dateTime(order.createdAt, order.channel))}</span>
      <span class="prev__t mono">${orderWorth(order)}</span>
    </span>
    <dl class="prev__g">
      ${field('Buyer', order.buyer)}
      ${field('Phone', order.buyerPhone)}
      ${field('Courier', order.carrier)}
      ${field('Tracking', order.tracking)}
    </dl>
    ${order.shipTo ? `<p class="prev__a">${escape(order.shipTo)}</p>` : ''}
    <span class="prev__lh">Ordered <span class="dim">&mdash; this is what should have arrived</span></span>
    <ul class="prev__l">${lines.map((l) => `<li>
      <span>${escape(l.name || l.sku)}</span>
      <span class="prev__sku mono">${escape(l.sku ?? '')}</span>
      <b class="mono">${escape(String(l.qty ?? 0))}</b>
    </li>`).join('')}</ul>
    ${fill ? '<button class="prev__use" type="button" data-use>Use this order\'s contents as the replacement goods</button>' : ''}
  </span>`;
}

export function renderLabelLookup({ orders, printed = {}, arranged = {}, people = {}, assignments = null, user = null, shelf = null, shelfTurn = null }) {
  const personName = (email) => people[email] || String(email || '').split('@')[0] || 'unknown';
  return orders.map((o) => {
    const readiness = labelReadiness(o, printed, arranged);
    const entry = printedEntry(printed, o);
    const gone = !FETCHABLE.has(readiness.state) || Boolean(readiness.unavailable);
    const when = entry?.at
      ? `printed ${dateTime(entry.at, BENCH_CHANNEL)} ${printZoneLabel()}${entry.by ? ` by ${personName(entry.by)}` : ''}`
      : '';
    const why = [gone && readiness.unavailable ? 'label cannot be reprinted after pickup' : '', when]
      .filter(Boolean).join(' · ');
    return labelRowHtml({ order: o, readiness, entry, assigned: assignmentFor(assignments, o) }, { on: !gone, gone, extra: why, viewer: user, short: gone ? [] : shortOnShelf(shelf, shelfTurn, o), stock: gone ? '' : stockData(shelf, o, assignmentFor(assignments, o)) });
  }).join('');
}

/**
 * Label view: pick the parcels to print, get one PDF sized for the thermal printer.
 *
 * Orders are pre-selected because printing every waiting label is the normal action;
 * unticking is the exception. The form posts to a separate endpoint that streams the PDF
 * straight into the browser's print preview.
 */
/* ------------------------------------------------------------ the packer's page */

/**
 * One parcel at a time.
 *
 * A packer prints the label of the parcel in front of them, packs it, and moves to the
 * next. So the page is a list of orders, one row each, with its own Cetak button - no
 * ticking, no batches. Pressing it opens a sheet that shows what goes into this box,
 * with pictures, and follows the label until it is on paper.
 */
/** What goes into one box, for the sheet (src/pack-list.js): catalogue names, bundles taken apart. */
function packGoods(o, images, shelf) {
  const { goods, units } = packList(o, images, shelf);
  return { units, goods, json: JSON.stringify(goods).replace(/</g, '\\u003c') };
}

const clockOf = (at) => new Date((at + offsetSeconds()) * 1000).toISOString().slice(11, 16);
function dayHeading(day, today) {
  if (day === today) return 'Today';
  const [y, m, d] = today.split('-').map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
  if (day === yesterday) return 'Yesterday';
  const [yy, mm, dd] = day.split('-').map(Number);
  return `${dd} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][mm - 1]} ${yy}`;
}

/**
 * The packer's "Sudah dicetak" tab: what came out of the printer, newest first, under
 * one heading per day. Read off the print ledger, so a row is here only once the
 * printer said it printed - never because a label was merely prepared.
 */
function packerDoneList(done, images, today, shelf = null) {
  if (!done.length) return '';
  const days = new Map();
  for (const item of done) {
    const day = businessDate(item.entry.at);
    if (!days.has(day)) days.set(day, []);
    days.get(day).push(item);
  }
  return [...days].map(([day, items]) => `<li class="pq__day" data-day="${escape(day)}"><h3 class="pq__dayh">${escape(dayHeading(day, today))}<span class="mono">${items.length}</span></h3>
    <ul class="pq__list">${items.map(({ order: o, entry }) => {
      const { units, goods, json } = packGoods(o, images, shelf);
      return `<li class="pq__row pq__row--done" data-state="done" data-key="${escape(`${o.channel}:${o.id}`)}">
        <button class="pq__open" type="button" data-view aria-label="View parcel contents ${escape(o.id)}">
          <span class="pq__main">
            <span class="pq__top">${channelTag(o)}<span class="mono pq__id">${escape(o.id)}</span></span>
            <span class="pq__buyer">${escape(o.buyer) || '<span class="dim">&mdash;</span>'}</span>
            <span class="pq__sum">${units} items &middot; ${goods.length} products${entry.times > 1 ? ` &middot; printed ${entry.times}&times;` : ''}</span>
          </span>
          <span class="pq__stamp"><span class="pq__tick" aria-hidden="true">${svg('check')}</span><span class="mono">${clockOf(entry.at)}</span></span>
        </button>
        <script type="application/json" class="pq__goods">${json}</script>
      </li>`;
    }).join('')}</ul></li>`).join('');
}

function packerBody({ rows, done = [], bench, csrf, size, images, shelf = null, shelfTurn = null, printed = {}, today = businessToday() }) {
  const online = Boolean(bench?.online);
  const printerName = bench?.agent?.name || 'warehouse printer';
  const list = rows.map(({ order: o, readiness }) => {
    const { units, goods, json: goodsJson } = packGoods(o, images, shelf);
    const key = `${o.channel}:${o.id}`;
    // Nothing on the shelf to pack: no label, and the row says what is missing.
    // The page keeps holding `data-need` against the shelf as it moves (PACKER_SCRIPT).
    const short = shortOnShelf(shelf, shelfTurn, o);
    const gone = Boolean(readiness.unavailable) || short.length > 0;
    const need = shelf ? needsFor(shelf, o) : {};
    // When this parcel's label last came out, if ever: a print newer than that (another
    // phone) moves the row away; an older one - a label the order has since outgrown,
    // "data berubah" - does not.
    const lastPrint = Number(printedEntry(printed, o)?.at) || 0;
    // Printed before, then the order changed (an address edited in Shopify): the press asks
    // first, so nobody takes it for a double print and the old label is thrown away.
    const what = (readiness.what ?? []).join(', ');
    const again = readiness.changed ? ` data-changed="1" data-what="${escape(what)}"` : '';
    return `<li class="pq__row${short.length ? ' is-short' : ''}" data-key="${escape(key)}" data-printed="${lastPrint}"${again} data-state="${short.length ? 'short' : 'todo'}"${readiness.unavailable ? ' data-blocked="1"' : ''} data-need="${escape(JSON.stringify(need))}">
      <div class="pq__main">
        <div class="pq__top">${channelTag(o)}<span class="mono pq__id">${escape(o.id)}</span></div>
        <div class="pq__buyer">${escape(o.buyer) || '<span class="dim">&mdash;</span>'}</div>
        <div class="pq__sum">${units} items &middot; ${goods.length} products${readiness.changed ? ` &middot; <span class="stop">data changed${what ? `: ${escape(what)}` : ''}</span>` : ''}</div>
        <div class="pq__short" role="note"${short.length ? '' : ' hidden'}>${svg('warn')}<span>${escape(shortageText(short))}</span></div>
      </div>
      <button class="cta pq__go" type="button" data-print="${escape(key)}"${gone ? ' disabled' : ''} aria-label="Print label ${escape(o.id)}">
        ${svg('printer')}<span class="pq__go-t">${short.length ? 'No stock' : 'Print'}</span>
      </button>
      <script type="application/json" class="pq__goods">${goodsJson}</script>
    </li>`;
  }).join('');

  return `<div class="pq" id="pq" data-today="${escape(today)}" data-online="${online ? 1 : 0}" data-printer="${escape(printerName)}" data-csrf="${escape(csrf)}" data-size="${escape(size)}">
    <div class="pq__bar">
      <span class="pq__status"><i class="pq__dot ${online ? 'is-on' : ''}" id="pq-dot" aria-hidden="true"></i><span id="pq-state">${escape(online ? `${printerName} ready` : 'Checking printer…')}</span></span>
      <button class="pq__link" type="button" id="pq-pair" hidden>${svg('printer')}<span>Choose printer</span></button>
    </div>
    <div class="pq__find" role="search">
      ${svg('search')}
      <input type="search" id="pq-q" placeholder="Search order ID" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search order ID">
      <button class="pq__find-x" type="button" id="pq-q-x" aria-label="Clear search" hidden>${svg('close')}</button>
    </div>
    <p class="pq__none" id="pq-none" role="status" hidden></p>
    <div class="pq__tabs" role="tablist" aria-label="Print status">
      <button class="pq__tab" type="button" role="tab" id="pq-t-todo" aria-controls="pq-p-todo" aria-selected="true" data-tab="todo">Not printed<span class="pq__badge mono" id="pq-n-todo">${rows.length}</span></button>
      <button class="pq__tab" type="button" role="tab" id="pq-t-done" aria-controls="pq-p-done" aria-selected="false" tabindex="-1" data-tab="done">Printed<span class="pq__badge mono" id="pq-n-done">${done.length}</span></button>
      <span class="pq__ink" aria-hidden="true"></span>
    </div>
    <section class="pq__panel" role="tabpanel" id="pq-p-todo" aria-labelledby="pq-t-todo">
      <ul class="pq__list" id="pq-todo">${list}</ul>
      <p class="pq__empty" id="pq-e-todo"${rows.length ? ' hidden' : ''}>${done.length ? `${svg('check')}<span>All your parcels are printed.</span>` : '<span>No parcels assigned to you yet.</span>'}</p>
    </section>
    <section class="pq__panel" role="tabpanel" id="pq-p-done" aria-labelledby="pq-t-done" hidden>
      <ul class="pq__days" id="pq-done">${packerDoneList(done, images, today, shelf)}</ul>
      <p class="pq__empty" id="pq-e-done"${done.length ? ' hidden' : ''}><span>No labels printed yet.</span></p>
    </section>
  </div>
  ${['cube', 'bowl', 'crate', 'pouch'].map((name) => `<template data-pq-icon="${name}">${svg(name)}</template>`).join('')}
  <template id="pq-tick">${svg('check')}</template>
  <dialog class="pq__sheet" id="pq-sheet" aria-labelledby="pq-title">
    <div class="pq__sheet-in">
      <div class="pq__grab" aria-hidden="true"></div>
      <div class="pq__head"><h2 class="pq__title" id="pq-title" tabindex="-1" autofocus>Parcel contents</h2>
        <button class="pq__x" type="button" id="pq-x" aria-label="Close">${svg('close')}</button></div>
      <p class="pq__sub mono" id="pq-order"></p>
      <p class="pq__total" id="pq-total"></p>
      <ul class="pq__goods-list" id="pq-goods"></ul>
      <div class="pq__steps" role="status" aria-live="polite">
        <span class="pq__step" data-step="1"><i></i>Preparing label</span>
        <span class="pq__step" data-step="2"><i></i><span id="pq-wait">Waiting for the printer to print</span></span>
        <span class="pq__step" data-step="3"><i></i>Printed</span>
      </div>
      <p class="pq__err stop" id="pq-err" role="alert" hidden></p>
      <div class="pq__acts">
        <button class="pq__close" type="button" id="pq-close">Close</button>
        <button class="cta pq__retry" type="button" id="pq-retry" hidden>Try again</button>
        <button class="pq__shut" type="button" id="pq-shut" aria-label="Close" title="Close" hidden>${svg('close')}</button>
        <button class="cta pq__next" type="button" id="pq-next" hidden>
          <span class="pq__next-t"><b>Next order</b><small id="pq-next-who"></small></span>${svg('arrow')}
        </button>
      </div>
    </div>
  </dialog>
  <dialog class="pq__again" id="pq-again" aria-labelledby="pq-again-h" aria-describedby="pq-again-p">
    <div class="pq__again-in">
      <span class="pq__again-ico" aria-hidden="true">${svg('warn')}</span>
      <h2 class="pq__again-h" id="pq-again-h">This order has been printed before</h2>
      <p class="pq__again-id"><b class="mono" id="pq-again-id"></b><span id="pq-again-who"></span></p>
      <dl class="pq__again-facts">
        <div><dt>Printed</dt><dd id="pq-again-at"></dd></div>
        <div><dt>What changed</dt><dd id="pq-again-what"></dd></div>
      </dl>
      <p class="pq__again-p" id="pq-again-p">The order data changed after its label was printed, so the old label on the parcel is no longer correct. Print a new label, stick it on the parcel, then <b>throw away the old label</b>.</p>
      <div class="pq__again-acts">
        <button class="pq__close" type="button" id="pq-again-no">Cancel</button>
        <button class="cta pq__again-go" type="button" id="pq-again-go">${svg('printer')}<span>Print anyway</span></button>
      </div>
    </div>
  </dialog>
`;
}

const PACKER_SCRIPT = `
(function () {
  var root = document.getElementById('pq'); if (!root) return;
  var sheet = document.getElementById('pq-sheet');
  var goodsEl = document.getElementById('pq-goods'), totalEl = document.getElementById('pq-total'), orderEl = document.getElementById('pq-order');
  var waitEl = document.getElementById('pq-wait'), errEl = document.getElementById('pq-err'), closeBtn = document.getElementById('pq-close');
  var retryBtn = document.getElementById('pq-retry'), stepsEl = sheet.querySelector('.pq__steps');
  var nextBtn = document.getElementById('pq-next'), nextWho = document.getElementById('pq-next-who'), xBtn = document.getElementById('pq-x'), shutBtn = document.getElementById('pq-shut');
  var dot = document.getElementById('pq-dot'), stateEl = document.getElementById('pq-state'), pairBtn = document.getElementById('pq-pair');
  var todoList = document.getElementById('pq-todo'), doneList = document.getElementById('pq-done');
  var tabs = root.querySelector('.pq__tabs'), tickTpl = document.getElementById('pq-tick');
  var bench = root.getAttribute('data-online') === '1', benchName = root.getAttribute('data-printer');
  var today = root.getAttribute('data-today');
  var esc = function (t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var busy = false, busyRow = null, pending = null, retry = null;

  /* ---- two tabs: still to print, and printed ---- */
  function selectTab(name, focus) {
    tabs.setAttribute('data-on', name);
    ['todo', 'done'].forEach(function (n) {
      var t = document.getElementById('pq-t-' + n), p = document.getElementById('pq-p-' + n), on = n === name;
      t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; p.hidden = !on;
      if (on && focus) t.focus();
    });
    try { sessionStorage.setItem('pq.tab', name); } catch (e) {}
  }
  tabs.addEventListener('click', function (e) { var t = e.target.closest('[data-tab]'); if (t) selectTab(t.getAttribute('data-tab')); });
  tabs.addEventListener('keydown', function (e) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault(); selectTab(tabs.getAttribute('data-on') === 'todo' ? 'done' : 'todo', true);
  });
  var startTab = 'todo'; try { if (sessionStorage.getItem('pq.tab') === 'done') startTab = 'done'; } catch (e) {}
  selectTab(startTab);
  /*
   * Finding one parcel by its order ID, in both tabs. Typed as it is on the box or the
   * waybill, with or without the #, any part of it. When the open tab has no match and
   * the other one has, the other one opens: "already printed" is usually the answer.
   */
  var qEl = document.getElementById('pq-q'), qX = document.getElementById('pq-q-x'), noneEl = document.getElementById('pq-none');
  function norm(t) { return String(t || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
  function find() {
    var q = norm(qEl.value);
    qX.hidden = !qEl.value;
    var hits = { todo: 0, done: 0 };
    [['todo', todoList], ['done', doneList]].forEach(function (pair) {
      pair[1].querySelectorAll('.pq__row').forEach(function (row) {
        var id = row.querySelector('.pq__id');
        var on = !q || norm(id ? id.textContent : row.getAttribute('data-key')).indexOf(q) !== -1;
        row.hidden = !on; if (on) hits[pair[0]] += 1;
      });
    });
    doneList.querySelectorAll('.pq__day').forEach(function (d) { d.hidden = !!q && !d.querySelector('.pq__row:not([hidden])'); });
    var open = tabs.getAttribute('data-on') || 'todo', other = open === 'todo' ? 'done' : 'todo';
    if (q && !hits[open] && hits[other]) { selectTab(other); open = other; }
    noneEl.hidden = !q || hits.todo + hits.done > 0;
    if (q && !hits.todo && !hits.done) noneEl.textContent = 'No order with that order ID in your list.';
  }
  qEl.addEventListener('input', find);
  qEl.addEventListener('keydown', function (e) { if (e.key === 'Escape') { qEl.value = ''; find(); } });
  qX.addEventListener('click', function () { qEl.value = ''; find(); qEl.focus(); });

  function recount() {
    var nTodo = todoList.querySelectorAll('.pq__row').length, nDone = doneList.querySelectorAll('.pq__row').length;
    document.getElementById('pq-n-todo').textContent = nTodo;
    document.getElementById('pq-n-done').textContent = nDone;
    var eTodo = document.getElementById('pq-e-todo');
    eTodo.hidden = nTodo > 0;
    if (!nTodo && nDone) eTodo.innerHTML = (tickTpl ? tickTpl.innerHTML : '') + '<span>All your parcels are printed.</span>';
    document.getElementById('pq-e-done').hidden = nDone > 0;
    doneList.querySelectorAll('.pq__day').forEach(function (d) { d.querySelector('.pq__dayh .mono').textContent = d.querySelectorAll('.pq__row').length; });
  }
  // Printed and on record: the row leaves "Belum dicetak" and heads today's printed list.
  function moveToDone(row, at) {
    var key = row.getAttribute('data-key'), now = at ? new Date(at) : new Date();
    var hh = ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2);
    var li = document.createElement('li');
    li.className = 'pq__row pq__row--done is-new'; li.setAttribute('data-state', 'done'); li.setAttribute('data-key', key);
    li.innerHTML = '<button class="pq__open" type="button" data-view aria-label="View parcel contents ' + esc(row.querySelector('.pq__id').textContent) + '">'
      + '<span class="pq__main"><span class="pq__top">' + row.querySelector('.pq__top').innerHTML + '</span>'
      + '<span class="pq__buyer">' + row.querySelector('.pq__buyer').innerHTML + '</span>'
      + '<span class="pq__sum">' + row.querySelector('.pq__sum').innerHTML + '</span></span>'
      + '<span class="pq__stamp"><span class="pq__tick" aria-hidden="true">' + (tickTpl ? tickTpl.innerHTML : '') + '</span><span class="mono">' + hh + '</span></span></button>';
    li.appendChild(row.querySelector('.pq__goods').cloneNode(true));
    var day = doneList.querySelector('.pq__day[data-day="' + today + '"]');
    if (!day) {
      day = document.createElement('li'); day.className = 'pq__day'; day.setAttribute('data-day', today);
      day.innerHTML = '<h3 class="pq__dayh">Today<span class="mono">0</span></h3><ul class="pq__list"></ul>';
      doneList.insertBefore(day, doneList.firstChild);
    }
    day.querySelector('.pq__list').insertBefore(li, day.querySelector('.pq__list').firstChild);
    row.remove(); recount();
  }

  /*
   * Which road a press takes. The phone's own printer, through the host bar that keeps
   * the Bluetooth link open across pages (one phone, one printer); the bench agent if
   * one is running; a PDF only on a phone that has no Bluetooth at all. A phone that
   * could print but is not connected is told so - its parcel stays where it is.
   */
  var host = null, hostReady = false, hostLive = false, hostName = '';
  /*
   * No printer, no Cetak. Until the link is actually up, every printable row's button
   * reads "Pilih printer" and opens the printer chooser; once the printer answers, the
   * buttons turn back into Cetak by themselves. A bench agent or a phone with no
   * Bluetooth at all (the PDF road) needs no pairing.
   */
  function printerOk() { return host ? hostLive : (bench || !navigator.bluetooth); }
  function paintButtons() {
    var ok = printerOk();
    todoList.querySelectorAll('.pq__row').forEach(function (row) {
      if (row === busyRow) return;
      var btn = row.querySelector('.pq__go'); if (!btn) return;
      var st = row.getAttribute('data-state');
      if (st === 'short') { btn.removeAttribute('data-mode'); btn.disabled = true; btn.querySelector('.pq__go-t').textContent = 'No stock'; return; }
      if (row.getAttribute('data-blocked') === '1') { btn.disabled = true; return; }
      btn.disabled = false;
      if (ok) { btn.removeAttribute('data-mode'); btn.querySelector('.pq__go-t').textContent = 'Print'; }
      else { btn.setAttribute('data-mode', 'pair'); btn.querySelector('.pq__go-t').textContent = 'Choose printer'; }
    });
    pairBtn.hidden = ok || !navigator.bluetooth;
  }
  function choosePrinter() {
    if (host) host.postMessage({ type: 'dp:choose' }, location.origin);
    else { try { localStorage.setItem('dp.host', '1'); } catch (e) {} window.top.location.href = '/api/dashboard?view=printer&go=' + encodeURIComponent(location.pathname + location.search); }
  }
  try { if (window.parent !== window && window.parent.location.origin === location.origin) host = window.parent; } catch (e) { host = null; }
  function setState(text, tone) { stateEl.textContent = text; dot.className = 'pq__dot ' + (tone || ''); }
  if (host) {
    window.addEventListener('message', function (e) {
      if (e.origin !== location.origin || !e.data || typeof e.data.type !== 'string') return;
      var m = e.data;
      if (m.type === 'dp:state') {
        hostReady = !!m.connected; hostLive = !!m.live; hostName = m.name || 'printer';
        if (!busy) setState(hostLive ? hostName + ' ready' : (m.text && hostReady ? m.text : 'Printer not connected · choose a printer first'), hostLive ? 'is-on' : (hostReady ? 'is-busy' : 'is-off'));
        paintButtons();
      } else if (m.type === 'dp:done' && pending) {
        var p = pending; pending = null;
        p.link = m.link || null;
        if (m.error) {
          // Nothing came out: said so, logged as a failure, and the parcel stays to print.
          confirmPrint(p, false, m.error);
          retry = function () { press(p.row); };
          fail(p.row, m.error + '. The label was not printed, the order stays in Not printed.');
          return;
        }
        p.verified = !!m.verified;
        record(p);
      }
    });
    host.postMessage({ type: 'dp:hello' }, location.origin);
  } else if (bench) {
    setState(benchName + ' ready', 'is-on');
  } else if (navigator.bluetooth) {
    setState('Printer not connected · choose a printer first', 'is-off');
  } else {
    setState('Label opened as a PDF', '');
  }
  pairBtn.addEventListener('click', choosePrinter);
  paintButtons();

  /*
   * The shelf, live. The page was drawn against the shelf as it stood then; a minute
   * later another packer's label may have taken the last pouch. So the shelf is asked
   * again every few seconds while the page is in view, at once when it comes back into
   * view, and once more right before a press - and every row is held against it again.
   * The server refuses a short print as well, so a missed beat never prints one.
   */
  function shortOf(row, items) {
    var need = {}; try { need = JSON.parse(row.getAttribute('data-need') || '{}'); } catch (e) {}
    var out = [];
    Object.keys(need).forEach(function (code) {
      var it = items[code]; if (!it) return;
      if (it.q < need[code]) out.push(it.n + ' (need ' + need[code] + ', have ' + Math.max(0, it.q) + ')');
    });
    return out;
  }
  // The server shares the shelf out in turn (parcels handed out earlier hold their goods
  // first) and says which of these rows it cannot fill: \`turn\`, {key: text}. Without
  // it - an older server, a failed read - each row is held against the shelf alone.
  function applyShelf(items, turn) {
    // Printed already - on another phone, or by a page brought back with the back button:
    // the row goes to Sudah dicetak, at the time it was printed, and cannot print again.
    if (shelfDone) todoList.querySelectorAll('.pq__row').forEach(function (row) {
      var at = printedSince(row);
      if (at && row !== busyRow) moveToDone(row, at);
    });
    todoList.querySelectorAll('.pq__row').forEach(function (row) {
      if (row.getAttribute('data-state') === 'done' || row === busyRow) return;
      var text = '';
      if (turn) text = turn[row.getAttribute('data-key')] || '';
      else { var short = shortOf(row, items); if (short.length) text = 'Not enough stock on the shelf: ' + short.join(', '); }
      var note = row.querySelector('.pq__short');
      row.classList.toggle('is-short', !!text);
      row.setAttribute('data-state', text ? 'short' : 'todo');
      note.hidden = !text;
      if (text) note.querySelector('span').textContent = text;
    });
    paintButtons();
  }
  var shelfAt = 0, shelfBusy = null, shelfTurn = null, shelfDone = null;
  // Printed after this row was drawn (elsewhere): when, else 0. A print from before - the
  // label of a parcel whose order changed since - leaves the row where it is, to reprint.
  function printedSince(row) {
    var at = shelfDone && shelfDone[row.getAttribute('data-key')];
    var drawn = (Number(row.getAttribute('data-printed')) || 0) * 1000;
    return at && at > drawn ? at : 0;
  }
  function pullShelf() {
    if (shelfBusy) return shelfBusy;
    shelfBusy = fetch(location.pathname + '?view=labels&shelf=1', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (s) { if (s && s.items) { shelfAt = Date.now(); shelfTurn = s.turn || null; shelfDone = s.done || null; applyShelf(s.items, shelfTurn); return s.items; } return null; })
      .catch(function () { return null; })
      .then(function (v) { shelfBusy = null; return v; });
    return shelfBusy;
  }
  setInterval(function () { if (document.visibilityState === 'visible') pullShelf(); }, 4000);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') pullShelf(); });
  window.addEventListener('focus', function () { if (Date.now() - shelfAt > 1500) pullShelf(); });
  window.addEventListener('pageshow', function () { pullShelf(); });

  /* ---- the sheet ---- */
  function step(n, failed) {
    stepsEl.classList.toggle('is-all', n > 3);
    sheet.querySelectorAll('.pq__step').forEach(function (s) {
      var k = Number(s.getAttribute('data-step'));
      s.className = 'pq__step' + (k < n ? ' is-done' : k === n ? (failed ? ' is-fail' : ' is-now') : '');
    });
  }
  var current = 1;
  function go(n) { current = n; step(n); }
  function open() { if (!sheet.open) { if (typeof sheet.showModal === 'function') sheet.showModal(); else sheet.setAttribute('open', ''); } }
  function fillGoods(row) {
    var goods = []; try { goods = JSON.parse(row.querySelector('.pq__goods').textContent); } catch (e) {}
    orderEl.textContent = row.querySelector('.pq__id').textContent + ' · ' + row.querySelector('.pq__buyer').textContent;
    var total = 0;
    goodsEl.innerHTML = goods.map(function (g) {
      var parts = g.parts || [];
      if (!parts.length) {
        total += g.qty;
        return '<li class="pq__good pq__take">' + pic(g.img, 'cube') + named(g) + qty(g.qty, '') + '</li>';
      }
      var inside = parts.reduce(function (n, p) { return n + p.qty; }, 0);
      total += inside;
      // The bundle's own row only says what was sold; what the hands take is the group
      // under it, so that is where the big photos, the sizes and the quantities are.
      return '<li class="pq__good pq__bundle">'
        + '<div class="pq__bhead">' + pic(g.img, 'cube')
        + '<span class="pq__gname">' + (g.gift ? '<span class="pq__btag pq__btag--gift">Gift</span>' : '') + '<span class="pq__btag">' + (parts.length > 1 ? 'Bundle' : 'Contains ' + parts[0].each) + '</span><b>' + esc(g.name) + '</b>' + (g.variant ? '<small>' + esc(g.variant) + '</small>' : '') + '</span>'
        + '<span class="pq__bqty">' + (g.qty > 1 ? '<b class="mono">' + g.qty + '</b> sets' : 'ordered <b class="mono">1</b>') + '</span></div>'
        + '<div class="pq__inside"><p class="pq__ihead">Take ' + inside + ' of these items</p>'
        + '<ul class="pq__parts" aria-label="Contents of ' + esc(g.name) + '">' + parts.map(function (p) {
            return '<li class="pq__part pq__take">' + pic(p.img, p.icon) + named(p) + qty(p.qty, g.qty > 1 ? g.qty + ' set × ' + p.each : '') + '</li>';
          }).join('') + '</ul></div></li>';
    }).join('') || '<li class="dim">The parcel contents are not recorded.</li>';
    totalEl.hidden = !goods.length;
    totalEl.innerHTML = '<span>Total going in the box</span><b><span class="mono">' + total + '</span> items</b>';
    goodsEl.scrollTop = 0; goodsEl.parentNode.scrollTop = 0;
    requestAnimationFrame(more);
  }
  function iconOf(name) {
    var t = document.querySelector('[data-pq-icon="' + name + '"]') || document.querySelector('[data-pq-icon="cube"]');
    return t ? t.innerHTML : '';
  }
  function pic(src, name) {
    return '<span class="pq__pic" data-icon="' + esc(name) + '">' + (src ? '<img src="' + esc(src) + '" alt="" width="72" height="72" loading="eager" decoding="async">' : iconOf(name)) + '</span>';
  }
  // The size is what tells two look-alike jars apart, so it is not small grey print.
  function named(g) {
    // A gift added on the dashboard says so: it is not on the buyer's order slip.
    return '<span class="pq__gname">' + (g.gift ? '<span class="pq__btag pq__btag--gift">Gift</span>' : '') + '<b>' + esc(g.name) + '</b>' + (g.variant ? '<span class="pq__size">' + esc(g.variant) + '</span>' : '') + '</span>';
  }
  function qty(n, why) {
    return '<span class="pq__qty' + (n > 1 ? ' is-many' : '') + '"><b class="mono">×' + n + '</b>' + (why ? '<small>' + esc(why) + '</small>' : '') + '</span>';
  }
  // A picture that will not load (warehouse wifi) becomes the drawing, never a broken frame.
  goodsEl.addEventListener('error', function (e) {
    var box = e.target && e.target.closest ? e.target.closest('.pq__pic') : null;
    if (box) box.innerHTML = iconOf(box.getAttribute('data-icon'));
  }, true);
  // More of the parcel below the fold: the list says so with a fade at its edge.
  function more() { goodsEl.classList.toggle('has-more', goodsEl.scrollHeight - goodsEl.clientHeight - goodsEl.scrollTop > 8); }
  goodsEl.addEventListener('scroll', more, { passive: true });
  window.addEventListener('resize', more);
  /*
   * The bottom of the sheet says what comes next. While a label is on its way: Tutup,
   * held. Printed, with another parcel waiting: "Pesanan berikutnya" - one tap prints
   * it and shows what goes in that box, so a run is tap, pack, tap. Printed and nothing
   * left that can print: Tutup. Failed: Coba lagi beside Tutup. The X at the top always
   * closes once nothing is in flight.
   */
  function nextRow() {
    if (!printerOk()) return null;
    var rows = todoList.querySelectorAll('.pq__row');
    for (var i = 0; i < rows.length; i++) {
      var b = rows[i].querySelector('.pq__go');
      if (rows[i].getAttribute('data-state') === 'todo' && b && !b.disabled && !b.hasAttribute('data-mode')) return rows[i];
    }
    return null;
  }
  function footer(mode) {
    var nxt = mode === 'done' ? nextRow() : null;
    nextBtn.hidden = !nxt;
    if (nxt) nextWho.textContent = nxt.querySelector('.pq__id').textContent + ' · ' + nxt.querySelector('.pq__buyer').textContent;
    closeBtn.hidden = !!nxt; shutBtn.hidden = !nxt;
    closeBtn.disabled = mode === 'busy'; xBtn.disabled = mode === 'busy';
    retryBtn.hidden = !(mode === 'fail' && retry);
    if (nxt && sheet.open) nextBtn.focus();
  }
  function show(row, who) {
    fillGoods(row);
    // retry was just set by the press that called this; it is what Coba lagi repeats.
    stepsEl.hidden = false; errEl.hidden = true;
    waitEl.textContent = 'Waiting for ' + who + ' to print';
    go(1); footer('busy');
    open(); requestAnimationFrame(more);
  }
  // A printed parcel, opened from "Sudah dicetak": its contents and when, nothing to press.
  function view(row) {
    fillGoods(row);
    var t = row.querySelector('.pq__stamp .mono');
    orderEl.textContent += t ? ' · printed ' + t.textContent : '';
    stepsEl.hidden = true; errEl.hidden = true; retry = null; footer('view');
    open(); requestAnimationFrame(more);
  }
  function done(row) {
    busy = false; busyRow = null; step(4);
    moveToDone(row);
    footer('done');
    requestAnimationFrame(more);
  }
  function fail(row, message) {
    busy = false; busyRow = null; step(current, true);
    errEl.textContent = 'Failed: ' + message; errEl.hidden = false;
    goodsEl.parentNode.scrollTop = 0;
    paintButtons();
    footer('fail');
    pullShelf();
  }
  async function fetchLabel(key, format) {
    var body = new URLSearchParams({ csrf: root.getAttribute('data-csrf'), size: root.getAttribute('data-size'), order: key, format: format });
    var res = await fetch('/api/labels', { method: 'POST', body: body, credentials: 'same-origin' });
    var out = await res.json();
    if (!res.ok) throw new Error(out.error || ('HTTP ' + res.status));
    return out;
  }
  // The printer's verdict, put on record. Only a yes marks the label printed.
  async function confirmPrint(p, ok, error) {
    var body = new URLSearchParams({ csrf: root.getAttribute('data-csrf'), format: 'confirm', ticket: p.ticket || '', ok: ok ? '1' : '0', order: p.key, verified: p.verified ? '1' : '0' });
    if (error) body.set('error', String(error).slice(0, 200));
    // What the Bluetooth link cost: bytes, ms, packet size, step-downs, acknowledged.
    if (p.link) body.set('link', [p.link.bytes, p.link.ms, p.link.chunk, p.link.steps, p.link.acked ? 1 : 0].join(','));
    for (var t = 0; t < 3; t++) {
      try {
        var r = await fetch('/api/labels', { method: 'POST', body: body, credentials: 'same-origin' });
        if (r.ok) return null;
        var o = await r.json().catch(function () { return {}; });
        if (r.status < 500) return o.error || ('HTTP ' + r.status);
      } catch (e) {}
      await new Promise(function (res) { setTimeout(res, 800 * (t + 1)); });
    }
    return 'the server did not answer';
  }
  async function record(p) {
    var err = await confirmPrint(p, true);
    if (!err) return done(p.row);
    // The label is on paper but not on record: try the record again, never the print.
    retry = function () { busy = true; busyRow = p.row; errEl.hidden = true; go(2); footer('busy'); record(p); };
    fail(p.row, 'the label came out of the printer, but is not recorded yet (' + err + '). Tap Try again to record it.');
  }
  async function snapshot() {
    var r = await fetch(location.pathname + '?view=labels&bench=1', { credentials: 'same-origin', cache: 'no-store' });
    return r.ok ? r.json() : null;
  }

  /*
   * The same parcel again, after its order changed (#14087, 18 Nov: an address edited six
   * minutes after the first label). Asked before the press goes through: which order, when
   * the old label came out, what moved - and that the old label is to be thrown away.
   */
  var againDlg = document.getElementById('pq-again'), againRow = null;
  function askAgain(row) {
    againRow = row;
    document.getElementById('pq-again-id').textContent = row.querySelector('.pq__id').textContent;
    document.getElementById('pq-again-who').textContent = row.querySelector('.pq__buyer').textContent;
    var at = Number(row.getAttribute('data-printed')) || 0;
    document.getElementById('pq-again-at').textContent = at
      ? new Date(at * 1000).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · ' + new Date(at * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
      : 'earlier';
    document.getElementById('pq-again-what').textContent = row.getAttribute('data-what') || 'order data';
    if (typeof againDlg.showModal === 'function') againDlg.showModal(); else againDlg.setAttribute('open', '');
    document.getElementById('pq-again-go').focus();
  }
  document.getElementById('pq-again-go').addEventListener('click', function () {
    var row = againRow; againRow = null; againDlg.close();
    if (row && row.isConnected) { row._again = true; press(row); }
  });
  document.getElementById('pq-again-no').addEventListener('click', function () { againRow = null; againDlg.close(); });
  againDlg.addEventListener('close', function () { againRow = null; });

  async function press(row) {
    if (busy) return;
    if (row.getAttribute('data-changed') === '1' && !row._again) { askAgain(row); return; }
    var key = row.getAttribute('data-key');
    busy = true; busyRow = row; retry = function () { press(row); };
    try {
      // The shelf as it is now, not as it was when the page was drawn.
      var items = await pullShelf();
      // Printed already, elsewhere: not again. The row moves to Sudah dicetak.
      if (printedSince(row)) {
        busy = false; busyRow = null; moveToDone(row, printedSince(row));
        setState('Label ' + row.querySelector('.pq__id').textContent + ' is already printed - not printed twice', 'is-busy');
        if (sheet.open) { var nd = nextRow(); if (nd) { press(nd); } else sheet.close(); }
        paintButtons();
        return;
      }
      if (items && (shelfTurn ? shelfTurn[key] : shortOf(row, items).length)) {
        busy = false; busyRow = null; applyShelf(items, shelfTurn);
        if (sheet.open) { var nx = nextRow(); if (nx) { press(nx); } else sheet.close(); }
        return;
      }
      if (host) {
        show(row, hostName || 'printer');
        if (!hostReady) throw new Error('the printer is not connected. Tap Connect in the top bar, then Try again');
        // The phone's printer: the server sends the label ready-made, the host sends it on.
        var out = await fetchLabel(key, 'tspl');
        if (!out.pages || !out.pages.length) throw new Error((out.failures && out.failures[0] && out.failures[0].reason) || 'label not available');
        go(2); pending = { row: row, key: key, ticket: out.ticket || '' };
        host.postMessage({ type: 'dp:print', tspl: out.pages }, location.origin);
        return;
      }
      if (bench) {
        show(row, benchName);
        var q = await fetchLabel(key, 'queue');
        if (!q.pages) throw new Error((q.failures && q.failures[0] && q.failures[0].reason) || 'label not available');
        go(2);
        var started = Date.now();
        while (Date.now() - started < 180000) {
          await new Promise(function (r) { setTimeout(r, Date.now() - started < 15000 ? 400 : 1500); });
          var b = await snapshot().catch(function () { return null; }); if (!b) continue;
          var job = (b.recent || []).filter(function (j) { return j.id === q.jobId; })[0]; if (!job) continue;
          if (job.status === 'done') return done(row);
          if (job.status === 'failed') throw new Error(job.error || 'the printer failed to print');
        }
        throw new Error('no word yet from ' + benchName);
      }
      show(row, 'printer');
      if (navigator.bluetooth) throw new Error('the printer is not connected. Tap Connect printer above, then print again');
      // No Web Bluetooth in this browser. A PDF opened in a tab says nothing about whether
      // a label came out, so nothing is opened and nothing is recorded: the parcel stays
      // in Belum dicetak until a printer here confirms it.
      throw new Error('this browser cannot connect to a Bluetooth printer. Open the dashboard in Google Chrome (Android) or Bluefy (iPhone), then print again');
    } catch (err) { pending = null; fail(row, err.message); }
  }

  root.addEventListener('click', function (e) {
    var v = e.target.closest('[data-view]');
    if (v) { if (!busy) view(v.closest('.pq__row')); return; }
    var btn = e.target.closest('[data-print]'); if (!btn || busy) return;
    if (!printerOk()) { choosePrinter(); return; }
    press(btn.closest('.pq__row'));
  });
  retryBtn.addEventListener('click', function () { var r = retry; if (r && !busy) r(); });
  closeBtn.addEventListener('click', function () { if (!busy) sheet.close(); });
  xBtn.addEventListener('click', function () { if (!busy) sheet.close(); });
  shutBtn.addEventListener('click', function () { if (!busy) sheet.close(); });
  // Straight on to the next parcel: printed like any press, its contents shown here.
  nextBtn.addEventListener('click', function () { var r = nextRow(); if (r && !busy) press(r); else footer('done'); });
  sheet.addEventListener('cancel', function (e) { if (busy) e.preventDefault(); });
})();
`;

/**
 * The hand-out board: a dialog over the label page that shows every parcel handed to a
 * packer, still to print on the left (oldest hand-out first) and printed on the right
 * (newest first), refreshed every few seconds while it is open.
 *
 * When a packer's printer produces a label, its card is carried across from one column
 * to the other rather than vanishing and reappearing: the eye follows one parcel instead
 * of rereading two lists. The move borrows the house film vocabulary - a long-tailed
 * expo-out arrival with a slight blur at its fastest point, a landing ring, everything
 * else in the column making room with a short FLIP. With reduced motion asked for, the
 * cards simply change place.
 */
export function labelBoard({ packers = [] } = {}) {
  const chips = `<div class="lbw__bar">
        ${packers.length > 1 ? `<div class="lbw__chips" role="group" aria-label="Filter by packer">
          <button class="chip is-on" type="button" data-pk="" aria-pressed="true">All</button>
          ${packers.map((pk) => `<button class="chip" type="button" data-pk="${escape(pk.email)}" aria-pressed="false">${escape(pk.name)}</button>`).join('')}
        </div>` : '<span></span>'}
        <fieldset class="lbw__days">
          <legend class="vh">Show days</legend>
          ${['Today', 'Yesterday', 'Two days ago'].map((word, n) => `<label class="lbw__day">
            <input type="checkbox" value="${n}"${n === 0 ? ' checked' : ''}>
            <span class="lbw__box" aria-hidden="true">${svg('check')}</span>
            <span class="lbw__dw">${word}<small></small></span>
          </label>`).join('')}
        </fieldset>
      </div>`;
  const button = `<button class="chip lbw-open" type="button" id="lbw-open" aria-haspopup="dialog">
          <span class="lbw-open__dot" aria-hidden="true"></span>Assignment board</button>`;
  const dialog = `
    <dialog class="lbw" id="lbw" aria-labelledby="lbw-title">
      <div class="lbw__fly" aria-hidden="true"></div>
      <header class="lbw__head">
        <div class="lbw__ttl">
          <h2 class="lbw__h" id="lbw-title">Assignment board</h2>
          <p class="lbw__sub"><span class="lbw__live" data-state="wait" aria-hidden="true"></span><span id="lbw-status">Connecting&hellip;</span></p>
        </div>
        <button class="lbw__x" type="button" id="lbw-x" aria-label="Close the assignment board">${svg('x')}</button>
      </header>
      ${chips}
      <div class="lbw__seg" role="tablist" aria-label="Label status">
        <button class="lbw__tab is-on" type="button" role="tab" aria-selected="true" data-tab="todo">Not printed <b class="lbw__n" data-n="todo">0</b></button>
        <button class="lbw__tab" type="button" role="tab" aria-selected="false" data-tab="done">Printed <b class="lbw__n" data-n="done">0</b></button>
      </div>
      <div class="lbw__cols" data-tab="todo">
        <section class="lbw__col lbw__col--todo" aria-labelledby="lbw-todo-h">
          <div class="lbw__ch">
            <h3 class="lbw__cht" id="lbw-todo-h"><span class="lbw__pip" aria-hidden="true"></span>Not printed <b class="lbw__n" id="lbw-todo-n">0</b></h3>
            <span class="lbw__chs">Longest-assigned on top</span>
          </div>
          <ol class="lbw__list" id="lbw-todo"></ol>
          <p class="lbw__empty" id="lbw-todo-e" hidden>${svg('check2')}<span data-empty>No tasks waiting to be printed.</span></p>
          <button class="lbw__more" type="button" id="lbw-more" hidden></button>
        </section>
        <section class="lbw__col lbw__col--done" aria-labelledby="lbw-done-h">
          <div class="lbw__ch">
            <h3 class="lbw__cht" id="lbw-done-h"><span class="lbw__pip" aria-hidden="true"></span>Printed <b class="lbw__n" id="lbw-done-n">0</b></h3>
            <span class="lbw__chs">Newest on top</span>
          </div>
          <ol class="lbw__list" id="lbw-done"></ol>
          <p class="lbw__empty" id="lbw-done-e" hidden>${svg('printer')}<span data-empty>No task labels printed yet.</span></p>
        </section>
      </div>
      <p class="vh" id="lbw-say" aria-live="polite"></p>
    </dialog>`;

  const style = `
/* Built to stay smooth on a weak laptop. No backdrop-filter anywhere on the board: a
   blur over a 66rem dialog and the whole page behind it is re-rendered on every frame
   anything under it moves, and on integrated graphics that alone made the board crawl.
   The pulses animate transform and opacity on a pseudo-element (compositor only), never
   box-shadow, which repainted the dialog twice a second for as long as it was open. */
.lbw-open{display:inline-flex; align-items:center; gap:.5rem}
.lbw-open__dot{position:relative; width:7px; height:7px; border-radius:50%; background:var(--good)}
.lbw-open__dot::after,.lbw__live[data-state="on"]::after{content:""; position:absolute; inset:0; border-radius:inherit; background:var(--good);
  opacity:0; pointer-events:none; animation:lbwPulse 2.4s var(--ease-out) infinite}
.vh{position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap}
.lbw{width:min(66rem,calc(100vw - 2rem)); height:min(46rem,calc(100dvh - 2rem)); max-height:none; padding:0; overflow:hidden;
  border:1px solid var(--glass-line); border-radius:24px; color:var(--fg); background:var(--panel); contain:layout paint;
  box-shadow:0 40px 100px -30px rgba(0,0,0,.75), inset 0 1px 0 rgba(255,255,255,.07)}
.lbw[open]{display:flex; flex-direction:column; animation:pop 320ms var(--ease-out) both}
.lbw::backdrop{background:color-mix(in srgb,#0A0F0D 72%,transparent)}
.lbw[open]::backdrop{animation:veil 240ms var(--ease-out) both}
.lbw__fly{position:absolute; inset:0; pointer-events:none; z-index:5; overflow:hidden; border-radius:inherit}
.lbw__head{display:flex; align-items:flex-start; justify-content:space-between; gap:1rem; padding:1.4rem 1.5rem .9rem}
.lbw__h{margin:0; font-size:1.25rem; font-weight:600; letter-spacing:-.02em}
.lbw__sub{margin:.35rem 0 0; display:flex; align-items:center; gap:.5rem; font-size:.8rem; color:var(--muted); font-variant-numeric:tabular-nums}
.lbw__live{position:relative; width:8px; height:8px; border-radius:50%; background:var(--dim); flex:none}
.lbw__live[data-state="on"]{background:var(--good)}
.lbw__live[data-state="off"]{background:var(--warn)}
.lbw__x{width:44px; height:44px; flex:none; display:grid; place-items:center; border-radius:12px; cursor:pointer;
  border:1px solid var(--glass-line); background:var(--glass); color:var(--muted); transition:color 160ms, background 160ms}
.lbw__x:hover{color:var(--fg); background:var(--glass-2)}
.lbw__x .ico{width:18px; height:18px}
.lbw__x:focus-visible,.lbw__chips .chip:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.lbw__bar{display:flex; align-items:center; justify-content:space-between; gap:.75rem; flex-wrap:wrap; padding:0 1.5rem .9rem}
.lbw__chips{display:flex; flex-wrap:wrap; gap:.45rem}
.lbw__days{display:inline-flex; gap:.4rem; margin:0; padding:0; border:0; min-width:0}
.lbw__day{position:relative; display:inline-flex; align-items:center; gap:.5rem; min-height:36px; padding:.35rem .75rem .35rem .55rem; cursor:pointer;
  border-radius:11px; border:1px solid var(--glass-line); background:var(--glass); color:var(--muted);
  font-size:.8rem; font-weight:600; white-space:nowrap; transition:color 160ms, background 160ms, border-color 160ms}
.lbw__day input{position:absolute; opacity:0; width:1px; height:1px; pointer-events:none}
.lbw__box{width:18px; height:18px; flex:none; display:grid; place-items:center; border-radius:6px;
  border:1.5px solid color-mix(in srgb,var(--muted) 70%,transparent); color:transparent; transition:background 160ms, border-color 160ms, color 160ms}
.lbw__box .ico{width:12px; height:12px; stroke-width:2.6}
.lbw__dw{display:inline-flex; align-items:baseline; gap:.4rem}
.lbw__day small{font-family:"Fira Code",ui-monospace,monospace; font-size:.68rem; font-weight:500; color:var(--dim)}
.lbw__day:hover{color:var(--fg); border-color:color-mix(in srgb,var(--brand) 50%,transparent)}
.lbw__day:has(input:checked){color:var(--fg); border-color:color-mix(in srgb,var(--brand) 55%,transparent);
  background:color-mix(in srgb,var(--brand) 12%,transparent)}
.lbw__day:has(input:checked) .lbw__box{background:var(--brand); border-color:var(--brand); color:var(--bg)}
.lbw__day:has(input:focus-visible){outline:2px solid var(--brand); outline-offset:2px}
.lbw__more{margin:0 .6rem .6rem; padding:.55rem .8rem; min-height:40px; border-radius:12px; cursor:pointer; font:inherit; font-size:.76rem; text-align:left;
  color:var(--warn); background:color-mix(in srgb,var(--warn) 9%,transparent); border:1px dashed color-mix(in srgb,var(--warn) 40%,transparent)}
.lbw__more:hover{background:color-mix(in srgb,var(--warn) 15%,transparent)}
.lbw__more[hidden]{display:none}
.lbw__cols{flex:1; min-height:0; display:grid; grid-template-columns:1fr 1fr; gap:1rem; padding:0 1.5rem 1.5rem}
.lbw__col{--c:var(--act); min-height:0; display:flex; flex-direction:column; border-radius:18px;
  border:1px solid var(--glass-line); background:color-mix(in srgb,var(--panel-2) 55%,transparent)}
.lbw__col--done{--c:var(--good)}
.lbw__ch{display:flex; align-items:baseline; justify-content:space-between; gap:.6rem; flex-wrap:wrap;
  padding:.95rem 1rem .7rem; border-bottom:1px solid var(--glass-line)}
.lbw__cht{margin:0; display:flex; align-items:center; gap:.5rem; font-size:.78rem; font-weight:600; letter-spacing:.07em; text-transform:uppercase}
.lbw__pip{width:8px; height:8px; border-radius:3px; background:var(--c)}
.lbw__n{font-family:"Fira Code",ui-monospace,monospace; font-size:.74rem; font-weight:600; letter-spacing:0; padding:.12rem .45rem; border-radius:999px;
  color:var(--c); background:color-mix(in srgb,var(--c) 14%,transparent); display:inline-block}
.lbw__chs{font-size:.72rem; color:var(--dim)}
.lbw__list{list-style:none; margin:0; padding:.6rem; overflow-y:auto; flex:1; min-height:0; display:flex; flex-direction:column; gap:.45rem;
  overscroll-behavior:contain; scrollbar-width:thin; scrollbar-color:var(--line) transparent}
.lbw__list:empty{flex:0; padding:0}
.lbw__empty[hidden]{display:none}
.lbw__empty{margin:auto; padding:2rem 1rem; display:flex; flex-direction:column; align-items:center; gap:.6rem; text-align:center; font-size:.84rem; color:var(--dim)}
.lbw__empty .ico{width:26px; height:26px; color:var(--c); opacity:.8}
.lbw__card{--pk:var(--brand); position:relative; display:grid; grid-template-columns:34px minmax(0,1fr) auto; align-items:center; gap:.75rem;
  padding:.7rem .8rem; border-radius:14px; border:1px solid var(--glass-line); background:var(--panel);
  box-shadow:0 1px 0 rgba(255,255,255,.03) inset, 0 6px 16px -12px rgba(0,0,0,.5);
  content-visibility:auto; contain-intrinsic-size:auto 64px}
.lbw__ava{width:34px; height:34px; border-radius:11px; display:grid; place-items:center; font-size:.82rem; font-weight:700;
  color:var(--pk); background:color-mix(in srgb,var(--pk) 16%,transparent); border:1px solid color-mix(in srgb,var(--pk) 30%,transparent)}
.lbw__main{min-width:0; display:flex; flex-direction:column; gap:.2rem}
.lbw__row{display:flex; align-items:center; gap:.5rem; min-width:0}
.lbw__id{font-family:"Fira Code",ui-monospace,monospace; font-size:.84rem; font-weight:600; white-space:nowrap}
.lbw__card .tag{font-size:.64rem; padding:.1rem .4rem}
.lbw__buyer{font-size:.8rem; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.lbw__sum{align-self:flex-start; display:inline-flex; align-items:center; gap:.3rem; margin-top:.2rem; padding:.18rem .45rem .18rem .55rem;
  border-radius:999px; border:1px solid var(--glass-line); background:transparent; color:var(--muted); font:inherit; font-size:.72rem; white-space:nowrap;
  cursor:pointer; transition:color .15s, border-color .15s, background-color .15s}
.lbw__sum[hidden]{display:none}
.lbw__sum:hover{color:var(--fg); border-color:color-mix(in srgb,var(--pk) 40%,var(--glass-line))}
.lbw__sum:focus-visible{outline:2px solid var(--pk); outline-offset:2px}
.lbw__sum .ico{width:12px; height:12px; transition:transform .22s var(--ease-out)}
.lbw__sum[aria-expanded="true"]{color:var(--pk); border-color:color-mix(in srgb,var(--pk) 45%,transparent); background:color-mix(in srgb,var(--pk) 10%,transparent)}
.lbw__sum[aria-expanded="true"] .ico{transform:rotate(90deg)}
.lbw__goods{grid-column:2/-1; padding:.55rem .7rem .55rem .8rem; border-radius:11px; border:1px solid var(--glass-line);
  background:color-mix(in srgb,var(--fg) 3%,transparent); box-shadow:inset 2px 0 0 color-mix(in srgb,var(--pk) 60%,transparent)}
.lbw__goods[hidden]{display:none}
.lbw__gl{list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:.45rem}
.lbw__g{display:grid; grid-template-columns:30px minmax(0,1fr) auto; align-items:center; column-gap:.6rem}
.lbw__gimg{width:30px; height:30px; border-radius:8px; object-fit:cover; background:var(--panel-2); border:1px solid var(--glass-line)}
.lbw__gn{min-width:0; display:flex; flex-direction:column; line-height:1.3}
.lbw__gn b{font-size:.8rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.lbw__gn small{font-size:.7rem; color:var(--dim)}
.lbw__gq{font-family:"Fira Code",ui-monospace,monospace; font-size:.8rem; font-weight:600; font-variant-numeric:tabular-nums}
.lbw__gp{grid-column:2/-1; list-style:none; margin:.3rem 0 0; padding:0 0 0 .65rem; border-left:2px solid var(--glass-line); display:flex; flex-direction:column; gap:.2rem}
.lbw__gp li{display:flex; justify-content:space-between; gap:.6rem; font-size:.72rem; color:var(--muted)}
.lbw__gp li span:last-child{font-family:"Fira Code",ui-monospace,monospace; font-variant-numeric:tabular-nums}
.lbw__meta{display:flex; flex-direction:column; align-items:flex-end; gap:.2rem; text-align:right; min-width:0}
.lbw__who{font-size:.82rem; font-weight:600; white-space:nowrap}
.lbw__when{display:flex; align-items:center; gap:.3rem; font-size:.72rem; color:var(--dim); white-space:nowrap; font-variant-numeric:tabular-nums}
.lbw__when[data-age="warn"]{color:var(--warn)}
.lbw__when[data-age="bad"]{color:var(--bad)}
.lbw__when .ico{width:13px; height:13px}
.lbw__card.is-done .lbw__when{color:var(--good)}
.lbw__card.is-landed{animation:lbwLand 1.4s var(--ease-out)}
.lbw__ghost{position:absolute; margin:0; will-change:transform,opacity; z-index:1; content-visibility:visible;
  box-shadow:0 24px 50px -18px rgba(0,0,0,.7), 0 0 0 1px color-mix(in srgb,var(--good) 35%,transparent)}
@keyframes lbwPulse{0%{transform:scale(1); opacity:.55}70%,100%{transform:scale(3); opacity:0}}
@keyframes lbwLand{0%{box-shadow:0 0 0 2px color-mix(in srgb,var(--good) 70%,transparent), 0 0 24px -4px color-mix(in srgb,var(--good) 55%,transparent);
  background:color-mix(in srgb,var(--good) 12%,var(--panel))}100%{box-shadow:0 0 0 0 transparent; background:var(--panel)}}
.lbw__seg{display:none}
/* Phones: one list at a time, full height, switched by a segmented control. A label
   printed while the waiting tab is open flies into the other tab instead of across. */
@media (max-width:760px){
  .lbw{width:100vw; height:100dvh; max-width:none; max-height:none; margin:0; border-radius:0; border:0}
  .lbw[open]{animation:lbwSheet 340ms cubic-bezier(.16,1,.3,1) both}
  .lbw__head{padding:calc(.9rem + env(safe-area-inset-top)) 1rem .6rem}
  .lbw__h{font-size:1.1rem}
  .lbw__bar{padding:0 1rem .7rem; flex-direction:column; align-items:stretch; gap:.55rem}
  .lbw__chips{flex-wrap:nowrap; overflow-x:auto; scrollbar-width:none; -webkit-overflow-scrolling:touch}
  .lbw__days{display:grid; grid-template-columns:repeat(3,minmax(0,1fr))}
  .lbw__day{min-height:44px; padding:.35rem .5rem; gap:.4rem; font-size:.76rem}
  .lbw__dw{flex-direction:column; gap:0; line-height:1.2; min-width:0}
  .lbw__chips::-webkit-scrollbar{display:none}
  .lbw__chips .chip{min-height:40px; flex:none}
  .lbw__seg{display:grid; grid-template-columns:1fr 1fr; gap:4px; margin:0 1rem .7rem; padding:4px; border-radius:14px;
    background:color-mix(in srgb,var(--panel-2) 70%,transparent); border:1px solid var(--glass-line)}
  .lbw__tab{--c:var(--act); min-height:44px; display:flex; align-items:center; justify-content:center; gap:.45rem; cursor:pointer;
    font:inherit; font-size:.84rem; font-weight:600; color:var(--muted); background:transparent; border:0; border-radius:10px;
    transition:color 180ms, background 180ms}
  .lbw__tab[data-tab="done"]{--c:var(--good)}
  .lbw__tab.is-on{color:var(--fg); background:var(--panel); box-shadow:0 4px 14px -8px rgba(0,0,0,.55), inset 0 0 0 1px var(--glass-line)}
  .lbw__tab:focus-visible{outline:2px solid var(--brand); outline-offset:1px}
  .lbw__cols{grid-template-columns:1fr; padding:0 1rem calc(1rem + env(safe-area-inset-bottom)); gap:0}
  .lbw__cols[data-tab="todo"] .lbw__col--done,.lbw__cols[data-tab="done"] .lbw__col--todo{display:none}
  .lbw__ch{padding:.65rem .9rem .55rem}
  .lbw__cht{display:none}
  .lbw__list{padding:.5rem}
  .lbw__card{grid-template-columns:32px minmax(0,1fr) auto; gap:.65rem; padding:.7rem}
  .lbw__ava{width:32px; height:32px; border-radius:10px}
  .lbw__sum{padding:.4rem .7rem .4rem .75rem; font-size:.76rem}
  .lbw__clk{display:none}
}
@keyframes lbwSheet{from{transform:translateY(24px); opacity:0}to{transform:none; opacity:1}}
@media (prefers-reduced-motion:reduce){
  .lbw-open__dot::after,.lbw__live[data-state="on"]::after{animation:none}
  .lbw[open],.lbw[open]::backdrop,.lbw__card.is-landed{animation:none}
  .lbw__tab,.lbw__day{transition:none}
}`;

  const script = `
(function () {
  var dialog = document.getElementById('lbw');
  var opener = document.getElementById('lbw-open');
  if (!dialog || !opener || !dialog.showModal) return;
  var fly = dialog.querySelector('.lbw__fly');
  var lists = { todo: document.getElementById('lbw-todo'), done: document.getElementById('lbw-done') };
  var counts = { todo: document.getElementById('lbw-todo-n'), done: document.getElementById('lbw-done-n') };
  var tabCounts = { todo: dialog.querySelector('[data-n="todo"]'), done: dialog.querySelector('[data-n="done"]') };
  var cols = dialog.querySelector('.lbw__cols');
  var tabs = dialog.querySelectorAll('.lbw__tab');
  var empties = { todo: document.getElementById('lbw-todo-e'), done: document.getElementById('lbw-done-e') };
  var statusText = document.getElementById('lbw-status');
  var live = dialog.querySelector('.lbw__live');
  var say = document.getElementById('lbw-say');
  var ZONE = ${JSON.stringify(zoneName())};
  var CHECK = ${JSON.stringify(svg('check'))};
  var CHEV = ${JSON.stringify(svg('chevR'))};
  var HUES = ['--brand', '--info', '--act', '--done', '--accent', '--warn'];
  var EXPO = 'cubic-bezier(.16,1,.3,1)';
  var POLL_MS = 3000;

  var nodes = {};      // key -> card element
  var opened = {};     // key -> true: cards whose goods are showing, kept across redraws
  var side = {};       // key -> 'todo' | 'done', as last drawn
  var filter = '';
  var days = [0];      // ticked: 0 today, 1 yesterday, 2 the day before - in the house clock
  var DAY_WORDS = ['today', 'yesterday', 'two days ago'];
  var more = document.getElementById('lbw-more');
  var last = null;     // the last snapshot, so a filter change redraws without waiting
  var lastSig = '';    // that snapshot as the server sent it, less its clock
  var timer = null;
  var busy = false;
  var fresh = true;    // the first draw after opening or filtering: cards fade in, nothing flies

  var reduced = function () {
    return !Element.prototype.animate || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
  function hue(email) {
    var h = 0;
    for (var i = 0; i < email.length; i++) h = (h * 31 + email.charCodeAt(i)) >>> 0;
    return 'var(' + HUES[h % HUES.length] + ')';
  }
  // One formatter each, built once. toLocale*String with options builds a fresh
  // Intl.DateTimeFormat on every call, and the board made thousands per poll.
  var fmtDay = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE });
  var fmtShort = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: ZONE });
  var fmtClock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: ZONE });
  var fmtSec = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: ZONE });
  var dayMemo = new Map();
  // A calendar day in the house clock, as YYYY-MM-DD. Zone offsets move in quarter
  // hours, so every second of one quarter hour is on the same day.
  function dayOf(sec) {
    var q = Math.floor(sec / 900);
    var d = dayMemo.get(q);
    if (d === undefined) {
      if (dayMemo.size > 4000) dayMemo.clear();
      d = fmtDay.format(new Date(q * 900000));
      dayMemo.set(q, d);
    }
    return d;
  }
  function shortDate(sec) { return fmtShort.format(new Date(sec * 1000)); }
  function clock(sec) { return fmtClock.format(new Date(sec * 1000)); }
  function ago(sec, now) {
    var d = Math.max(0, now - sec);
    if (d < 60) return 'just now';
    if (d < 3600) return Math.floor(d / 60) + ' min';
    if (d < 86400) return Math.floor(d / 3600) + ' h ' + Math.floor((d % 3600) / 60) + ' min';
    return Math.floor(d / 86400) + ' d';
  }

  function make() {
    var li = document.createElement('li');
    li.className = 'lbw__card';
    li.innerHTML = '<span class="lbw__ava" aria-hidden="true"></span>'
      + '<span class="lbw__main"><span class="lbw__row"><b class="lbw__id"></b><span class="tag"></span></span><span class="lbw__buyer"></span>'
      + '<button class="lbw__sum" type="button" aria-expanded="false"><span class="lbw__sum-t"></span>' + CHEV + '</button></span>'
      + '<span class="lbw__meta"><span class="lbw__who"></span><span class="lbw__when"></span></span>'
      + '<div class="lbw__goods" hidden><ul class="lbw__gl"></ul></div>';
    return li;
  }
  // Text only, through textContent: a buyer's name is typed by a stranger. A card whose
  // item, column and minute are what it already shows is left alone.
  function fill(li, item, where, now) {
    var age = where === 'todo' ? ago(item.assignedAt, now) : '';
    li._item = item;
    li._age = age;
    var sig = where + '|' + age + '|' + JSON.stringify(item);
    if (li._sig === sig) return;
    li._sig = sig;
    li.dataset.key = item.key;
    li.style.setProperty('--pk', hue(item.to || ''));
    li.classList.toggle('is-done', where === 'done');
    li.querySelector('.lbw__ava').textContent = (item.packer || '?').trim().charAt(0).toUpperCase();
    li.querySelector('.lbw__id').textContent = (item.channel === 'shopify' && String(item.id).charAt(0) !== '#' ? '#' : '') + item.id;
    var tag = li.querySelector('.tag');
    tag.textContent = item.tag.label;
    tag.style.setProperty('--accent', item.tag.accent);
    li.querySelector('.lbw__buyer').textContent = item.buyer || 'no name';
    li.querySelector('.lbw__who').textContent = item.packer || '-';
    fillGoods(li, item);
    var when = li.querySelector('.lbw__when');
    if (where === 'done') {
      when.innerHTML = CHECK;
      when.appendChild(document.createTextNode((item.marked ? 'marked ' : 'printed ') + clock(item.printedAt)));
      when.removeAttribute('data-age');
      li.title = (item.marked ? 'Marked as printed' : 'Printed') + (item.printedBy ? ' by ' + item.printedBy : '')
        + ' · assigned ' + clock(item.assignedAt) + (item.by ? ' by ' + item.by : '');
    } else {
      var waited = now - item.assignedAt;
      when.textContent = '';
      var clk = document.createElement('span');
      clk.className = 'lbw__clk';
      clk.textContent = clock(item.assignedAt) + ' · ';
      when.appendChild(clk);
      when.appendChild(document.createTextNode(ago(item.assignedAt, now) + (item.by ? ' · by ' + item.by : '')));
      if (waited >= 7200) when.setAttribute('data-age', 'bad');
      else if (waited >= 1800) when.setAttribute('data-age', 'warn');
      else when.removeAttribute('data-age');
      li.title = 'Assigned to ' + (item.packer || '-') + ' at ' + clock(item.assignedAt) + (item.by ? ' by ' + item.by : '');
    }
  }

  /*
   * What goes into the box, behind one tap: "2 produk · 3 barang". The names are the
   * catalogue's (src/label-board.js boardGoods), the same on every channel's card; a
   * bundle lists its parts underneath. Built from text nodes only. Redrawn only when the
   * goods changed, so a poll does not flicker an open list.
   */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function fillGoods(li, item) {
    var goods = item.goods || [];
    var btn = li.querySelector('.lbw__sum');
    var panel = li.querySelector('.lbw__goods');
    var units = goods.reduce(function (n, g) { return n + (Number(g.qty) || 0); }, 0);
    btn.hidden = !goods.length;
    li.querySelector('.lbw__sum-t').textContent = goods.length + ' products · ' + units + ' items';
    panel.id = 'lbw-g-' + item.key;
    btn.setAttribute('aria-controls', panel.id);
    btn.setAttribute('aria-label', (opened[item.key] ? 'Hide' : 'View') + ' parcel contents ' + item.id + ': ' + goods.length + ' products, ' + units + ' items');
    var sig = JSON.stringify(goods);
    if (li._goods !== sig) {
      li._goods = sig;
      var list = panel.querySelector('.lbw__gl');
      list.textContent = '';
      goods.forEach(function (g) {
        var row = el('li', 'lbw__g');
        if (g.img) {
          var img = el('img', 'lbw__gimg');
          img.alt = ''; img.width = 30; img.height = 30; img.loading = 'lazy'; img.decoding = 'async'; img.src = g.img;
          row.appendChild(img);
        } else row.appendChild(el('span', 'lbw__gimg'));
        var name = el('span', 'lbw__gn');
        name.appendChild(el('b', '', g.name));
        if (g.variant || g.gift) name.appendChild(el('small', '', (g.gift ? 'Gift' : '') + (g.gift && g.variant ? ' · ' : '') + (g.variant || '')));
        row.appendChild(name);
        row.appendChild(el('span', 'lbw__gq', '×' + g.qty));
        if (g.parts && g.parts.length) {
          var parts = el('ul', 'lbw__gp');
          g.parts.forEach(function (p) {
            var part = el('li');
            part.appendChild(el('span', '', p.name + (p.variant ? ' · ' + p.variant : '')));
            part.appendChild(el('span', '', '×' + p.qty));
            parts.appendChild(part);
          });
          row.appendChild(parts);
        }
        list.appendChild(row);
      });
    }
    showGoods(li, !!opened[item.key] && goods.length > 0, false);
  }
  function showGoods(li, on, animate) {
    var btn = li.querySelector('.lbw__sum');
    var panel = li.querySelector('.lbw__goods');
    btn.setAttribute('aria-expanded', on ? 'true' : 'false');
    if (panel.hidden === !on) return;
    panel.hidden = !on;
    if (on && animate && !reduced()) {
      panel.animate([{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: EXPO });
    }
  }

  // Played through the Web Animations API: restarting a CSS animation needs a forced
  // reflow, and this runs in the middle of a redraw.
  function bump(el, value) {
    if (el.textContent === String(value)) return;
    el.textContent = String(value);
    if (reduced()) return;
    el.animate([{ transform: 'scale(1)' }, { offset: 0.4, transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 300, easing: EXPO });
  }

  // Where a card sits on the dialog, clamped to its column's visible window so a card
  // landing below the fold flies to the column's edge rather than off the dialog.
  var shown = function (el) { return !!(el && el.getClientRects().length); };
  function boxOf(el, list) {
    var r = el.getBoundingClientRect();
    var d = dialog.getBoundingClientRect();
    var top = r.top;
    if (list) {
      var lr = list.getBoundingClientRect();
      top = Math.min(Math.max(top, lr.top), lr.bottom - r.height);
    }
    return { left: r.left - d.left, top: top - d.top, width: r.width, height: r.height };
  }

  // The carry: one parcel from "Belum dicetak" to "Sudah dicetak".
  function carry(ghost, from, li, delay) {
    // On a phone with the waiting tab open the printed list is hidden: the card flies
    // into its tab and shrinks away there, and the tab's count is what changes.
    var intoTab = !shown(li);
    var tab = dialog.querySelector('.lbw__tab[data-tab="done"]');
    var to = intoTab && shown(tab) ? (function () {
      var t = boxOf(tab);
      var w = from.width * 0.32;
      var h = from.height * 0.32;
      return { left: t.left + t.width / 2 - w / 2, top: t.top + t.height / 2 - h / 2, width: w, height: h };
    })() : boxOf(li, lists.done);
    ghost.classList.add('lbw__ghost');
    ghost.style.left = from.left + 'px';
    ghost.style.top = from.top + 'px';
    ghost.style.width = from.width + 'px';
    ghost.style.height = from.height + 'px';
    fly.appendChild(ghost);
    li.style.opacity = '0';
    var dx = to.left - from.left;
    var dy = to.top - from.top;
    var sx = to.width / from.width;
    ghost.style.transformOrigin = '0 0';
    var lift = Math.min(28, 10 + Math.abs(dx) * 0.03);
    var move = ghost.animate([
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      { offset: 0.38, transform: 'translate(' + dx * 0.5 + 'px,' + (dy * 0.5 - lift) + 'px) scale(' + (1.04 * sx) + ')', opacity: 1 },
      { offset: 0.82, transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ')', opacity: 1 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + sx + ')', opacity: 0 }
    ], { duration: 760, delay: delay, easing: EXPO, fill: 'both' });
    // The real card fades in under the ghost as it settles, so the swap from the pending
    // look to the printed one reads as the card changing, not two cards.
    if (!intoTab) li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, delay: delay + 520, easing: 'ease-out', fill: 'backwards' });
    var done = function () {
      ghost.remove();
      if (intoTab) { li.style.opacity = ''; return; }
      li.style.opacity = '';
      li.classList.remove('is-landed'); void li.offsetWidth; li.classList.add('is-landed');
      setTimeout(function () { li.classList.remove('is-landed'); }, 1500);
    };
    move.finished ? move.finished.then(done, done) : (move.onfinish = done);
  }

  function leave(li, from) {
    if (!from || !from.width) return;
    var ghost = li.cloneNode(true);
    ghost.classList.add('lbw__ghost');
    ghost.style.cssText += ';left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.width + 'px;height:' + from.height + 'px;box-shadow:none';
    fly.appendChild(ghost);
    var a = ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-6px) scale(.97)' }], { duration: 200, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' });
    var gone = function () { ghost.remove(); };
    a.finished ? a.finished.then(gone, gone) : (a.onfinish = gone);
  }

  // "12 mnt" becomes "13 mnt" on its own, between snapshots that are otherwise equal.
  function ages(now) {
    Object.keys(nodes).forEach(function (key) {
      var li = nodes[key];
      if (side[key] === 'todo' && li._item && ago(li._item.assignedAt, now) !== li._age) fill(li, li._item, 'todo', now);
    });
  }

  function draw(data) {
    last = data;
    var now = data.at;
    var picked = {};
    days.forEach(function (n) { picked[dayOf(now - n * 86400)] = true; });
    var mine = function (it) { return !filter || it.to === filter; };
    var want = {
      todo: data.pending.filter(function (it) { return mine(it) && picked[dayOf(it.assignedAt)]; }),
      done: data.printed.filter(function (it) { return mine(it) && picked[dayOf(it.printedAt)]; })
    };
    // Waiting parcels handed out on another day stay counted, so a day filter never
    // hides work that is still to be done.
    var elsewhere = data.pending.filter(function (it) { return mine(it) && !picked[dayOf(it.assignedAt)]; });
    Array.prototype.forEach.call(dialog.querySelectorAll('.lbw__day input'), function (box) {
      box.parentNode.querySelector('small').textContent = shortDate(now - Number(box.value) * 86400);
    });
    var nextDay = [0, 1, 2].filter(function (n) { return days.indexOf(n) < 0; })[0];
    more.hidden = elsewhere.length === 0;
    more.textContent = elsewhere.length + ' tasks from other days not printed yet'
      + (nextDay !== undefined ? ' · tick ' + DAY_WORDS[nextDay] : '');
    var words = days.slice().sort().map(function (n) { return DAY_WORDS[n]; }).join(' & ');
    empties.todo.querySelector('[data-empty]').textContent = 'No tasks ' + words + ' waiting to be printed.';
    empties.done.querySelector('[data-empty]').textContent = 'No task labels printed ' + words + ' yet.';
    var still = !reduced();
    var animate = still && !fresh;

    // FIRST: where everything is before the lists change. Measured only when something
    // is going to move: a first draw, a filter change or reduced motion reads no layout.
    var had = {};
    var before = {};
    var ghosts = {};
    Object.keys(nodes).forEach(function (key) { had[key] = true; });
    if (animate) Object.keys(nodes).forEach(function (key) { before[key] = boxOf(nodes[key]); });
    var moving = [];
    var from = {};
    want.done.forEach(function (it) {
      if (side[it.key] === 'todo' && nodes[it.key]) {
        moving.push(it);
        // Cloned now, while it still wears the pending look.
        // A card that was not on screen (the other tab) has nowhere to fly from.
        if (animate && shown(nodes[it.key])) {
          from[it.key] = boxOf(nodes[it.key], lists.todo);
          ghosts[it.key] = nodes[it.key].cloneNode(true);
        }
      }
    });

    // The lists, rebuilt by key so a card that stays is the same element - and left
    // where it is when it is already in its place, so a quiet poll moves no node.
    var next = {};
    ['todo', 'done'].forEach(function (s) {
      var list = lists[s];
      want[s].forEach(function (it, i) {
        var li = nodes[it.key] || make();
        fill(li, it, s, now);
        var here = list.children[i];
        if (here !== li) list.insertBefore(li, here || null);
        next[it.key] = s;
        nodes[it.key] = li;
      });
      empties[s].hidden = want[s].length > 0;
    });
    Object.keys(nodes).forEach(function (key) {
      if (next[key]) return;
      if (animate) leave(nodes[key], before[key]);
      nodes[key].remove();
      delete nodes[key];
    });

    // LAST, INVERT, PLAY. Every read first, then every animation: a read after an
    // animation has started forces the browser to recompute style once per card.
    var view = animate ? { todo: boxOf(lists.todo), done: boxOf(lists.done) } : null;
    var inView = function (b, s) { return b && b.width && view[s] && b.top < view[s].top + view[s].height && b.top + b.height > view[s].top; };
    var slides = [];
    var arrivals = [];
    Object.keys(next).forEach(function (key) {
      var li = nodes[key];
      if (!had[key]) {
        // Only the first few arrivals animate; the rest are below the fold anyway, and a
        // hundred simultaneous animations is what stutters a weak laptop on open.
        if (still && arrivals.length < 12) arrivals.push(li);
        return;
      }
      if (!animate) return;
      if (side[key] === 'todo' && next[key] === 'done') return; // carried below
      if (!before[key] || !before[key].width || !shown(li)) return;
      var after = boxOf(li);
      if (!inView(before[key], side[key]) && !inView(after, next[key])) return;
      var dy = before[key].top - after.top;
      if (Math.abs(dy) >= 1) slides.push([li, dy]);
    });
    ['todo', 'done'].forEach(function (s) {
      bump(counts[s], want[s].length);
      bump(tabCounts[s], want[s].length);
    });
    arrivals.forEach(function (li, i) {
      li.animate([{ opacity: 0, transform: 'translateY(10px) scale(.98)' }, { opacity: 1, transform: 'none' }],
        { duration: 420, delay: Math.min(i, 8) * 45, easing: EXPO, fill: 'backwards' });
    });
    slides.forEach(function (m) {
      m[0].animate([{ transform: 'translateY(' + m[1] + 'px)' }, { transform: 'none' }], { duration: 380, easing: EXPO });
    });
    moving.forEach(function (it, i) {
      if (animate && ghosts[it.key]) carry(ghosts[it.key], from[it.key], nodes[it.key], i * 90);
      else if (still) { var li = nodes[it.key]; li.classList.add('is-landed'); setTimeout(function () { li.classList.remove('is-landed'); }, 1500); }
    });
    if (moving.length && !fresh) {
      say.textContent = moving.map(function (it) { return it.id + ' printed by ' + (it.packer || 'packer'); }).join('. ');
    }
    side = next;
    fresh = false;
  }

  function status(ok, at) {
    live.setAttribute('data-state', ok ? 'on' : 'off');
    statusText.textContent = ok
      ? 'Live · updated ' + fmtSec.format(new Date(at * 1000))
      : 'Connection lost · retrying';
  }

  function tick() {
    clearTimeout(timer);
    if (!dialog.open || document.hidden || busy) return;
    busy = true;
    fetch(location.pathname + '?view=labels&board=1', { credentials: 'same-origin', cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.text(); })
      .then(function (text) {
        var data = JSON.parse(text);
        status(true, data.at);
        // Most polls change nothing but the clock. The snapshot without its "at" says
        // whether anything else moved; when nothing did, only the waiting times that
        // read differently now are rewritten, and the lists are not touched.
        var sig = text.replace(/^\\{"at":\\d+/, '');
        if (last && sig === lastSig) { last.at = data.at; ages(data.at); return; }
        lastSig = sig;
        draw(data);
      })
      .catch(function () { status(false); })
      .then(function () { busy = false; if (dialog.open) timer = setTimeout(tick, POLL_MS); });
  }

  opener.addEventListener('click', function () {
    fresh = true;
    dialog.showModal();
    if (last) draw(last);
    tick();
  });
  document.getElementById('lbw-x').addEventListener('click', function () { dialog.close(); });
  dialog.addEventListener('click', function (e) {
    if (e.target === dialog) { dialog.close(); return; }
    var btn = e.target.closest && e.target.closest('.lbw__sum');
    if (!btn) return;
    var li = btn.closest('.lbw__card');
    var key = li && li.dataset.key;
    if (!key) return;
    if (opened[key]) delete opened[key]; else opened[key] = true;
    showGoods(li, !!opened[key], true);
    var label = btn.getAttribute('aria-label') || '';
    btn.setAttribute('aria-label', label.replace(/^(View|Hide)/, opened[key] ? 'Hide' : 'View'));
  });
  dialog.addEventListener('close', function () { clearTimeout(timer); });
  document.addEventListener('visibilitychange', function () { if (!document.hidden && dialog.open) tick(); });
  var dayBoxes = dialog.querySelectorAll('.lbw__day input');
  function readDays() {
    days = Array.prototype.filter.call(dayBoxes, function (b) { return b.checked; }).map(function (b) { return Number(b.value); });
    fresh = true;
    if (last) draw(last);
  }
  Array.prototype.forEach.call(dayBoxes, function (box) {
    box.addEventListener('change', function () {
      // At least one day stays ticked: an empty board would read as "nothing to do".
      if (!Array.prototype.some.call(dayBoxes, function (b) { return b.checked; })) { box.checked = true; return; }
      readDays();
    });
  });
  // The note under the waiting list ticks the next day, where the other work is.
  more.addEventListener('click', function () {
    var box = Array.prototype.filter.call(dayBoxes, function (b) { return !b.checked; })[0];
    if (box) { box.checked = true; readDays(); }
  });
  Array.prototype.forEach.call(tabs, function (tab) {
    tab.addEventListener('click', function () {
      cols.setAttribute('data-tab', tab.dataset.tab);
      Array.prototype.forEach.call(tabs, function (t) {
        var on = t === tab;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    });
  });
  Array.prototype.forEach.call(dialog.querySelectorAll('.lbw__chips .chip'), function (chip) {
    chip.addEventListener('click', function () {
      filter = chip.dataset.pk || '';
      Array.prototype.forEach.call(dialog.querySelectorAll('.lbw__chips .chip'), function (c) {
        var on = c === chip;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      fresh = true;
      if (last) draw(last);
    });
  });
})();`;
  return { button, dialog, style, script };
}

/**
 * The stock check before a bulk hand-out or print.
 *
 * Every ticked row says what it takes off the shelf (data-need) and what is in it, in
 * catalogue names. Before Tugaskan or Cetak, the selection is added up per shelf item and
 * held against "di rak" less what parcels already handed out hold (read fresh from the
 * shelf pulse). Enough for all of it: the action goes ahead as before. Not enough: a
 * dialog lists the items that run short and the parcels that need them, and the person
 * picks which go ahead - the meter says live whether the pick fits, and the button stays
 * off until it does. The rest are unticked and stay on the list. The server holds the
 * same line (src/shelf-gate.js), so a page that is out of date still prints nothing short.
 */
export function stockCheckKit() {
  const dialog = `<dialog class="stk" id="stk" aria-labelledby="stk-h" aria-describedby="stk-sub">
    <div class="stk__head">
      <span class="stk__ico" aria-hidden="true">${svg('warn')}</span>
      <div class="stk__ht"><h2 id="stk-h">Not enough stock on the shelf</h2><p id="stk-sub"></p></div>
      <button class="stk__x" type="button" id="stk-x" aria-label="Cancel">${svg('x')}</button>
    </div>
    <div class="stk__items" id="stk-items"></div>
    <div class="stk__lh"><span>Orders</span><button class="stk__all" type="button" id="stk-none">Clear</button></div>
    <ul class="stk__list" id="stk-list"></ul>
    <p class="stk__rest" id="stk-rest" hidden></p>
    <div class="stk__foot">
      <span class="stk__hint" id="stk-hint" role="status"></span>
      <button class="chip" type="button" id="stk-no">Cancel</button>
      <button class="cta" type="button" id="stk-go"></button>
    </div>
  </dialog>`;
  const style = `
.stk{width:min(34rem,calc(100vw - 2rem)); max-height:min(42rem,calc(100dvh - 2rem)); padding:0; border:1px solid var(--glass-line); border-radius:20px;
  background:var(--panel); color:inherit; box-shadow:0 32px 80px -32px rgba(0,0,0,.7); overflow:hidden}
.stk[open]{display:flex; flex-direction:column; animation:stkIn .28s cubic-bezier(.16,1,.3,1)}
.stk::backdrop{background:rgba(6,12,9,.5); backdrop-filter:blur(4px)}
.stk__head{display:flex; align-items:flex-start; gap:.75rem; padding:1.35rem 1.35rem 1rem}
.stk__ico{flex:none; color:var(--warn); padding-top:.1rem}
.stk__ico .ico{width:20px; height:20px}
.stk__ht{flex:1; min-width:0}
.stk__ht h2{margin:0; font-size:1rem; font-weight:650; letter-spacing:-.01em}
.stk__ht p{margin:.25rem 0 0; font-size:.8rem; line-height:1.5; color:var(--muted)}
.stk__x{flex:none; width:32px; height:32px; margin:-.3rem -.4rem 0 0; display:grid; place-items:center; border-radius:10px; border:0; background:transparent; color:var(--dim); cursor:pointer}
.stk__x:hover{color:var(--fg); background:color-mix(in srgb,var(--fg) 6%,transparent)}
.stk__x .ico{width:16px; height:16px}
.stk__items{display:flex; flex-direction:column; gap:.9rem; padding:.2rem 1.35rem 1.1rem}
.stk__it{--c:var(--bad); display:grid; grid-template-columns:minmax(0,1fr) auto; gap:.15rem 1rem; align-items:baseline}
.stk__it.is-ok{--c:var(--good)}
.stk__itn{min-width:0}
.stk__itn b{display:block; font-size:.86rem; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.stk__itn span{display:block; font-size:.72rem; color:var(--dim); margin-top:.15rem}
.stk__itv{font-family:"Fira Code",ui-monospace,monospace; font-size:.8rem; font-variant-numeric:tabular-nums; white-space:nowrap; color:var(--dim)}
.stk__itv b{font-size:1rem; font-weight:600; color:var(--c); transition:color .2s}
.stk__bar{grid-column:1/-1; height:4px; margin-top:.45rem; border-radius:99px; background:color-mix(in srgb,var(--fg) 8%,transparent); overflow:hidden}
.stk__bar i{display:block; height:100%; width:0; border-radius:inherit; background:var(--c); transition:width .3s cubic-bezier(.16,1,.3,1), background-color .2s}
.stk__lh{display:flex; align-items:center; justify-content:space-between; padding:.75rem 1.35rem .35rem; border-top:1px solid var(--glass-line);
  font-size:.68rem; letter-spacing:.07em; text-transform:uppercase; color:var(--dim)}
.stk__all{border:0; background:none; color:var(--muted); font:inherit; font-size:.74rem; letter-spacing:0; text-transform:none; cursor:pointer; padding:.35rem 0}
.stk__all:hover{color:var(--fg)}
.stk__list{list-style:none; margin:0; padding:0 1.35rem; overflow:auto; flex:1; min-height:0}
.stk__o + .stk__o{border-top:1px solid color-mix(in srgb,var(--glass-line) 70%,transparent)}
.stk__o label{display:grid; grid-template-columns:auto minmax(0,1fr); gap:.2rem .8rem; align-items:start; padding:.7rem 0; cursor:pointer}
.stk__o input{width:17px; height:17px; margin:.1rem 0 0; accent-color:var(--brand); grid-row:span 2; cursor:pointer}
.stk__o input:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.stk__ot{display:flex; align-items:baseline; gap:.5rem; min-width:0; transition:opacity .15s}
.stk__ot b{font-family:"Fira Code",ui-monospace,monospace; font-size:.8rem; font-weight:600; white-space:nowrap}
.stk__ot span{font-size:.78rem; color:var(--muted); overflow:hidden; text-overflow:ellipsis; white-space:nowrap}
.stk__og{font-size:.74rem; line-height:1.5; color:var(--dim); transition:opacity .15s}
.stk__og em{font-style:normal; color:var(--warn)}
.stk__o:not(.is-on) .stk__ot,.stk__o:not(.is-on) .stk__og{opacity:.5}
.stk__rest{margin:0; padding:.6rem 1.35rem 0; font-size:.74rem; color:var(--dim)}
.stk__rest[hidden]{display:none}
.stk__foot{display:flex; align-items:center; gap:.6rem; padding:1rem 1.35rem 1.25rem}
.stk__hint{flex:1; min-width:0; font-size:.74rem; color:var(--bad)}
.stk__hint.is-ok{color:var(--dim)}
.stk__foot .cta[disabled]{opacity:.4; cursor:not-allowed; box-shadow:none}
@keyframes stkIn{from{opacity:0; transform:translateY(8px)}}
@media (max-width:640px){
  .stk{width:100vw; max-width:100vw; height:100dvh; max-height:100dvh; border-radius:0; border:0}
  .stk__head{padding:calc(1.1rem + env(safe-area-inset-top)) 1rem .9rem}
  .stk__items,.stk__list,.stk__lh,.stk__rest{padding-left:1rem; padding-right:1rem}
  .stk__foot{flex-wrap:wrap; padding:.9rem 1rem calc(1rem + env(safe-area-inset-bottom))}
  .stk__hint{flex-basis:100%}
  .stk__foot .chip,.stk__foot .cta{flex:1; min-height:44px; justify-content:center}
  .stk__o label{padding:.8rem 0}
}
@media (prefers-reduced-motion:reduce){ .stk[open]{animation:none} .stk__bar i{transition:none} }
`;
  const script = `
(function () {
  var form = document.getElementById('lbform');
  var dlg = document.getElementById('stk');
  if (!form || !dlg || typeof dlg.showModal !== 'function') return;
  var $ = function (id) { return document.getElementById(id); };
  var itemsEl = $('stk-items'), listEl = $('stk-list'), restEl = $('stk-rest'), subEl = $('stk-sub'), hint = $('stk-hint'), goBtn = $('stk-go');
  var answer = null;
  function parse(v, d) { try { return JSON.parse(v || ''); } catch (e) { return d; } }
  function node(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function finish(result) { var a = answer; answer = null; if (dlg.open) dlg.close(); if (a) a(result); }
  function pulse() {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 4000);
    return fetch(location.pathname + '?view=labels&shelf=1', { credentials: 'same-origin', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; })
      .then(function (v) { clearTimeout(t); return v; });
  }

  /*
   * mode 'assign' | 'print'; who: the packer's name for a hand-out. Resolves {ok, asked}:
   * ok false when the person cancelled; asked when the dialog showed - it named the count
   * and the packer, so it stands for the usual question.
   */
  window.treelogyStockCheck = function (mode, who) {
    var picks = Array.prototype.filter.call(form.querySelectorAll('.pick'), function (p) {
      return p.checked && !p.disabled && (mode === 'assign' || !p.hasAttribute('data-held'));
    });
    var needing = picks.filter(function (p) { return p.hasAttribute('data-need'); });
    if (!needing.length) return Promise.resolve({ ok: true });
    return pulse().then(function (s) {
      // No answer from the shelf: the server holds the line on its own.
      if (!s || !s.items) return { ok: true };
      var held = s.held || null, names = s.names || {};
      var free = {}, mine = {}, total = {};
      Object.keys(s.items).forEach(function (c) { free[c] = s.items[c].q - ((held && held[c]) || 0); });
      needing.forEach(function (p) {
        p._need = parse(p.getAttribute('data-need'), {});
        Object.keys(p._need).forEach(function (c) {
          total[c] = (total[c] || 0) + p._need[c];
          // A ticked parcel already handed out is counted in what is held; it is the one
          // being handed out again (or printed by its own packer), so it does not hold
          // against itself.
          if (held && p.hasAttribute('data-assigned') && c in free) { free[c] += p._need[c]; mine[c] = (mine[c] || 0) + p._need[c]; }
        });
      });
      var over = Object.keys(total).filter(function (c) { return c in free && total[c] > free[c]; });
      if (!over.length) return { ok: true };
      return new Promise(function (resolve) { answer = resolve; show(mode, who, picks, needing, free, over, s, held, mine, names); });
    });
  };

  function show(mode, who, picks, needing, free, over, s, held, mine, names) {
    var affected = needing.filter(function (p) { return over.some(function (c) { return p._need[c]; }); });
    var rest = picks.length - affected.length;
    var nameOf = function (c) { return names[c] || (s.items[c] && s.items[c].n) || c; };
    subEl.textContent = 'Choose which ones go ahead ' + (mode === 'assign' ? 'to be assigned to ' + (who || 'packer') : 'to print')
      + '. Unticked ones stay in the list.';

    // The first ones down the page that fit, as a starting point the person can change.
    var left = {};
    Object.keys(free).forEach(function (c) { left[c] = free[c]; });
    var chosen = affected.map(function (p) {
      var fits = Object.keys(p._need).every(function (c) { return !(c in left) || p._need[c] <= left[c]; });
      if (fits) Object.keys(p._need).forEach(function (c) { if (c in left) left[c] -= p._need[c]; });
      return fits;
    });

    itemsEl.textContent = '';
    var meters = over.map(function (c) {
      var it = node('div', 'stk__it');
      var name = node('div', 'stk__itn');
      name.appendChild(node('b', '', nameOf(c)));
      var others = held ? Math.max(0, (held[c] || 0) - (mine[c] || 0)) : 0;
      name.appendChild(node('span', '', 'On the shelf ' + Math.max(0, s.items[c].q) + (others ? ' · ' + others + ' already taken by other tasks' : '')));
      it.appendChild(name);
      var val = node('div', 'stk__itv');
      var pick = node('b', '', '0');
      val.appendChild(pick);
      val.appendChild(document.createTextNode(' / ' + Math.max(0, free[c])));
      it.appendChild(val);
      var bar = node('div', 'stk__bar');
      var fill = node('i');
      bar.appendChild(fill);
      it.appendChild(bar);
      itemsEl.appendChild(it);
      return { code: c, el: it, pick: pick, fill: fill };
    });

    listEl.textContent = '';
    var boxes = affected.map(function (p, i) {
      var li = node('li', 'stk__o');
      var label = node('label');
      var box = node('input');
      box.type = 'checkbox';
      box.checked = chosen[i];
      label.appendChild(box);
      var top = node('span', 'stk__ot');
      var id = p.value.slice(p.value.indexOf(':') + 1);
      top.appendChild(node('b', '', id));
      top.appendChild(node('span', '', p.getAttribute('data-buyer') || ''));
      label.appendChild(top);
      // One quiet line of what is in the box; the item that runs short stands out in it.
      var goods = node('span', 'stk__og');
      var shortNames = over.filter(function (c) { return p._need[c]; }).map(nameOf);
      var seen = [];
      parse(p.getAttribute('data-goods'), []).forEach(function (g, i) {
        if (i) goods.appendChild(document.createTextNode(' · '));
        var hit = shortNames.indexOf(g.n) >= 0;
        if (hit) seen.push(g.n);
        goods.appendChild(node(hit ? 'em' : 'span', '', g.n + ' ×' + g.q));
      });
      over.forEach(function (c) {
        if (!p._need[c] || seen.indexOf(nameOf(c)) >= 0) return;
        if (goods.childNodes.length) goods.appendChild(document.createTextNode(' · '));
        goods.appendChild(node('em', '', nameOf(c) + ' ×' + p._need[c]));
      });
      label.appendChild(goods);
      box.setAttribute('aria-label', id + ' go ahead');
      li.appendChild(label);
      listEl.appendChild(li);
      box.addEventListener('change', recount);
      return { pick: p, box: box, li: li };
    });
    restEl.hidden = !rest;
    restEl.textContent = '+ ' + rest + ' other orders have enough stock and go ahead.';

    function recount() {
      var sum = {};
      boxes.forEach(function (b) {
        b.li.classList.toggle('is-on', b.box.checked);
        if (b.box.checked) Object.keys(b.pick._need).forEach(function (c) { sum[c] = (sum[c] || 0) + b.pick._need[c]; });
      });
      var bad = [];
      meters.forEach(function (m) {
        var n = sum[m.code] || 0, cap = Math.max(0, free[m.code]);
        m.pick.textContent = String(n);
        var ok = n <= cap;
        m.el.classList.toggle('is-ok', ok);
        m.fill.style.width = (cap ? Math.min(100, n / cap * 100) : (n ? 100 : 0)) + '%';
        if (!ok) bad.push(nameOf(m.code) + ' over by ' + (n - cap));
      });
      var count = rest + boxes.filter(function (b) { return b.box.checked; }).length;
      goBtn.textContent = mode === 'assign' ? 'Assign ' + count + ' orders to ' + (who || 'packer') : 'Print ' + count + ' labels';
      goBtn.disabled = bad.length > 0 || count === 0;
      hint.classList.toggle('is-ok', !bad.length && count > 0);
      hint.textContent = bad.length ? 'Reduce: ' + bad.join(', ') : (count ? 'Enough stock' : 'Nothing selected yet');
    }
    recount();
    goBtn.onclick = function () {
      // Unticked on the page too, each with its change, so the counts and buttons follow.
      boxes.forEach(function (b) {
        if (b.box.checked) return;
        b.pick.checked = false;
        b.pick.dispatchEvent(new Event('change', { bubbles: true }));
      });
      finish({ ok: true, asked: true });
    };
    $('stk-none').onclick = function () { boxes.forEach(function (b) { b.box.checked = false; }); recount(); };
    dlg.showModal();
    (boxes.length ? boxes[0].box : goBtn).focus();
  }
  $('stk-no').addEventListener('click', function () { finish({ ok: false }); });
  $('stk-x').addEventListener('click', function () { finish({ ok: false }); });
  dlg.addEventListener('click', function (e) { if (e.target === dlg) finish({ ok: false }); });
  dlg.addEventListener('close', function () { if (answer) finish({ ok: false }); });
})();
`;
  return { dialog, style, script };
}

export function renderLabels({ orders, range, errors, shopeeShop, generatedAt, csrf, flash, sizes, defaultSize, showReprints = false, onlyChanged = false, directPrinter = null, bench = null, assignments = null, packers = [], packerFilter = '', packerCounts = null, isPacker = false, packerDone = [], images = {}, shelf = null, shelfTurn = null, printed = {}, arranged = {}, people = {}, reprintFilter = {}, now = Math.floor(Date.now() / 1000), user = null, readAt = null, settleFailed = false }) {
  // The list shows only what actually needs printing today, so everything on screen is
  // ticked and everything ticked will print. Reprints of parcels the courier already
  // took are a deliberate detour, not clutter in the daily view.
  const assessed = orders.map((o) => ({ order: o, readiness: labelReadiness(o, printed, arranged), assigned: assignmentFor(assignments, o) }));
  /*
   * Which "Cetak langsung" this page gets: the bench agent, when it is actually there
   * (seen within the week). The phone's own Bluetooth printer is the packer's road, on
   * the packer's page; on this page it is offered only to whoever still packs at the
   * bench with it (src/direct-print.js LABEL_PAGE_PANEL - Agas). Everybody else prints
   * to PDF or to the bench.
   */
  const phonePrinter = directPrinter && hasLabelPagePanel(user) ? directPrinter : null;
  const benchKnown = Boolean(bench?.online);
  const printPanel = benchKnown ? benchPanel(bench, { escape }) : (phonePrinter ? directPrintPanel(phonePrinter, { escape }) : '');
  const printScript = benchKnown ? benchScript() : (phonePrinter ? directPrintScript(phonePrinter) : '');

  const counts = { needsPrint: 0, waiting: 0, arrange: 0, reprint: 0, changed: 0 };
  for (const { readiness } of assessed) {
    if (counts[readiness.state] !== undefined) counts[readiness.state] += 1;
    if (readiness.changed) counts.changed += 1;
  }

  const wanted = showReprints ? ['needsPrint', 'reprint'] : ['needsPrint'];
  /*
   * A TikTok or Tokopedia parcel the courier has taken can no longer be printed - the
   * platform refuses the document after pickup. It used to be left off the reprint list
   * altogether, so searching for one printed on Tuesday answered "0 label", which reads as
   * "never printed". It is listed now, in the run that printed it, without a checkbox and
   * saying why. Only when our own ledger printed it: one printed in Seller Center has no
   * run to sit in and nothing to find.
   */
  /*
   * A label already on a parcel that no longer matches its order comes first.
   *
   * Name, phone, address or products moved after the sheet came out, so a parcel may
   * be sitting on the bench with the wrong address on it. That outranks a label nobody
   * has printed yet, and the filter for it appears only when there is something to show.
   */
  const printable = assessed
    .filter(({ order, readiness }) => wanted.includes(readiness.state)
      && (!readiness.unavailable || (showReprints && printedEntry(printed, order))))
    .filter(({ readiness }) => showReprints || !onlyChanged || readiness.changed)
    .map((row, index) => ({ row, index }))
    // A packer works down the pile in the order it was handed over: the longest-waiting
    // hand-out on top, a fresh one joins at the bottom.
    .sort((a, b) => (isPacker
      ? (Number(a.row.assigned?.at) || 0) - (Number(b.row.assigned?.at) || 0)
      : (showReprints ? 0 : Number(Boolean(b.row.readiness.changed)) - Number(Boolean(a.row.readiness.changed)))) || a.index - b.index)
    .map(({ row }) => row);
  // No cap: every printable row is on the page and starts ticked.
  const candidates = printable;

  let ticked = 0;

  const labelRow = ({ order: o, readiness, entry = null, assigned = null }, batchKey = null, out = false) => {
    // Everything printable starts ticked - except a run the filter left out, which is
    // only on the page so the search can reach it.
    const gone = Boolean(readiness.unavailable);
    const held = Boolean(assigned && !mayPrint(user, assigned, { printed: printedStill(entry) }));
    const short = showReprints ? [] : shortOnShelf(shelf, shelfTurn, o);
    const on = !gone && !out && !held && !short.length;
    if (on) ticked += 1;
    return labelRowHtml({ order: o, readiness, entry, assigned }, { batchKey, out, on, gone, viewer: user, short, stock: showReprints ? '' : stockData(shelf, o, assigned) });
  };

  /*
   * The reprint list is grouped by the run that printed it.
   *
   * Forty parcels printed in one click are one act, by one person, at one moment. Listed
   * flat they read as forty unrelated rows and the operator has to reconstruct the run
   * from timestamps - which is exactly the thing they are looking for when they open this
   * list at all: "the batch Vanya printed at eleven, print it again".
   *
   * The daily list is not grouped, because nothing there has been printed yet.
   */
  const personName = (email) => people[email] || String(email || '').split('@')[0] || 'unknown';

  /*
   * The filters stack on the grouping rather than replacing it.
   *
   * They narrow which runs are shown; inside a shown run nothing changes. That is only
   * coherent because a run is one moment and one operator, so a date and a person can
   * never keep half of one - which is what lets the two compose without a rule for what
   * happens when they disagree.
   *
   * The choices offered are the days and people that actually printed something, taken
   * from before the filter is applied, so narrowing never removes the option that would
   * widen it again.
   */
  const allBatches = showReprints ? printBatches(candidates, printed) : [];
  const filter = {
    from: reprintFilter.from || '',
    to: reprintFilter.to || '',
    by: reprintFilter.by || '',
  };
  const filtering = Boolean(filter.from || filter.to || filter.by);
  const shownBatches = showReprints ? filterPrintBatches(allBatches, filter) : [];
  const printers = printersIn(allBatches);
  const printDays = printDaysIn(allBatches);
  const shownLabels = shownBatches.reduce((n, b) => n + b.rows.length, 0);

  // A print has no platform behind it, so it is stamped on the clock of the bench it came
  // off - Bali, the same clock a typed-in sale is entered on. Named on screen, because a
  // time sitting next to other times in other zones has to say whose it is.
  const printZone = printZoneLabel();
  /*
   * The runs the filter left out are still sent, hidden and disabled.
   *
   * An order ID is looked for because somebody is holding that parcel, and they rarely
   * know which day its label came off the printer. A search that only sees "kemarin"
   * answers "0 label" for a parcel printed the day before - which reads as "never
   * printed". So the search reaches every run; the filter only decides what shows when
   * nothing is being searched for.
   */
  const shownKeys = new Set(shownBatches.map((b) => b.key));
  const rows = showReprints
    ? allBatches.map((batch) => {
        const out = !shownKeys.has(batch.key);
        const when = batch.at ? `${dateTime(batch.at, BENCH_CHANNEL)} ${printZone}` : 'time not recorded';
        const who = batch.by ? escape(personName(batch.by)) : 'printer not recorded';
        // A checkbox on the heading, because reprinting one whole run is the reason this
        // list is open: "the batch Vanya printed at eleven, print it again".
        return `<tr class="grp" data-grp="${escape(batch.key)}"${out ? ' data-out="1" hidden' : ''}><td colspan="6">
          <label class="grp__sel">
            <input type="checkbox" class="grp__pick" data-batch="${escape(batch.key)}" checked
              aria-label="Select batch ${escape(when)} by ${who}">
            <span class="grp__t">${escape(when)}</span>
          </label>
          <span class="grp__by">${who}</span>
          <span class="grp__n grp__n--batch">${plural(batch.rows.length, 'label')}</span>${
            out ? ' <span class="dim">&middot; outside the filter</span>' : ''}
        </td></tr>${batch.rows.map((r) => labelRow(r, batch.key, out)).join('')}`;
      }).join('')
    // Wrapped: map's index and array would land in batchKey and out.
    : candidates.map((r) => labelRow(r)).join('');



  /*
   * Handing out: whoever may write picks a packer and hands them the ticked labels, or
   * takes the ticked ones back. The same form the print uses, so the ticks are the same.
   */
  const assignTools = !isPacker && can(user, 'assign') && packers.length ? `
            <label class="lb-assign">
              <span class="dr__lbl">Assign to</span>
              <select class="dr__in" name="packer" id="lb-packer">${packers.map((pk) => `<option value="${escape(pk.email)}">${escape(pk.name)}</option>`).join('')}</select>
            </label>
            <button class="chip" type="submit" formaction="/api/dashboard" formtarget="_self" name="action" value="label_assign">Assign</button>
            <button class="chip" type="submit" formaction="/api/dashboard" formtarget="_self" name="action" value="label_unassign">Release</button>` : '';
  const board = !isPacker && packers.length ? labelBoard({ packers }) : null;
  // Before a bulk hand-out or print: enough on the shelf for what is ticked?
  const stock = !isPacker && !showReprints && shelf ? stockCheckKit() : null;
  // Counted over the whole worklist (packerCounts, before any chip filtered it), so every
  // chip keeps its number whichever one is pressed. Without it - the page on its own -
  // the rows at hand are all there is to count.
  const waiting = assessed.filter((r) => r.readiness.state === 'needsPrint');
  const tally = packerCounts ?? {
    all: waiting.length,
    none: waiting.filter((r) => !r.assigned).length,
    by: waiting.reduce((m, r) => (r.assigned ? { ...m, [r.assigned.to]: (m[r.assigned.to] ?? 0) + 1 } : m), {}),
  };
  const packerChips = !isPacker && packers.length ? `<div class="filters lb-packers">
          <a class="chip${packerFilter ? '' : ' is-on'}" href="?view=labels">All &middot; ${tally.all}</a>
          <a class="chip${packerFilter === 'none' ? ' is-on' : ''}" href="?view=labels&amp;packer=none">Not assigned &middot; ${tally.none}</a>
          ${packers.map((pk) => `<a class="chip${packerFilter === pk.email ? ' is-on' : ''}" href="?view=labels&amp;packer=${escape(encodeURIComponent(pk.email))}">${escape(pk.name)} &middot; ${tally.by[pk.email] ?? 0}</a>`).join('')}
          <span class="grow"></span>${board.button}
        </div>` : '';

  // One label size from now on (A6, as the courier prints it): sent with every print, not asked.
  void sizes;

  // Its own GET form, above the print form rather than inside it: a form cannot be nested
  // in another, and filtering must never be one slip away from sending a print job.
  const dayHint = printDays.length > 0
    ? `${printDays[printDays.length - 1].day} to ${printDays[0].day}` : 'no prints yet';
  /*
   * One click for the two days anybody actually asks for.
   *
   * Reprinting is a same-day job: a parcel is repacked, a label smudges, the printer eats
   * a sheet. Typing two dates into a picker to say "today" is the kind of friction that
   * makes a filter go unused, so today and yesterday are a chip each.
   *
   * They carry the printer through, because the filters stack: narrowing to today must
   * not quietly widen the list back to everyone.
   */
  const presets = reprintPresets(now).map((preset) => {
    const on = filter.from === preset.from && filter.to === preset.to;
    const query = new URLSearchParams({ view: 'labels', reprint: '1', pfrom: preset.from, pto: preset.to });
    if (filter.by) query.set('pby', filter.by);
    return `<a class="chip${on ? ' is-on' : ''}" href="?${escape(query.toString())}">${escape(preset.label)}</a>`;
  }).join('');

  const reprintFilters = !showReprints ? '' : `
    <form class="filters rpf" method="get">
      <input type="hidden" name="view" value="labels">
      <input type="hidden" name="reprint" value="1">
      <span class="rpf__quick">${presets}${
        // Only when a printer is also chosen. With nothing else filtering, clearing the
        // dates and clearing the filter are the same act, and offering it twice makes
        // the operator wonder what the difference is.
        filter.by && (filter.from || filter.to)
          ? `<a class="chip" href="?view=labels&reprint=1&pby=${escape(encodeURIComponent(filter.by))}">All dates</a>`
          : ''}</span>
      <label class="dr__lbl" for="pfrom">Print date</label>
      <input class="dr__in" type="date" id="pfrom" name="pfrom" value="${escape(filter.from)}"
        min="${escape(printDays.length ? printDays[printDays.length - 1].day : '')}"
        max="${escape(printDays.length ? printDays[0].day : '')}" aria-label="Printed from date">
      <span class="rpf__to">&ndash;</span>
      <input class="dr__in" type="date" id="pto" name="pto" value="${escape(filter.to)}"
        min="${escape(printDays.length ? printDays[printDays.length - 1].day : '')}"
        max="${escape(printDays.length ? printDays[0].day : '')}" aria-label="Printed up to date">
      <label class="dr__lbl" for="pby">Printed by</label>
      <select class="dr__in" id="pby" name="pby">
        <option value="">All (${printers.reduce((n, p2) => n + p2.labels, 0)} labels)</option>
        ${printers.map((p2) => `<option value="${escape(p2.email)}"${p2.email === filter.by ? ' selected' : ''}>${
          escape(personName(p2.email))} (${p2.labels})</option>`).join('')}
      </select>
      <button class="chip" type="submit">Apply</button>
      ${filtering ? '<a class="chip" href="?view=labels&reprint=1">Clear filters</a>' : ''}
      <span class="grow"></span>
      <span class="rpf__n">${shownBatches.length} batch${shownBatches.length === 1 ? '' : 'es'} &middot; ${shownLabels} label${shownLabels === 1 ? '' : 's'}${
        filtering ? ` <span class="dim">of ${allBatches.length} batches</span>` : ''}</span>
    </form>
    <p class="rpf__hint">Prints are recorded ${escape(dayHint)} (${escape(printZone)} time). The date and printer filters stack on top of the grouping by batch.</p>`;

  /*
   * Finding one parcel in a hundred, without a round trip.
   *
   * Outside both forms on purpose: inside the GET filter form Enter would reload the
   * page, and inside the print form it would send a print job - which is the one
   * keystroke an operator looking for an order must never fire by accident.
   *
   * It filters as it is typed, and it takes the hidden rows out of the print with it:
   * pressing "Cetak" after a search prints what is on screen, not the hundred behind it.
   */
  // Always there, even over an empty list: the order being looked for is usually not one
  // the list holds.
  const search = `<div class="filters lbs">
        <label class="dr__lbl" for="lbq">Search order ID</label>
        <input class="dr__in lbs__in" type="search" id="lbq" autocomplete="off" spellcheck="false"
               placeholder="e.g. 11143 or 2609..." aria-label="Filter the list by order ID">
        <button class="chip" type="button" id="lbq-clear" hidden>Clear search</button>
        <span class="grow"></span>
        <span class="rpf__n" id="lbq-n" hidden></span>
      </div>`;
  const empty = showReprints ? shownBatches.length === 0 : candidates.length === 0;
  const searchBox = search;

  if (isPacker) {
    return shell({ user, csrf, title: 'Label', range, errors, shopeeShop, generatedAt, view: 'labels',
      hideRangeControls: true, scope: 'your tasks', readAt, settleFailed, flash, hideHead: true, kpis: '',
      body: packerBody({ rows: candidates, done: packerDone, bench, csrf, size: defaultSize, images, shelf, shelfTurn, printed }),
      script: PACKER_SCRIPT });
  }
  // The print log, as the Stok page offers its movement log: a Download in the page head.
  const logKit = can(user, 'orders') && user?.role !== 'packer'
    ? labelExportKit({ today: businessTodayForPage(now), first: businessTodayForPage(now), days: {}, daysUrl: '/api/export?dataset=labels&summary=1' })
    : null;
  return shell({ user,
    csrf,
    title: 'Print Labels',
    actions: logKit ? logKit.button : '',
    style: `${logKit ? logKit.style : ''}${board ? board.style : ''}${stock ? stock.style : ''}`,
    range, errors, shopeeShop, generatedAt,
    view: 'labels',
    hideRangeControls: true, scope: 'everything that needs printing',
    readAt, settleFailed,
    flash,
    kpis: `
      <div class="strip">
        ${counts.changed > 0 ? stat('Needs reprint', String(counts.changed), 'stop') : ''}
        ${stat('Needs printing', String(counts.needsPrint), counts.needsPrint > 0 ? 'ok' : '')}
        ${stat('Waiting for courier', String(counts.waiting), counts.waiting > 0 ? 'flag' : '')}
        ${stat('Arrange shipping', String(counts.arrange), counts.arrange > 0 ? 'flag' : '')}
        ${stat('Already underway', String(counts.reprint))}
      </div>`,
    body: `${reprintFilters}
        ${printPanel}
        ${!showReprints && (counts.changed > 0 || onlyChanged) ? `<div class="filters lb-changed">
          <a class="chip${onlyChanged ? '' : ' is-on'}" href="?view=labels">All</a>
          <a class="chip${onlyChanged ? ' is-on' : ''}" href="?view=labels&amp;changed=1">Data changed &middot; ${counts.changed}</a>
        </div>` : ''}
        ${packerChips}
        ${searchBox}
        ${empty ? `<div id="lb-empty"><p class="empty">${!showReprints
          ? (onlyChanged ? 'No labels need reprinting.' : packerFilter ? 'No labels in this pile.' : 'All labels are printed.')
          : filtering
            ? 'No print batches match this filter.'
            : 'No labels can be printed.'}</p>
         ${`<div class="apply">${filtering
           ? '<a class="chip" href="?view=labels&reprint=1">Clear filters</a>'
           : `<a class="chip" href="?view=labels&reprint=${showReprints ? '0' : '1'}">${
              showReprints ? 'Back to the daily list' : 'Show reprints'}</a>`}</div>`}</div>` : ''}
        <form method="post" action="/api/labels" target="_blank" id="lbform"${empty ? ' data-empty hidden' : ''}>
          <input type="hidden" name="csrf" value="${escape(csrf)}">
          ${`<div class="filters">
            <input type="hidden" name="size" value="${escape(defaultSize)}">${assignTools}
            <span class="grow"></span>
            <a class="chip" href="?view=labels&reprint=${showReprints ? '0' : '1'}">${
              showReprints ? 'Daily list' : 'Reprint'}</a>
            <button class="chip" type="button" id="pickall" aria-pressed="true">Clear all</button>
          </div>
          <div class="scroll"><table class="dense">
            <thead><tr>
              <th><input type="checkbox" id="head" checked aria-label="Select all"></th>
              ${showReprints ? '<th>Channel</th><th>Order</th>' : `<th>${multiFilter('ch')}</th>
              <th><span class="lbf__row">Order ${multiFilter('carrier')}${multiFilter('products')}${multiFilter('promo')}</span></th>`}<th>Buyer</th><th>Assigned</th><th>Label</th>
            </tr></thead>
            <tbody id="lb-rows">${rows}</tbody>
            <tbody id="lbq-more"></tbody>
          </table></div>`}
          <div class="apply">
            <button type="submit" id="go">Print <span id="n">${ticked}</span> labels</button>
            ${candidates.length > 0 && !showReprints
              ? `<button class="chip" type="submit" formaction="/api/dashboard" formtarget="_self"
                   name="action" value="label_printed"
                   data-confirm-text="Mark the ticked labels as printed, without printing?">Mark as printed</button>`
              : ''}
          </div>
          <input type="hidden" name="view" value="labels">
        </form>${logKit ? logKit.dialog : ''}${board ? board.dialog : ''}${stock ? stock.dialog : ''}`,
    script: `${logKit ? logKit.script : ''}${board ? board.script : ''}${stock ? stock.script : ''}${printScript}
(function () {
  var form = document.getElementById('lbform');
  var counter = document.getElementById('n');
  var head = document.getElementById('head');
  var toggle = document.getElementById('pickall');
  if (!form) return;
  // Read again whenever a search adds rows: the found ones print like any other.
  var picks = [];
  function refresh() { picks = Array.prototype.slice.call(form.querySelectorAll('.pick')); }
  refresh();

  // Only what a search has left on screen counts. A disabled row is not printed, so
  // counting it would promise a sheet that is not coming - nor is one handed to a packer.
  // A short row counts when ticked: the stock check below decides, with the person, which
  // of the ticked parcels the shelf can fill.
  function visible() { return picks.filter(function (p) { return !p.disabled && !p.hasAttribute('data-held'); }); }
  // What "Pilih semua" reaches: every row on screen, the handed-out and short ones too -
  // they are ticked for Tugaskan/Lepas, and the submit below keeps them out of a print.
  function tickable() { return picks.filter(function (p) { return !p.disabled; }); }

  /*
   * A parcel handed to a packer can be ticked - to hand it to someone else, or take it
   * back - but it never rides along with a print or a "sudah dicetak". Those two leave
   * it out of what they send; Tugaskan and Lepas send it as ticked.
   */
  /*
   * Handing out asks first, with the count and the name: picking the wrong packer in the
   * dropdown, or leaving a whole page ticked, is the mistake this catches. The count is
   * what will actually be sent - what is ticked, less what the shelf cannot fill.
   */
  // Taking back asks the same way: the row's own X names its order, the bulk Lepas counts.
  var assignAsked = false;
  function askFor(b) {
    var action = b.getAttribute('value');
    if (b.name === 'unassign') return 'Release ' + (b.getAttribute('data-ask') || 'this order') + '?';
    if (action === 'label_unassign') {
      var on = picks.filter(function (p) { return p.checked && !p.disabled; });
      if (!on.length) return '';
      var names = [];
      on.forEach(function (p) { var w = p.getAttribute('data-held'); if (w && names.indexOf(w) === -1) names.push(w); });
      return 'Release ' + on.length + ' orders from ' + (names.length === 1 ? names[0] : 'their packer') + '?';
    }
    if (action !== 'label_assign') return '';
    var n = picks.filter(function (p) { return p.checked && !p.disabled; }).length;
    // Nothing to hand out: the server says so, no question needed.
    if (!n) return '';
    var sel = document.getElementById('lb-packer');
    var who = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text : 'packer';
    return 'Assign ' + n + ' orders to ' + who + '?';
  }
  /*
   * Enough on the shelf? Asked before Tugaskan and Cetak, first of everything: the stock
   * check (stockCheckKit) either lets the action through untouched or has the person pick
   * which ticked parcels go ahead. Its dialog names the count and the packer, so after it
   * the usual "Tugaskan n pesanan ke ...?" is not asked twice.
   */
  var stockPassed = false;
  form.addEventListener('submit', function (e) {
    var b = e.submitter;
    // assignAsked: the person has just said yes to "Tugaskan n pesanan ke ...?", which is
    // only ever asked after this check passed. Checking again here sent the submit round
    // once more and asked the same question a second time (18 Nov).
    if (stockPassed || assignAsked || !b || !window.treelogyStockCheck) return;
    var mode = b.getAttribute('value') === 'label_assign' ? 'assign' : (b.id === 'go' ? 'print' : '');
    if (!mode) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (b.getAttribute('data-checking') === '1') return;
    var sel = document.getElementById('lb-packer');
    var who = sel && sel.selectedIndex >= 0 ? sel.options[sel.selectedIndex].text : '';
    // The shelf read can take a few seconds: the button says so, instead of a click that
    // looks like it did nothing (20 Nov: a resend "Tugaskan" showed nothing at all).
    // Only a plain-text button is relabelled: Cetak carries its live count in a span.
    var plain = !b.children.length, label = b.textContent;
    b.setAttribute('data-checking', '1'); b.setAttribute('aria-busy', 'true');
    b.style.opacity = '.6'; b.style.cursor = 'progress';
    if (plain) b.textContent = 'Checking stock\u2026';
    function restore() {
      b.removeAttribute('data-checking'); b.removeAttribute('aria-busy');
      b.style.opacity = ''; b.style.cursor = '';
      if (plain) b.textContent = label;
    }
    function go(asked) {
      stockPassed = true;
      if (asked && mode === 'assign') assignAsked = true;
      // Flags always come back down, even if the submit throws - a flag left up made every
      // later click skip the check and the question alike.
      try { if (form.requestSubmit) form.requestSubmit(b); else b.click(); }
      finally { stockPassed = false; assignAsked = false; }
    }
    var check;
    try { check = Promise.resolve(window.treelogyStockCheck(mode, who)); }
    catch (err) { check = Promise.reject(err); }
    // Always a task later, never in the microtask. A selection with nothing to count (a
    // resend, whose goods the swap already took) resolves at once, and on a real click
    // that callback runs while the browser is still firing this very submit - when
    // requestSubmit is ignored without a word. Tugaskan on RS-261120-0000E8N alone did
    // nothing at all (20 Nov); a script click or any row that needed the shelf read
    // resolved later, which is why it only ever failed for that row.
    check.then(function (r) {
      setTimeout(function () { restore(); if (r && r.ok) go(r.asked); }, 0);
    }, function (err) {
      // The check broke, not the shelf: the server refuses what the shelf cannot fill, so
      // the action goes on rather than dying silently in the page.
      if (window.console) console.warn('stock check failed, passed on to the server:', err);
      setTimeout(function () { restore(); go(false); }, 0);
    });
  }, true);

  form.addEventListener('submit', function (e) {
    var b = e.submitter;
    if (!b || assignAsked || !window.treelogyConfirm) return;
    var question = askFor(b);
    if (!question) return;
    e.preventDefault(); e.stopImmediatePropagation();
    window.treelogyConfirm(question).then(function (yes) {
      if (!yes) return;
      assignAsked = true;
      if (form.requestSubmit) form.requestSubmit(b); else b.click();
      assignAsked = false;
    });
  }, true);

  // A parcel handed to somebody else rides along with Tugaskan and Lepas only.
  form.addEventListener('submit', function (e) {
    var action = e.submitter && e.submitter.getAttribute('value');
    if (action === 'label_unassign' || action === 'label_assign' || (e.submitter && e.submitter.name === 'unassign')) return;
    var held = picks.filter(function (p) {
      return p.checked && !p.disabled && p.hasAttribute('data-held');
    });
    held.forEach(function (p) { p.disabled = true; });
    setTimeout(function () { held.forEach(function (p) { p.disabled = false; }); }, 0);
  }, true);

  function sync() {
    var live = visible();
    var n = live.filter(function (p) { return p.checked; }).length;
    counter.textContent = n;
    var go = document.getElementById('go');
    if (go) go.disabled = n === 0;
    var all = tickable();
    var on = all.filter(function (p) { return p.checked; }).length;
    head.checked = all.length > 0 && on === all.length;
    head.indeterminate = on > 0 && on < all.length;
    // One control, and it says what pressing it will do rather than what is true now.
    var allOn = on > 0 && on === all.length;
    toggle.textContent = allOn ? 'Clear all' : 'Select all';
    toggle.setAttribute('aria-pressed', allOn ? 'true' : 'false');
  }
  function setAll(value) { tickable().forEach(function (p) { p.checked = value; }); syncBatches(); sync(); }

  // One checkbox per print run, on its heading. Reprinting a whole batch is the reason
  // this list is open, and ticking forty rows by hand to do it is not a feature.
  var batchPicks = Array.prototype.slice.call(form.querySelectorAll('.grp__pick'));
  function rowsOf(key) {
    return picks.filter(function (p) { return p.getAttribute('data-batch') === key; });
  }
  function syncBatches() {
    batchPicks.forEach(function (b) {
      // A run made only of parcels the courier has taken has nothing left to print.
      b.disabled = rowsOf(b.getAttribute('data-batch')).length === 0;
      var mine = rowsOf(b.getAttribute('data-batch')).filter(function (p) { return !p.disabled; });
      var on = mine.filter(function (p) { return p.checked; }).length;
      b.checked = mine.length > 0 && on === mine.length;
      b.indeterminate = on > 0 && on < mine.length;
    });
  }
  batchPicks.forEach(function (b) {
    b.addEventListener('change', function () {
      rowsOf(b.getAttribute('data-batch'))
        .filter(function (p) { return !p.disabled; })
        .forEach(function (p) { p.checked = b.checked; });
      sync();
    });
  });

  // Delegated, so a row a search brings in later is counted without wiring it up.
  form.addEventListener('change', function (e) {
    if (e.target && e.target.classList && e.target.classList.contains('pick')) { syncBatches(); sync(); }
  });
  head.addEventListener('change', function () { setAll(head.checked); });

  /*
   * The search, applied on every keystroke.
   *
   * A hidden row is not merely out of sight: its checkbox is disabled, and a disabled
   * control is not submitted. So "Cetak" after a search prints exactly what is on screen.
   * Disabling rather than unticking is what lets the whole selection come back untouched
   * when the box is cleared.
   *
   * The rows on the page are only the worklist. So a search of four characters or
   * more also asks the server, which looks through every order whatever its state, and
   * whatever it finds that is not already here is listed below under its own heading -
   * printable ones ticked, the rest saying why not.
   */
  var box = document.getElementById('lbq');
  if (box) {
    var clear = document.getElementById('lbq-clear');
    var tally = document.getElementById('lbq-n');
    var more = document.getElementById('lbq-more');
    var emptyNote = document.getElementById('lb-empty');
    var rows = Array.prototype.slice.call(form.querySelectorAll('#lb-rows tr[data-id]'));
    var groups = Array.prototype.slice.call(form.querySelectorAll('#lb-rows tr.grp'));
    var local = { shown: 0, outside: 0, inFilter: 0 };
    var remote = { state: '', count: 0 };
    var asked = 0;
    var timer = null;

    function report(needle) {
      clear.hidden = !needle;
      tally.hidden = !needle;
      var text = local.shown + ' of ' + local.inFilter + ' labels'
        + (local.outside ? ' · ' + local.outside + ' outside the filter' : '');
      if (remote.state === 'busy') text += ' · searching all orders…';
      else if (remote.state === 'done') text += ' · ' + remote.count + ' more in all orders';
      else if (remote.state === 'failed') text += ' · search across all orders failed';
      tally.textContent = text;
      // A page with nothing to print keeps its table hidden until a search fills it.
      if (form.hasAttribute('data-empty')) {
        var any = Array.prototype.some.call(form.querySelectorAll('tbody tr[data-id]'), function (r) { return !r.hidden; });
        form.hidden = !any;
        if (emptyNote) emptyNote.hidden = Boolean(needle) && any;
      }
    }

    function lookup(needle) {
      var mine = ++asked;
      remote = { state: 'busy', count: 0 };
      report(needle);
      fetch('?view=labels&lookup=' + encodeURIComponent(needle), { credentials: 'same-origin', headers: { Accept: 'application/json' } })
        .then(function (r) { return r.json().then(function (body) { if (!r.ok) throw new Error(body.error || r.status); return body; }); })
        .then(function (body) {
          if (mine !== asked) return;
          var holder = document.createElement('tbody');
          holder.innerHTML = body.rows || '';
          var here = {};
          rows.forEach(function (row) { here[row.getAttribute('data-id')] = true; });
          var found = Array.prototype.filter.call(holder.querySelectorAll('tr[data-id]'), function (row) {
            return !here[row.getAttribute('data-id')];
          });
          more.innerHTML = '';
          if (found.length) {
            var title = document.createElement('tr');
            title.className = 'grp';
            title.innerHTML = '<td colspan="6"><span class="grp__t">In all orders</span>'
              + '<span class="grp__n grp__n--batch">' + found.length + ' orders</span></td>';
            more.appendChild(title);
            found.forEach(function (row) { more.appendChild(row); });
          }
          remote = { state: 'done', count: found.length };
          refresh(); syncBatches(); sync(); report(needle);
        })
        .catch(function () {
          if (mine !== asked) return;
          remote = { state: 'failed', count: 0 };
          report(needle);
        });
    }

    function apply() {
      var needle = box.value.trim().toLowerCase();
      recount(needle);
      local = { shown: 0, outside: 0, inFilter: 0 };
      rows.forEach(function (row) {
        var out = row.hasAttribute('data-out');
        var hit = searched(row, needle) && passes(row);
        row.hidden = !hit;
        var pick = row.querySelector('.pick');
        if (pick) pick.disabled = !hit;
        if (!out) local.inFilter += 1;
        if (hit && out) local.outside += 1;
        else if (hit) local.shown += 1;
      });
      // A batch heading with nothing under it is a heading for nothing - and one that
      // still claims three labels above two rows reads as a list with something missing.
      groups.forEach(function (group) {
        var key = group.getAttribute('data-grp');
        // By the row, not its checkbox: a parcel the courier has taken has no checkbox
        // and still belongs to its run.
        var mine = rows.filter(function (row) { return row.getAttribute('data-batch') === key; });
        var left = mine.filter(function (row) { return !row.hidden; }).length;
        group.hidden = left === 0;
        var count = group.querySelector('.grp__n');
        if (count) {
          if (!count.dataset.full) count.dataset.full = count.textContent;
          count.textContent = (needle || filtering()) && left !== mine.length
            ? left + ' of ' + count.dataset.full
            : count.dataset.full;
        }
      });

      // The search across every order is one request per pause in typing, not per key,
      // and a reply to a search that has since changed is dropped.
      clearTimeout(timer);
      asked += 1;
      more.innerHTML = '';
      remote = { state: '', count: 0 };
      var bare = needle.replace(/[^a-z0-9-]/g, '');
      if (bare.length >= ${ID_SEARCH_MIN}) timer = setTimeout(function () { lookup(bare); }, 350);
      refresh(); syncBatches(); sync(); report(needle);
    }

    /*
     * The heading filters: Kanal, Kurir and Produk, each a list of checkboxes. A row shows
     * when it passes the search and, for every list with something ticked, its value is
     * among the ticked ones. The choices come from the rows, and each count is the rows
     * the search and the *other* lists let through - what ticking it would show - so the
     * numbers move as the rest changes. A choice down to 0 stays, dimmed, rather than
     * jumping out from under the pointer.
     *
     * The sticky heading has a backdrop blur and the table scrolls sideways; either would
     * trap and clip a list hung inside it. So each list lives on <body>, shows while its
     * heading is open, sits under it, and closes when the page moves.
     */
    var multis = Array.prototype.slice.call(form.querySelectorAll('.lbm')).map(function (m) {
      var pop = m.querySelector('.lbm__pop');
      document.body.appendChild(pop);
      pop.hidden = true;
      return {
        m: m, pop: pop, head: m.querySelector('summary'), key: m.getAttribute('data-multi'),
        list: pop.querySelector('.lbm__list'), none: pop.querySelector('.lbm__none'),
        boxes: {}, order: '',
      };
    });
    // Most headings have one value a row; one marked data-split (12.12) can have several.
    function valuesOf(row, x) {
      var raw = row.getAttribute('data-' + x.key) || '';
      var sep = x.m.getAttribute('data-split');
      return sep && raw ? raw.split(sep) : [raw];
    }
    function ticked(x) {
      var out = [];
      for (var k in x.boxes) if (x.boxes[k].input.checked) out.push(x.boxes[k].value);
      return out;
    }
    function passesOne(row, x) {
      var want = ticked(x);
      if (!want.length) return true;
      return valuesOf(row, x).some(function (v) { return want.indexOf(v) !== -1; });
    }
    function passes(row, skip) {
      return multis.every(function (x) { return x === skip || passesOne(row, x); });
    }
    function searched(row, needle) {
      // A run outside the date or printer filter only shows when the search finds
      // something in it; with the box empty the filter decides, as before.
      return needle ? row.getAttribute('data-id').indexOf(needle) !== -1 : !row.hasAttribute('data-out');
    }
    function filtering() { return multis.some(function (x) { return ticked(x).length > 0; }); }
    function boxFor(x, value) {
      var k = 'v:' + value;
      if (x.boxes[k]) return x.boxes[k];
      var label = document.createElement('label');
      label.className = 'lbm__o' + (value === '' ? ' lbm__o--other' : '');
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.className = 'lbm__c';
      input.value = value;
      var text = document.createElement('span');
      text.className = 'lbm__t';
      text.textContent = value === '' ? x.m.getAttribute('data-blank') : value;
      var hint = value === '' && x.m.getAttribute('data-hint');
      if (hint) { var small = document.createElement('small'); small.textContent = hint; text.appendChild(small); }
      var n = document.createElement('b');
      n.className = 'lbm__n';
      label.appendChild(input); label.appendChild(text); label.appendChild(n);
      x.boxes[k] = { value: value, label: label, input: input, n: n, name: text.firstChild.textContent };
      return x.boxes[k];
    }
    function recount(needle) {
      multis.forEach(function (x) {
        var all = {}, here = {};
        rows.forEach(function (row) {
          if (!searched(row, needle)) return;
          var through = passes(row, x);
          valuesOf(row, x).forEach(function (v) {
            var k = 'v:' + v;
            all[k] = (all[k] || 0) + 1;
            if (through) here[k] = (here[k] || 0) + 1;
          });
        });
        // A ticked choice stays listed even when the search leaves it nothing.
        for (var t in x.boxes) if (x.boxes[t].input.checked && !all[t]) all[t] = 0;
        var keys = Object.keys(all).sort(function (a, b) {
          if (a === 'v:') return 1;
          if (b === 'v:') return -1;
          if (x.m.getAttribute('data-sort') === 'name') return a.localeCompare(b);
          return all[b] - all[a] || a.localeCompare(b);
        });
        keys.forEach(function (k) {
          var box = boxFor(x, k.slice(2)), n = here[k] || 0;
          box.n.textContent = n;
          box.label.classList.toggle('is-zero', n === 0 && !box.input.checked);
        });
        // Re-laid only when the choices themselves change (the search), never on a tick,
        // so the box under the pointer does not move.
        var order = keys.join('\u0000');
        if (order !== x.order) {
          x.order = order;
          for (var k in x.boxes) if (keys.indexOf(k) === -1) { x.list.removeChild(x.boxes[k].label); delete x.boxes[k]; }
          keys.forEach(function (k) { x.list.appendChild(x.boxes[k].label); });
        }
        x.none.hidden = keys.length > 0;
      });
    }
    function shut(x) { x.m.open = false; }
    multis.forEach(function (x) {
      var m = x.m, pop = x.pop, head = x.head;
      function mark() {
        var on = [];
        for (var k in x.boxes) if (x.boxes[k].input.checked) on.push(x.boxes[k].name);
        m.classList.toggle('is-on', on.length > 0);
        head.setAttribute('data-pick', on.length === 1 ? on[0] : on.length ? on.length + ' selected' : '');
        apply();
      }
      m.addEventListener('toggle', function () {
        pop.hidden = !m.open;
        if (!m.open) return;
        multis.forEach(function (other) { if (other !== x) shut(other); });
        var r = head.getBoundingClientRect();
        pop.style.top = (r.bottom + 6) + 'px';
        pop.style.maxHeight = Math.max(160, window.innerHeight - r.bottom - 18) + 'px';
        pop.style.left = Math.max(8, Math.min(r.left, window.innerWidth - pop.offsetWidth - 8)) + 'px';
      });
      pop.addEventListener('change', mark);
      pop.querySelector('.lbm__clr').addEventListener('click', function () {
        for (var k in x.boxes) x.boxes[k].input.checked = false;
        mark();
        shut(x);
        head.focus();
      });
      pop.addEventListener('keydown', function (e) { if (e.key === 'Escape') { shut(x); head.focus(); } });
      m.addEventListener('keydown', function (e) { if (e.key === 'Escape' && m.open) shut(x); });
    });
    if (multis.length) {
      document.addEventListener('click', function (e) {
        multis.forEach(function (x) { if (x.m.open && !x.m.contains(e.target) && !x.pop.contains(e.target)) shut(x); });
      });
      var shutAll = function () { multis.forEach(shut); };
      window.addEventListener('scroll', shutAll, { passive: true });
      window.addEventListener('resize', shutAll);
    }
    recount('');

    // The clear cross inside a search field and a paste fire input and not keyup, and
    // input covers typing too - one listener, so one search per change.
    box.addEventListener('input', apply);
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape') { box.value = ''; apply(); } });
    clear.addEventListener('click', function () { box.value = ''; apply(); box.focus(); });
  }

  syncBatches();
  toggle.addEventListener('click', function () {
    setAll(toggle.getAttribute('aria-pressed') !== 'true');
  });
  sync();
})();`,
  });
}



/**
 * Channel marks.
 *
 * Official glyphs from Simple Icons for Shopee, TikTok and Shopify. Tokopedia has no
 * entry there and needs none: Tokopedia and TikTok Shop are one listing behind one API
 * account, so a single TikTok mark is the accurate representation of that column - two
 * storefronts, one stock number.
 */
const CHANNEL_MARKS = {
  // Tokopedia has no Simple Icons entry, and inventing a brand mark is worse than not
  // using one - so this column gets a neutral storefront glyph in Tokopedia's green and
  // a label that states the truth: one listing, two storefronts, one stock number.
  tiktok: {
    label: 'Tokopedia + TikTok Shop', short: 'Tokped + TikTok', accent: '#42B549',
    path: 'M13.5 21v-7.5a.75.75 0 0 1 .75-.75h3a.75.75 0 0 1 .75.75V21m-4.5 0H2.36m11.14 0H18m0 0h3.64m-1.39 0V9.349M3.75 21V9.349m0 0a3.001 3.001 0 0 0 3.75-.615A2.993 2.993 0 0 0 9.75 9.75c.896 0 1.7-.393 2.25-1.016a2.993 2.993 0 0 0 2.25 1.016c.896 0 1.7-.393 2.25-1.015a3.001 3.001 0 0 0 3.75.614m-16.5 0a3.004 3.004 0 0 1-.621-4.72l1.189-1.19A1.5 1.5 0 0 1 5.378 3h13.243a1.5 1.5 0 0 1 1.06.44l1.19 1.189a3 3 0 0 1-.621 4.72M6.75 18h3.75a.75.75 0 0 0 .75-.75V13.5a.75.75 0 0 0-.75-.75H6.75a.75.75 0 0 0-.75.75v3.75c0 .414.336.75.75.75Z', outline: true,
  },
  shopee: { label: 'Shopee', short: 'Shopee', accent: '#EE4D2D', path: 'M15.9414 17.9633c.229-1.879-.981-3.077-4.1758-4.0969-1.548-.528-2.277-1.22-2.26-2.1719.065-1.056 1.048-1.825 2.352-1.85a5.2898 5.2898 0 0 1 2.8838.89c.116.072.197.06.263-.039.09-.145.315-.494.39-.62.051-.081.061-.187-.068-.281-.185-.1369-.704-.4149-.983-.5319a6.4697 6.4697 0 0 0-2.5118-.514c-1.909.008-3.4129 1.215-3.5389 2.826-.082 1.1629.494 2.1078 1.73 2.8278.262.152 1.6799.716 2.2438.892 1.774.552 2.695 1.5419 2.478 2.6969-.197 1.047-1.299 1.7239-2.818 1.7439-1.2039-.046-2.2878-.537-3.1278-1.19l-.141-.11c-.104-.08-.218-.075-.287.03-.05.077-.376.547-.458.67-.077.108-.035.168.045.234.35.293.817.613 1.134.775a6.7097 6.7097 0 0 0 2.8289.727 4.9048 4.9048 0 0 0 2.0759-.354c1.095-.465 1.8029-1.394 1.9449-2.554zM11.9986 1.4009c-2.068 0-3.7539 1.95-3.8329 4.3899h7.6657c-.08-2.44-1.765-4.3899-3.8328-4.3899zm7.8516 22.5981-.08.001-15.7843-.002c-1.074-.04-1.863-.91-1.971-1.991l-.01-.195L1.298 6.2858a.459.459 0 0 1 .45-.494h4.9748C6.8448 2.568 9.1607 0 11.9996 0c2.8388 0 5.1537 2.5689 5.2757 5.7898h4.9678a.459.459 0 0 1 .458.483l-.773 15.5883-.007.131c-.094 1.094-.979 1.9769-2.0709 2.0059z' },
  shopify: { label: 'Shopify', short: 'Shopify', accent: '#5E8E3E', path: 'M15.337 23.979l7.216-1.561s-2.604-17.613-2.625-17.73c-.018-.116-.114-.192-.211-.192s-1.929-.136-1.929-.136-1.275-1.274-1.439-1.411c-.045-.037-.075-.057-.121-.074l-.914 21.104h.023zM11.71 11.305s-.81-.424-1.774-.424c-1.447 0-1.504.906-1.504 1.141 0 1.232 3.24 1.715 3.24 4.629 0 2.295-1.44 3.76-3.406 3.76-2.354 0-3.54-1.465-3.54-1.465l.646-2.086s1.245 1.066 2.28 1.066c.675 0 .975-.545.975-.932 0-1.619-2.654-1.694-2.654-4.359-.034-2.237 1.571-4.416 4.827-4.416 1.257 0 1.875.361 1.875.361l-.945 2.715-.02.01zM11.17.83c.136 0 .271.038.405.135-.984.465-2.064 1.639-2.508 3.992-.656.213-1.293.405-1.889.578C7.697 3.75 8.951.84 11.17.84V.83zm1.235 2.949v.135c-.754.232-1.583.484-2.394.736.466-1.777 1.333-2.645 2.085-2.971.193.501.309 1.176.309 2.1zm.539-2.234c.694.074 1.141.867 1.429 1.755-.349.114-.735.231-1.158.366v-.252c0-.752-.096-1.371-.271-1.871v.002zm2.992 1.289c-.02 0-.06.021-.078.021s-.289.075-.714.21c-.423-1.233-1.176-2.37-2.508-2.37h-.115C12.135.209 11.669 0 11.265 0 8.159 0 6.675 3.877 6.21 5.846c-1.194.365-2.063.636-2.16.674-.675.213-.694.232-.772.87-.075.462-1.83 14.063-1.83 14.063L15.009 24l.927-21.166z', readOnly: true },
};

/**
 * One channel's stock, with its mark.
 *
 * `readOnly` is not decoration: Shopify's stock lives in location-scoped inventory levels
 * and is never written by sync, so the card has to say so or an operator will reasonably
 * assume all three move together.
 */
function channelChip(key, qty, { failed = false, off = false, header = false } = {}) {
  const mark = CHANNEL_MARKS[key];
  // As a column heading it is the channel itself being named, not one SKU's number.
  const value = header ? '' : failed ? '<b class="stop">?</b>' : qty === null ? '<b class="dim">&mdash;</b>' : `<b>${qty}</b>`;
  const title = mark.readOnly
    ? `${mark.label} - read-only, not synced`
    : `${mark.label} - synced`;

  const lock = mark.readOnly
    ? '<svg class="cm__l" viewBox="0 0 24 24" aria-hidden="true"><path d="M16.5 10.5V6.75a4.5 4.5 0 1 0-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 0 0 2.25-2.25v-6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 12.75v6.75a2.25 2.25 0 0 0 2.25 2.25Z"/></svg>'
    : '';

  return `<span class="cm${off ? ' cm--off' : ''}${mark.readOnly ? ' cm--ro' : ''}"
    style="--accent:${mark.accent}" title="${escape(title)}">
    <svg class="cm__i${mark.outline ? ' cm__i--o' : ''}" viewBox="0 0 24 24" aria-hidden="true"
      ><path d="${mark.path}"/></svg>
    <i>${escape(mark.short)}</i>${value}${lock}
  </span>`;
}

/**
 * Stock editing: one screen where every number can be changed without drilling in.
 *
 * The old flow made you open each product, type a number, go back, and repeat - then
 * discover most edits were held for review anyway. Here the channels are visible beside
 * the field, a stepper handles the common +/- adjustment, and the line under each card
 * says plainly what saving will do. Editing is local to the ledger; pushing to the
 * marketplaces stays a separate, deliberate click.
 */
export function renderStock({ catalog, ledger, plan, errors, range, shopeeShop, generatedAt, csrf, flash, filter = 'all', images = {}, user = null }) {
  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
  const listed = catalog.skus.filter((e) => e.tiktok || e.shopee || e.shopify);
  const blind = Object.keys(errors ?? {}).length > 0;

  const planFor = (sku) =>
    plan ? [...plan.changes, ...plan.review, ...plan.blocked].filter((c) => c.sku === sku) : [];

  let needsAttention = 0;
  let managed = 0;
  const counts = {};

  /**
   * Variants of one product belong together.
   *
   * Sorted by SKU they scatter - "Moringa Ritual Set + Powder 45gr" lands nowhere near
   * the 90gr. The master catalogue already knows which SKUs share a product name, so the
   * grid is grouped by it and the card drops the repeated name, showing the variant.
   */
  const groups = new Map();
  for (const entry of listed) {
    const product = findProduct(entry.sku);
    const key = (product && familyOf(product)) || entry.title || entry.sku;
    if (!groups.has(key)) {
      groups.set(key, { name: key, category: product?.category ?? 'zz', items: [] });
    }
    groups.get(key).items.push(entry);
  }

  const categoryOrder = Object.keys(CATEGORIES);
  const ordered = [...groups.values()].sort((a, b) => {
    const ca = categoryOrder.indexOf(a.category);
    const cb = categoryOrder.indexOf(b.category);
    if (ca !== cb) return (ca === -1 ? 99 : ca) - (cb === -1 ? 99 : cb);
    return a.name.localeCompare(b.name);
  });
  for (const group of ordered) {
    group.items.sort((x, y) => {
      const vx = findProduct(x.sku)?.variant ?? '';
      const vy = findProduct(y.sku)?.variant ?? '';
      // Variants read naturally in size order, which is numeric, not alphabetic.
      const nx = Number((vx.match(/\d+/) ?? [])[0]);
      const ny = Number((vy.match(/\d+/) ?? [])[0]);
      if (Number.isFinite(nx) && Number.isFinite(ny) && nx !== ny) return nx - ny;
      return vx.localeCompare(vy) || x.sku.localeCompare(y.sku);
    });
  }

  /**
   * One row per SKU, grouped by product, wide enough to compare across channels.
   *
   * Cards showed three variants across the screen and pushed the fourth product below the
   * fold, so telling the 90 gram powder from the 180 meant scrolling between them. The
   * three channel figures are the thing being compared, and a column each puts them under
   * one another where a difference is a shape rather than something to read twice.
   *
   * The picture is here for the same reason it is on the manual form: it is the check
   * against writing the 90 gram figure onto the 180.
   *
   * `st`, `grp`, `st__in` and the data attributes are kept exactly as they were - the
   * search, the filters, the dirty marking and the steppers all find their row through
   * them, and a row is as good a thing to find as a card.
   */
  const rowFor = (entry, { grouped }) => {
      const product = findProduct(entry.sku);
      const row = ledger?.skus?.[entry.sku];
      const master = row && !row.alias_of ? row.qty : null;
      if (row) managed += 1;

      const channels = [
        ['tiktok', entry.tiktok?.qty ?? null, errors.tiktok],
        ['shopee', entry.shopee?.qty ?? null, errors.shopee],
        ['shopify', entry.shopify?.qty ?? null, errors.shopify],
      ];
      const shown = channels.filter(([, qty, failed]) => qty !== null || failed);

      const values = shown.map(([, q]) => q).filter((q) => typeof q === 'number');
      const spread = values.length > 1 && new Set(values).size > 1;

      // What saving this number would actually do, in one line the operator can act on.
      const mine = planFor(entry.sku);
      // A held row is usually right - it is held because the number came from the seed,
      // not because it is wrong. Without a way to vouch for it, the operator would have
      // to nudge the value up and back down to make the button light up.
      const heldBySeed = mine.some((c) => /angka awal/.test(c.reason ?? ''));

      // One state per row drives its colour, its filter bucket and its count. Deriving
      // all three from the same value is what keeps the chips honest.
      let state;
      let note;
      if (blind) { state = 'blind'; note = '<span class="stop">some channels could not be read</span>'; }
      else if (!row) { state = 'new'; note = '<span class="flag">not managed yet</span>'; }
      else if (row.alias_of) { state = 'alias'; note = `<span class="dim">follows ${escape(row.alias_of)}</span>`; }
      else if (mine.some((c) => c.reason)) {
        state = 'held';
        note = `<span class="flag">${escape(mine.find((c) => c.reason).reason)}</span>`;
      } else if (mine.length > 0) {
        state = 'ready';
        note = `<span class="ok">ready to write to ${mine.length} listings</span>`;
      } else if (spread) { state = 'drift'; note = '<span class="flag">channels not uniform yet</span>'; }
      else { state = 'ok'; note = '<span class="ok">in sync</span>'; }

      if (state === 'new' || state === 'held' || state === 'drift') needsAttention += 1;
      counts[state] = (counts[state] ?? 0) + 1;

      const suggestion = spread && values.length > 0 ? Math.min(...values) : null;
      const picture = images[entry.sku]?.thumb || images[entry.sku]?.url || '';
      const title = grouped && product?.variant ? product.variant : (product?.name ?? entry.title);

      const cell = ([key, qty, failed]) => {
        if (failed) return `<td class="stt__q stt__q--bad" title="${escape(key)} could not be read">?</td>`;
        if (qty === null) return '<td class="stt__q dim">&mdash;</td>';
        const off = master !== null && qty !== master;
        return `<td class="stt__q${off ? ' stt__q--off' : ''}">${qty}</td>`;
      };

      return `<tr class="st st--${state}" data-state="${state}" data-drift="${spread ? '1' : '0'}"
        data-lowest="${suggestion ?? ''}">
        <td class="stt__pic">${picture
          ? `<img src="${escape(picture)}" alt="" loading="lazy" decoding="async">`
          : '<span class="stt__nopic" aria-hidden="true"></span>'}</td>
        <td class="stt__name">
          <span class="stt__t">${escape(title)}</span>
          <span class="stt__sku mono">${escape(entry.sku)}</span>
        </td>
        ${channels.map(cell).join('')}
        <td class="stt__edit">
          <div class="st__edit">
            <button class="st__b" type="button" data-step="-1" aria-label="Decrease ${escape(entry.sku)}">&minus;</button>
            <input class="st__in mono" type="number" min="0" step="1" inputmode="numeric"
              name="qty:${escape(entry.sku)}" value="${master ?? ''}" placeholder="&mdash;"
              data-original="${master ?? ''}" aria-label="Stock ${escape(entry.sku)}">
            <button class="st__b" type="button" data-step="1" aria-label="Add ${escape(entry.sku)}">+</button>
          </div>
          ${suggestion !== null
            ? `<button class="st__fix" type="button" data-set="${suggestion}" title="Use the lowest figure across channels">= ${suggestion}</button>`
            : ''}
        </td>
        <td class="stt__note">
          ${note}
          ${heldBySeed ? `<label class="st__vouch">
            <input type="checkbox" name="vouch:${escape(entry.sku)}" value="1">
            <span>confirm ${master}</span>
          </label>` : ''}
        </td>
      </tr>`;
  };

  // One table, one tbody: the group headings are rows among the rows, which is what lets
  // the search hide a heading whose whole group went away.
  const cards = `<table class="stt">
    <thead><tr>
      <th class="stt__pic"><span class="vh">Image</span></th>
      <th>Product</th>
      ${['tiktok', 'shopee', 'shopify']
        .map((key) => `<th class="stt__q">${channelChip(key, null, { header: true })}</th>`).join('')}
      <th class="stt__edit">Master stock</th>
      <th>Status</th>
    </tr></thead>
    <tbody>${ordered.map((group) => {
      const many = group.items.length > 1;
      // A heading over a single row would only repeat that row's own name, which the
      // row already carries in full when it is not part of a group.
      const heading = many
        ? `<tr class="grp"><td colspan="7"><span class="grp__t">${escape(group.name)}</span><span class="grp__n">${group.items.length} variants</span></td></tr>`
        : '';
      return heading + group.items.map((entry) => rowFor(entry, { grouped: many })).join('');
    }).join('')}</tbody>
  </table>`;

  const ready = plan?.changes.length ?? 0;
  const held = (plan?.review.length ?? 0) + (plan?.blocked.length ?? 0);

  // Reviewing means looking at one kind of problem at a time. The chips carry their own
  // counts so the shape of the work is visible before anything is clicked, and the
  // choice lives in the URL so a filtered view survives a reload and can be shared.
  const FILTERS = [
    { id: 'all', label: 'All', n: listed.length },
    { id: 'attention', label: 'Needs attention', n: needsAttention, tone: 'flag' },
    { id: 'new', label: 'Not managed yet', n: counts.new ?? 0 },
    { id: 'drift', label: 'Channels differ', n: counts.drift ?? 0 },
    { id: 'held', label: 'On hold', n: counts.held ?? 0 },
    { id: 'ready', label: 'Ready to write', n: counts.ready ?? 0, tone: 'ok' },
    { id: 'ok', label: 'In sync', n: counts.ok ?? 0 },
  ].filter((f) => f.n > 0 || f.id === 'all');

  const active = FILTERS.some((f) => f.id === filter) ? filter : 'all';

  const chips = FILTERS.map((f) => `<button class="chip${f.id === active ? ' is-on' : ''}"
    type="button" data-filter="${f.id}">${escape(f.label)}
    <b class="${f.tone ?? ''}">${f.n}</b></button>`).join('');

  return shell({ user,
    csrf,
    title: 'Manage Stock',
    range, errors, shopeeShop, generatedAt,
    view: 'stock',
    hideRangeControls: true,
    flash,
    stale: Boolean(catalog.stale),
    staleSince: catalog.savedAt ? wibStamp(catalog.savedAt) : null,
    kpis: `<div class="strip">
      ${stat('Live SKUs', String(listed.length))}
      ${stat('Managed', String(managed))}
      ${stat('Needs attention', String(needsAttention), needsAttention > 0 ? 'flag' : 'ok')}
      ${stat('Ready to write', String(ready), ready > 0 ? 'ok' : '')}
      <span class="strip__grow"></span>
      <input class="search" id="q" type="search" aria-label="Search SKU or product" placeholder="Search product or SKU...">
    </div>
    <div class="filters filters--stock" role="group" aria-label="Filter stock">
      ${chips}
      <span class="grow"></span>
      ${(counts.drift ?? 0) > 0
        ? `<button class="chip" type="button" id="fixall">Match ${counts.drift} to the lowest</button>`
        : ''}
      ${(counts.held ?? 0) > 0
        ? `<button class="chip" type="button" id="vouchall">Confirm ${counts.held} on hold</button>`
        : ''}
    </div>`,
    body: `<form method="post" id="stockform" data-confirm="Save {n} stock changes to the ledger?">
        ${hidden}
        <input type="hidden" name="action" value="ledger_batch">
        <div class="scroll stt__wrap" id="rows">${cards}</div>
        <p class="empty" id="empty" hidden></p>
        <div class="wl__go st__bar">
          <button class="wo__go" type="submit" id="save" disabled>Save <span id="n">0</span> changes</button>
          ${plan ? `<span class="st__apply">
            <button class="chip" type="submit" form="applyform" ${ready === 0 ? 'disabled' : ''}
              >Apply ${ready} to the marketplace</button>
            ${held > 0 ? `<span class="note flag">${held} on hold</span>` : ''}
          </span>` : ''}
        </div>
      </form>
      ${plan ? `<form method="post" id="applyform" data-confirm="Write ${ready} stock changes to the marketplace?">
        ${hidden}<input type="hidden" name="action" value="apply">
      </form>` : ''}`,
    script: `
(function () {
  var form = document.getElementById('stockform');
  if (!form) return;
  var inputs = Array.prototype.slice.call(form.querySelectorAll('.st__in'));
  var vouches = Array.prototype.slice.call(form.querySelectorAll('[name^="vouch:"]'));
  var cards = Array.prototype.slice.call(form.querySelectorAll('.st'));
  var groups = Array.prototype.slice.call(form.querySelectorAll('.grp'));
  var counter = document.getElementById('n');
  var save = document.getElementById('save');
  var search = document.getElementById('q');
  var empty = document.getElementById('empty');
  var state = { filter: ${JSON.stringify(active)}, q: '' };

  var EMPTY = {
    attention: 'Nothing needs attention. All stock is in order.',
    'new': 'All SKUs are managed in the ledger.',
    drift: 'All channels are uniform.',
    held: 'Nothing is on hold.',
    ready: 'No changes are ready to write.',
    ok: 'No SKU is fully in sync yet.',
    all: 'No SKU matches the search.'
  };

  function matches(card) {
    var s = card.dataset.state;
    if (state.filter === 'all') return true;
    if (state.filter === 'attention') return s === 'new' || s === 'held' || s === 'drift';
    return s === state.filter;
  }

  function apply() {
    var shown = 0;
    cards.forEach(function (c) {
      var ok = matches(c) && (state.q === '' || c.textContent.toLowerCase().indexOf(state.q) !== -1);
      c.hidden = !ok;
      if (ok) shown++;
    });
    // A heading with nothing under it is noise, so it hides with its variants.
    groups.forEach(function (g) {
      var any = false;
      for (var el = g.nextElementSibling; el && !el.classList.contains('grp'); el = el.nextElementSibling) {
        if (!el.hidden) { any = true; break; }
      }
      g.hidden = !any;
    });
    empty.hidden = shown !== 0;
    if (shown === 0) empty.textContent = EMPTY[state.filter] || EMPTY.all;
  }

  function changed(i) { return i.value !== i.dataset.original; }

  function sync() {
    // A vouch is a change too: it turns a seeded number into one a human stands behind.
    var n = inputs.filter(changed).length + vouches.filter(function (v) { return v.checked; }).length;
    inputs.forEach(function (i) { i.closest('.st').classList.toggle('st--dirty', changed(i)); });
    vouches.forEach(function (v) { if (v.checked) v.closest('.st').classList.add('st--dirty'); });
    counter.textContent = n;
    save.disabled = n === 0;
    form.dataset.confirm = 'Save ' + n + ' stock changes to the ledger?';
  }

  inputs.forEach(function (i) { i.addEventListener('input', sync); });
  vouches.forEach(function (v) { v.addEventListener('change', sync); });

  form.addEventListener('click', function (e) {
    var step = e.target.closest('[data-step]');
    var set = e.target.closest('[data-set]');
    var input = (step || set) && (step || set).closest('.st').querySelector('.st__in');
    if (!input) return;
    if (step) {
      input.value = String(Math.max(0, (parseInt(input.value, 10) || 0) + parseInt(step.dataset.step, 10)));
    } else {
      input.value = set.dataset.set;
    }
    sync();
  });

  document.querySelectorAll('[data-filter]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      document.querySelectorAll('[data-filter]').forEach(function (c) { c.classList.toggle('is-on', c === chip); });
      state.filter = chip.dataset.filter;
      // Keep the choice in the URL so a reload, the back button and a shared link all
      // land on the same view - without a round trip to do it.
      var url = new URL(window.location.href);
      if (state.filter === 'all') url.searchParams.delete('filter');
      else url.searchParams.set('filter', state.filter);
      window.history.replaceState({}, '', url);
      apply();
    });
  });

  if (search) {
    search.addEventListener('input', function (e) {
      state.q = e.target.value.trim().toLowerCase();
      apply();
    });
  }

  // Bulk moves: the point of filtering to a set is being able to act on all of it.
  var fixall = document.getElementById('fixall');
  if (fixall) fixall.addEventListener('click', function () {
    cards.forEach(function (c) {
      if (c.dataset.drift !== '1' || !c.dataset.lowest) return;
      c.querySelector('.st__in').value = c.dataset.lowest;
    });
    sync();
  });

  var vouchall = document.getElementById('vouchall');
  if (vouchall) vouchall.addEventListener('click', function () {
    vouches.forEach(function (v) { v.checked = true; });
    sync();
  });

  apply();
  sync();
})();`,
  });
}

/**
 * Product view: the seller's own catalogue, with each channel's listing beside it.
 *
 * The marketplaces only know isolated SKUs. Grouping by the master catalogue is what
 * makes "Moringa Powder, three sizes" visible again, and what lets a bundle be shown
 * against the components it is actually assembled from.
 */
export function renderProducts({ catalog, ledger, plan, errors, range, shopeeShop, generatedAt, csrf, flash, selected, images = {}, user = null, listing = null, creating = false, duplicateOf = null, shopifyAdmin = null }) {
  const live = new Map(catalog.skus.map((e) => [e.sku, e]));
  const stockOf = (sku) => {
    const entry = live.get(sku);
    if (!entry) return null;
    const values = [entry.tiktok?.qty, entry.shopee?.qty].filter((v) => typeof v === 'number');
    return values.length > 0 ? Math.min(...values) : null;
  };

  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}">`;

  // The sync plan lived on its own tab that showed the same SKUs twice. It belongs here,
  // as a single bar that only appears when there is something to do.
  // The ledger's old review bar is gone: the stock follower writes the master figure to
  // every channel on its own, so there is no plan waiting here for anybody to approve.
  const syncBar = '';

  if (creating) {
    return shell({ user, csrf, title: 'Add product', range, errors, shopeeShop, generatedAt, view: 'products',
      hideRangeControls: true, flash, body: productForm({ catalog, csrf, duplicateOf }), style: PF_STYLE, script: PF_SCRIPT });
  }

  const detail = selected ? findProduct(selected) : null;
  if (detail) {
    return shell({ user,
      csrf,
      title: detail.name,
      range, errors, shopeeShop, generatedAt,
      view: 'products',
      hideRangeControls: true,
      flash,
      stale: Boolean(catalog.stale),
      staleSince: catalog.savedAt ? wibStamp(catalog.savedAt) : null,
      kpis: '',
      body: productDetail({ product: detail, live, ledger, stockOf, csrf, plan, picture: images[detail.sku] ?? images[selected] ?? null, images, listing, templates: { tiktok: exampleListings(catalog, 'tiktok'), shopee: exampleListings(catalog, 'shopee') }, shopifyAdmin }),
      style: PF_STYLE,
      script: PF_SCRIPT,
    });
  }

  // Which channels could not be read at all. Counts derived from a partial catalogue
  // are not facts, so they are withheld rather than shown as if complete.
  const blindTo = [];
  if (errors.tiktok) blindTo.push('Tokopedia + TikTok');
  if (errors.shopee) blindTo.push('Shopee');
  if (errors.shopify) blindTo.push('Shopify');
  // Hide the Shopify column entirely when the store is not connected, rather than
  // showing an empty one that reads as "no stock there".
  const shopifyOn = catalog.skus.some((e) => e.shopify) || Boolean(errors.shopify);
  const partial = blindTo.length > 0;

  const listedCount = PRODUCTS.filter((p) => live.has(p.sku)).length;
  const missing = PRODUCTS.filter((p) => !live.has(p.sku));
  const drift = partial ? [] : unmapped(catalog.skus).filter((e) => e.tiktok || e.shopee || e.shopify);

  // One table, not one per category: separate tables cannot share column widths, so the
  // numbers drifted out of alignment down the page and the header repeated six times.
  const cell = (product) => {
    const entry = live.get(product.sku);
    const tt = entry?.tiktok?.qty ?? null;
    const sp = entry?.shopee?.qty ?? null;
    const sy = entry?.shopify?.qty ?? null;
    const price = entry?.tiktok?.price ?? entry?.shopee?.price ?? entry?.shopify?.price ?? null;

    return { entry, tt, sp, sy, price };
  };

  // A card grid rather than a table: the table spent most of its width on empty space in
  // the product column, so 23 products needed twice the scrolling they deserve.
  const cards = groupProducts()
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => {
        // Products standing alone lead, families with a heading follow: a lone card after
        // a family reads as one more of its variants (the Discovery Pack looked like a
        // fourth Ritual Set).
        const size = (p) => group.items.filter((q) => familyOf(q) === familyOf(p)).length;
        const grouped = (p) => size(p) > 1 && size(p) < group.items.length;
        if (grouped(a) !== grouped(b)) return grouped(a) ? 1 : -1;
        if (familyOf(a) !== familyOf(b)) return familyOf(a).localeCompare(familyOf(b));
        if (a.name !== b.name) return a.name.localeCompare(b.name);
        // Sizes read in numeric order, not alphabetic: 45 before 180.
        const na = Number((String(a.variant ?? '').match(/\d+/) ?? [])[0]);
        const nb = Number((String(b.variant ?? '').match(/\d+/) ?? [])[0]);
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return String(a.variant ?? '').localeCompare(String(b.variant ?? ''));
      }),
    }))
    .flatMap((group) => [
      `<h3 class="grp">${escape(group.label)}<span class="grp__n">${group.items.length}</span></h3>`,
      ...group.items.flatMap((product, index, items) => {
        /*
         * Variants of one product sit under its name, the way the stock tab reads.
         *
         * The three Inside Out protocols and the three Ritual Set + Powder sizes were six
         * cards in a row with nothing saying which belonged together. A family of one gets
         * no heading - it would only repeat the card's own name - and neither does a family
         * that is the whole category, which the category heading already names.
         */
        const family = familyOf(product);
        const size = items.filter((p) => familyOf(p) === family).length;
        const first = index === 0 || familyOf(items[index - 1]) !== family;
        const heading = size > 1 && size < items.length && first
          ? `<h4 class="grp grp--fam">${escape(family)}<span class="grp__n">${size} variants</span></h4>`
          : '';
        return [heading, cardFor(product)];
      }),
    ])
    .join('');

  function cardFor(product) {
    // No status tags and no flag, on request: these are display figures rather than a
    // warehouse count, so a card has nothing to warn about. The three numbers say it all.
    const { tt, sp, sy, price } = cell(product);
    const qty = (value, failed) =>
      failed ? '<span class="stop">?</span>'
      : value === null ? '<span class="dim">&mdash;</span>'
      : `<b>${value}</b>`;

    const picture = images[product.sku];
    const entry = live.get(product.sku);
    // Where it stands on each channel, for the dots and for the status filters.
    const st = (key) => (entry?.[key]?.rows?.length ? 'live'
      : (entry?.[`${key}_ignored`] ?? entry?.[key]?.ignored ?? []).some((r) => r.status !== 'DELETED') ? 'off' : 'none');
    const states = { tiktok: st('tiktok'), shopee: st('shopee'), shopify: st('shopify') };
    const href = `?view=products&sku=${encodeURIComponent(product.sku)}`;
    return `<div class="card" data-sku="${escape(product.sku)}" data-st="${Object.entries(states).map(([k, v]) => `${k}:${v}`).join(' ')}">
      <label class="card__pick"><input type="checkbox" data-pick value="${escape(product.sku)}" aria-label="Select ${escape(product.name)}${product.variant ? ` ${escape(product.variant)}` : ''}"></label>
      <a class="card__link" href="${href}">
      ${picture?.thumb
        ? `<img class="card__img" src="${escape(picture.thumb)}" alt="${escape(picture.alt || product.name)}" loading="lazy" width="240" height="180" decoding="async">`
        : '<span class="card__img card__img--none" aria-hidden="true">no image</span>'}
      <span class="card__top">
        <span class="card__name">${escape(product.name)}${product.variant ? ` <span class="note">${escape(product.variant)}</span>` : ''}</span>
        ${isBundle(product) ? '<span class="badge badge--b">bundle</span>' : ''}
        ${product.gift ? '<span class="badge">gift</span>' : ''}
      </span>
      <span class="card__sku mono">${escape(product.sku)}</span>
      <span class="card__stock mono">
        <span class="qty"><i>Tokped</i>${qty(tt, errors.tiktok)}</span>
        <span class="qty"><i>Shopee</i>${qty(sp, errors.shopee)}</span>
        ${shopifyOn ? `<span class="qty"><i>Shopify</i>${qty(sy, errors.shopify)}</span>` : ''}
      </span>
      <span class="card__foot">
        <span class="mono">${price === null ? '<span class="dim">&mdash;</span>' : escape(rupiah(price))}</span>
        <span class="card__dots" aria-label="Channel status">${[['tiktok', 'Tokopedia + TikTok'], ['shopee', 'Shopee'], ['shopify', 'Shopify']].map(([k, label]) =>
          `<i class="dot dot--${states[k]}" title="${label}: ${states[k] === 'live' ? 'live' : states[k] === 'off' ? 'off' : 'none yet'}"></i>`).join('')}</span>
      </span>
      </a>
    </div>`;
  }

  /*
   * Filters by where a product stands, the questions an omnichannel list answers first:
   * what is not on Shopee yet, what is switched off somewhere.
   */
  const FILTERS = [['all', 'All'], ['everywhere', 'Live everywhere'], ['no-tiktok', 'Not on Tokopedia/TikTok'],
    ['no-shopee', 'Not on Shopee'], ['no-shopify', 'Not on Shopify'], ['off', 'Some switched off']];
  const toolbar = `<div class="pl__bar">
      <div class="pl__filters" role="group" aria-label="Filter channel status">${FILTERS.map(([k, label], i) =>
        `<button class="chip${i === 0 ? ' is-on' : ''}" type="button" data-filter="${k}" aria-pressed="${i === 0}">${label}</button>`).join('')}</div>
      <div class="pl__view" role="group" aria-label="View">
        <button class="pl__vbtn is-on" type="button" data-view="grid" aria-pressed="true" title="Grid">${svg('grid')}<span class="visually-hidden">Grid</span></button>
        <button class="pl__vbtn" type="button" data-view="table" aria-pressed="false" title="Table">${svg('list')}<span class="visually-hidden">Table</span></button>
      </div>
    </div>`;

  /*
   * What a selection can do, all at once. Each action asks for its one value, confirms
   * with the number it will write, and answers with how many listings it reached.
   */
  // Shopify is edited in Shopify, so no bulk action offers it.
  const CH = [['tiktok', 'Tokopedia + TikTok'], ['shopee', 'Shopee']];
  const chSelect = (name) => `<select name="${name}" aria-label="Channel">${CH.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>`;
  const chBoxes = () => `<span class="bk__chs">${CH.map(([k, l]) => `<label><input type="checkbox" name="channel" value="${k}" checked><span>${l}</span></label>`).join('')}</span>`;
  const bulkForm = (action, label, inner, confirmText) => `<form class="bk__f" method="post" data-bulk="${action}" data-confirm="${escape(confirmText)}" hidden>
      <input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="action" value="${action}">${inner}
      <button class="pf__primary" type="submit">${label}</button><button class="pf__ghost" type="button" data-bulk-close>Cancel</button></form>`;
  const bulkBar = `<div class="bk" data-bk hidden role="region" aria-label="Actions for the selected products">
      <div class="bk__row">
        <span class="bk__n" aria-live="polite"><b data-bk-n>0</b> selected</span>
        <button class="bk__btn" type="button" data-bulk-open="bulk_price">Change price</button>
        <button class="bk__btn" type="button" data-bulk-open="bulk_stock">Set master stock</button>
        <button class="bk__btn" type="button" data-bulk-open="bulk_active_off">Deactivate</button>
        <button class="bk__btn" type="button" data-bulk-open="bulk_active_on">Activate</button>
        <button class="bk__btn" type="button" data-bulk-open="bulk_publish">Publish</button>
        <button class="bk__btn bk__btn--bad" type="button" data-bulk-open="bulk_remove">Remove from list</button>
        <span class="pe__grow"></span>
        <button class="bk__btn" type="button" data-bk-clear>Clear selection</button>
      </div>
      ${bulkForm('bulk_price', 'Set price', `<label class="bk__in"><span>Price (Rp)</span><input name="price" type="number" min="100" step="1" inputmode="numeric" required class="mono"></label>${chBoxes()}`, 'Set the price to Rp{price} for {n} products on the selected channels?')}
      ${bulkForm('bulk_stock', 'Set stock', `<label class="bk__in"><span>Master stock</span><input name="qty" type="number" min="0" step="1" inputmode="numeric" required class="mono"></label>`, 'Set the master stock of {n} products to {qty}? All channels will follow it.')}
      ${bulkForm('bulk_active', 'Deactivate', `<input type="hidden" name="active" value="0"><label class="bk__in"><span>On channel</span>${chSelect('channel')}</label>`, 'Deactivate {n} products on the selected channels? They can be reactivated.').replace('data-bulk="bulk_active"', 'data-bulk="bulk_active_off"')}
      ${bulkForm('bulk_active', 'Activate', `<input type="hidden" name="active" value="1"><label class="bk__in"><span>On channel</span>${chSelect('channel')}</label>`, 'Reactivate {n} products on the selected channels?').replace('data-bulk="bulk_active"', 'data-bulk="bulk_active_on"')}
      ${bulkForm('bulk_publish', 'Publish', `<label class="bk__in"><span>To channel</span>${chSelect('channel')}</label><label class="bk__chk"><input type="checkbox" name="mode" value="draft"><span>As draft</span></label>`, 'Publish {n} products to the selected channels using the existing listing content & photos?')}
      ${bulkForm('bulk_remove', 'Remove from list', '<span class="bk__note">Marketplace listings are not touched; can be restored.</span>', 'Remove {n} products from the list? They can be restored.')}
    </div>`;

  const groups = `${toolbar}<div class="cards" id="rows">${cards}</div>${bulkBar}`;

  const driftNote = drift.length > 0
    ? `<p class="sec">Live but not in the master data</p>
       <div class="scroll"><table>
         <thead><tr><th>SKU</th><th>Listing title</th><th class="num">Tokped</th><th class="num">Shopee</th><th class="num">Shopify</th></tr></thead>
         <tbody>${drift.map((e) => `<tr>
           <td class="mono nowrap">${escape(e.sku)}</td>
           <td>${escape(e.title)}</td>
           <td class="num mono">${e.tiktok?.qty ?? '&mdash;'}</td>
           <td class="num mono">${e.shopee?.qty ?? '&mdash;'}</td>
           <td class="num mono">${e.shopify?.qty ?? '&mdash;'}</td>
         </tr>`).join('')}</tbody>
       </table></div>`
    : '';

  return shell({ user,
    style: PF_STYLE,
    csrf,
    title: 'Products',
    range, errors, shopeeShop, generatedAt,
    view: 'products',
    hideRangeControls: true,
    flash,
    stale: Boolean(catalog.stale),
    staleSince: catalog.savedAt ? wibStamp(catalog.savedAt) : null,
    kpis: `<div class="strip">
      ${stat('Master products', String(PRODUCTS.length))}
      ${stat('Already live', partial ? '?' : String(listedCount))}
      ${stat('Not live yet', partial ? '?' : String(missing.length), missing.length > 0 && !partial ? 'flag' : '')}
      ${stat('Outside master', partial ? '?' : String(drift.length))}
      <span class="strip__grow"></span>
      <input class="search" id="q" type="search" aria-label="Search product or SKU" placeholder="Search product or SKU...">
      <a class="cta" href="?view=products&amp;new=1">${svg('plus')}<span>Add product</span></a>
    </div>`,
    body: `${syncBar}${groups}${removedNote(csrf)}${driftNote}
      <div class="foot">
        <span id="shown"></span>
        <span>Click a card to view and edit the data on each channel.</span>
      </div>`,
    script: `
(function () {
  var rows = Array.prototype.slice.call(document.querySelectorAll('#rows .card'));
  var groups = Array.prototype.slice.call(document.querySelectorAll('#rows .grp'));
  var shown = document.getElementById('shown');
  var search = document.getElementById('q');
  var grid = document.getElementById('rows');
  var state = { q: '', filter: 'all' };
  var KEYS = ['tiktok', 'shopee', 'shopify'];

  function standing(row) {
    var map = {};
    (row.dataset.st || '').split(' ').forEach(function (p) { var kv = p.split(':'); map[kv[0]] = kv[1]; });
    return map;
  }
  function passes(row) {
    var st = standing(row);
    switch (state.filter) {
      case 'everywhere': return KEYS.every(function (k) { return st[k] === 'live'; });
      case 'no-tiktok': return st.tiktok !== 'live';
      case 'no-shopee': return st.shopee !== 'live';
      case 'no-shopify': return st.shopify !== 'live';
      case 'off': return KEYS.some(function (k) { return st[k] === 'off'; });
      default: return true;
    }
  }

  function apply() {
    var n = 0;
    rows.forEach(function (row) {
      var text = row.textContent.toLowerCase();
      var ok = (state.q === '' || text.indexOf(state.q) !== -1) && passes(row);
      row.hidden = !ok;
      if (ok) n++;
    });
    // A heading with nothing under it is noise, so it hides with its rows. A category
    // reaches to the next category, over its families' headings; a family reaches only
    // to the next heading of either kind. Only cards count as something under it.
    groups.forEach(function (grp) {
      var family = grp.classList.contains('grp--fam');
      var any = false;
      for (var el = grp.nextElementSibling; el; el = el.nextElementSibling) {
        if (el.classList.contains('grp') && (family || !el.classList.contains('grp--fam'))) break;
        if (el.classList.contains('card') && !el.hidden) { any = true; break; }
      }
      grp.hidden = !any;
    });
    shown.textContent = n + ' products';
  }

  search.addEventListener('input', function (e) {
    state.q = e.target.value.trim().toLowerCase();
    apply();
  });

  document.querySelectorAll('[data-filter]').forEach(function (chip) {
    chip.addEventListener('click', function () {
      state.filter = chip.dataset.filter;
      document.querySelectorAll('[data-filter]').forEach(function (c) {
        var on = c === chip;
        c.classList.toggle('is-on', on);
        c.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      apply();
    });
  });

  // Grid or table, remembered per browser.
  var VIEW = 'omni-products-view';
  function setView(v) {
    grid.classList.toggle('is-table', v === 'table');
    document.querySelectorAll('[data-view]').forEach(function (b) {
      var on = b.dataset.view === v;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    try { localStorage.setItem(VIEW, v); } catch (e) {}
  }
  document.querySelectorAll('[data-view]').forEach(function (b) { b.addEventListener('click', function () { setView(b.dataset.view); }); });
  try { if (localStorage.getItem(VIEW) === 'table') setView('table'); } catch (e) {}

  // Selection and the bulk bar.
  var bar = document.querySelector('[data-bk]');
  var count = document.querySelector('[data-bk-n]');
  function picked() { return Array.prototype.filter.call(document.querySelectorAll('[data-pick]'), function (c) { return c.checked; }); }
  function sync() {
    var list = picked();
    rows.forEach(function (row) { var c = row.querySelector('[data-pick]'); row.classList.toggle('is-picked', Boolean(c && c.checked)); });
    grid.classList.toggle('is-picking', list.length > 0);
    bar.hidden = list.length === 0;
    count.textContent = list.length;
  }
  grid.addEventListener('change', function (e) { if (e.target.matches('[data-pick]')) sync(); });
  document.querySelector('[data-bk-clear]').addEventListener('click', function () {
    document.querySelectorAll('[data-pick]').forEach(function (c) { c.checked = false; });
    closeForms(); sync();
  });
  function closeForms() {
    bar.querySelectorAll('[data-bulk]').forEach(function (f) { f.hidden = true; });
    bar.querySelectorAll('[data-bulk-open]').forEach(function (b) { b.classList.remove('is-on'); });
  }
  bar.querySelectorAll('[data-bulk-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var f = bar.querySelector('[data-bulk="' + btn.dataset.bulkOpen + '"]');
      var open = f.hidden;
      closeForms();
      if (open) { f.hidden = false; btn.classList.add('is-on'); var first = f.querySelector('input:not([type=hidden]), select'); if (first) first.focus(); }
    });
  });
  bar.querySelectorAll('[data-bulk-close]').forEach(function (b) { b.addEventListener('click', closeForms); });
  // Before the confirmation reads it: the chosen SKUs travel as fields, and the question
  // quotes the count and the value it will write.
  bar.querySelectorAll('[data-bulk]').forEach(function (f) {
    f.addEventListener('submit', function () {
      f.querySelectorAll('input[name="sku"]').forEach(function (i) { i.remove(); });
      picked().forEach(function (c) {
        var i = document.createElement('input');
        i.type = 'hidden'; i.name = 'sku'; i.value = c.value; f.appendChild(i);
      });
      var text = f.dataset.confirmTemplate || f.dataset.confirm;
      f.dataset.confirmTemplate = text;
      var price = f.querySelector('[name=price]'); var qty = f.querySelector('[name=qty]');
      f.dataset.confirm = text.replace('{n}', picked().length)
        .replace('{price}', price ? Number(price.value || 0).toLocaleString('id-ID') : '')
        .replace('{qty}', qty ? qty.value : '');
    }, true);
  });
  apply();
})();`,
  });
}

/** One product: what each channel holds, and the controls to change it. */
/* ------------------------------------------------------------- product catalogue */

const CATEGORY_OPTIONS = (current) => Object.entries(CATEGORIES)
  .map(([key, label]) => `<option value="${key}" ${key === current ? 'selected' : ''}>${escape(label)}</option>`).join('');

/** Families already in use, offered as suggestions so a new variant joins its siblings. */
const familyList = () => [...new Set(PRODUCTS.map((p) => familyOf(p)))].sort()
  .map((f) => `<option value="${escape(f)}"></option>`).join('');

const partOptions = (selected, exclude) => PRODUCTS.filter((p) => p.sku !== exclude && !isBundle(p))
  .map((p) => `<option value="${escape(p.sku)}" ${p.sku === selected ? 'selected' : ''}>${escape(p.name)}${p.variant ? ` · ${escape(p.variant)}` : ''}</option>`).join('');

/**
 * The master's own facts, as fields. Shared by the new-product form and a product's page,
 * so both say the same thing the same way.
 */
function masterFields(product = null, { idPrefix = 'm', fresh = false } = {}) {
  // `fresh`: a form for a new product, even when filled from another (a duplicate).
  const locked = Boolean(product?.sku) && !fresh;
  const parts = product?.components?.length ? product.components : [];
  const partRow = (part = { sku: '', qty: 1 }) => `<div class="pf__part" data-part>
      <label class="visually-hidden" for="${idPrefix}-ps-${part.sku || 'new'}">Product</label>
      <select name="part_sku" id="${idPrefix}-ps-${part.sku || 'new'}"><option value="">Choose a product…</option>${partOptions(part.sku, product?.sku)}</select>
      <label class="visually-hidden" for="${idPrefix}-pq-${part.sku || 'new'}">Quantity</label>
      <input name="part_qty" id="${idPrefix}-pq-${part.sku || 'new'}" type="number" min="1" max="99" step="1" value="${part.qty}" inputmode="numeric">
      <button class="pf__x" type="button" data-part-remove aria-label="Remove bundle content row">${svg('x')}</button>
    </div>`;
  return `<div class="pf__grid">
      <label class="pf__f"><span>SKU <i aria-hidden="true">*</i></span>
        <input name="sku" required pattern="[A-Za-z0-9][A-Za-z0-9+&amp;._\\-]{1,49}" maxlength="50" autocomplete="off" spellcheck="false"
          value="${escape(product?.sku ?? '')}" ${locked ? 'readonly aria-readonly="true"' : 'autofocus'} class="mono" placeholder="e.g. OMC-360-001">
        <small>${locked ? 'The SKU cannot be changed: it ties together orders, stock and invoices.' : 'Used as the seller SKU on all channels.'}</small></label>
      <label class="pf__f"><span>Category <i aria-hidden="true">*</i></span>
        <select name="category" required data-category>${CATEGORY_OPTIONS(product?.category ?? 'capsules')}</select></label>
      <label class="pf__f"><span>Product name <i aria-hidden="true">*</i></span>
        <input name="name" required maxlength="120" value="${escape(product?.name ?? '')}" placeholder="e.g. Moringa Capsules"></label>
      <label class="pf__f"><span>Variant</span>
        <input name="variant" maxlength="80" value="${escape(product?.variant ?? '')}" placeholder="e.g. 360 caps"></label>
      <label class="pf__f"><span>Family</span>
        <input name="family" list="${idPrefix}-families" maxlength="120" value="${escape(product?.family ?? '')}" placeholder="empty = same as the name">
        <datalist id="${idPrefix}-families">${familyList()}</datalist>
        <small>Products in the same family are grouped in the list.</small></label>
      <label class="pf__f"><span>SKU aliases</span>
        <input name="aliases" maxlength="400" value="${escape((product?.aliases ?? []).join(', '))}" class="mono" placeholder="OMC360, 1731…">
        <small>Other spellings for the same product on other channels, separated by commas.</small></label>
      <div class="pf__f pf__f--wide"><span>Bundle contents</span>
        <div class="pf__parts" data-parts>${parts.map(partRow).join('')}</div>
        <template data-part-template>${partRow()}</template>
        <button class="pf__add" type="button" data-part-add>${svg('plus')}<span>Add content</span></button>
        <small>Leave empty for a single product.</small></div>
      <label class="pf__check"><input type="checkbox" name="gift" value="1" ${product?.gift ? 'checked' : ''}><span>Free gift, not sold separately</span></label>
    </div>`;
}

/** A product's master facts on its own page, with the way out of the catalogue. */
function masterEditor(product, csrf) {
  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
  return `<p class="sec">Data master</p>
    <form class="pf pf--inline" method="post" data-confirm="Save master data ${escape(product.sku)}?">
      ${hidden}
      <input type="hidden" name="action" value="product_master">
      <input type="hidden" name="back" value="?view=products&amp;sku=${encodeURIComponent(product.sku)}">
      ${masterFields(product, { idPrefix: 'me' })}
      <div class="pf__go">
        <button class="pf__ghost" type="submit" form="pf-remove">${svg('trash')}<span>Remove from list</span></button>
        <button class="pf__primary" type="submit">Save master data</button>
      </div>
    </form>
    <form id="pf-remove" method="post" hidden data-confirm="Remove ${escape(product.sku)} from the product list? Marketplace listings are not touched, old orders stay readable, and the product can be restored.">
      ${hidden}
      <input type="hidden" name="action" value="product_remove">
      <input type="hidden" name="sku" value="${escape(product.sku)}">
      <input type="hidden" name="removed" value="1">
    </form>`;
}

/** Products taken out of the list, each one press from coming back. */
function removedNote(csrf) {
  const gone = allProducts().filter((p) => isRemoved(p.sku));
  if (gone.length === 0) return '';
  return `<details class="pf-gone">
      <summary>${gone.length} products removed from the list</summary>
      <ul>${gone.map((p) => `<li><span>${escape(p.name)}${p.variant ? ` <span class="note">${escape(p.variant)}</span>` : ''} <span class="mono dim">${escape(p.sku)}</span></span>
        <form method="post"><input type="hidden" name="csrf" value="${escape(csrf)}"><input type="hidden" name="action" value="product_remove">
          <input type="hidden" name="sku" value="${escape(p.sku)}"><input type="hidden" name="removed" value="0">
          <button class="pf__ghost" type="submit">${svg('check2')}<span>Restore</span></button></form></li>`).join('')}</ul>
    </details>`;
}

/** Live listings on a channel, one per listing, as examples a new listing can copy. */
function exampleListings(catalog, channel) {
  const seen = new Map();
  for (const entry of catalog?.skus ?? []) {
    for (const row of entry[channel]?.rows ?? []) {
      const id = channel === 'tiktok' ? row.productId : row.itemId;
      if (!id) continue;
      // One listing can carry several SKUs (the capsules listing holds 90, 180 and 270);
      // every one is remembered, so a duplicate of any of them finds its own listing.
      const known = seen.get(String(id));
      if (known) { if (!known.skus.includes(entry.sku)) known.skus.push(entry.sku); continue; }
      seen.set(String(id), { id, title: row.title ?? entry.title, sku: entry.sku, skus: [entry.sku], category: findProduct(entry.sku)?.category ?? '' });
    }
  }
  return [...seen.values()].sort((a, b) => String(a.title).localeCompare(String(b.title)));
}

/**
 * A new product, and its listings on the channels ticked.
 *
 * Three steps on one page, in the order somebody thinks them: what it is, what the
 * listing says, where it goes. The marketplace-only requirements - category, attributes,
 * brand, logistics, certificates - come from an example listing picked per channel,
 * defaulted to one of the same kind, so nobody has to know Shopee's category tree.
 */
function productForm({ catalog, csrf, duplicateOf = null }) {
  // A duplicate starts from its source: same kind, same family, same listing text and box,
  // the source's own listing as the example, and its pictures unless replaced. SKU and
  // variant are left empty - they are what makes it a different product.
  const src = duplicateOf ? findProduct(duplicateOf.sku) : null;
  const srcL = duplicateOf?.listing?.data ?? null;
  const srcEntry = src ? catalog.skus.find((e) => e.sku === src.sku) : null;
  const seed = src ? { ...src, sku: '', variant: '', aliases: [], family: src.family ?? src.name } : null;
  const listings = (channel) => exampleListings(catalog, channel);
  const channelCard = (key, label, note, options) => {
    const list = options ?? [];
    const usable = key === 'shopify' || list.length > 0;
    return `<div class="pf__ch${usable ? '' : ' is-off'}" data-ch="${key}">
      <label class="pf__chhead"><input type="checkbox" name="channel" value="${key}" ${usable ? 'checked' : 'disabled'} data-ch-toggle>
        <span class="pf__chname">${label}</span></label>
      <p class="pf__chnote">${note}</p>
      ${options ? `<label class="pf__f"><span>Copy category &amp; attributes from</span>
        <select name="template_${key}" data-template ${src ? 'data-fixed' : ''}>${list.map((l) => `<option value="${escape(String(l.id))}" data-category="${escape(l.category)}" ${src && l.skus.includes(src.sku) ? 'selected' : ''}>${escape(String(l.title).slice(0, 90))}</option>`).join('')}</select></label>` : ''}
    </div>`;
  };
  return `<a class="pf-back" href="${src ? `?view=products&amp;sku=${encodeURIComponent(src.sku)}` : '?view=products'}">${svg('chevL')}<span>${src ? escape(src.name) : 'Products'}</span></a>
  ${src ? `<p class="pf__dup">Duplicate of <b>${escape(src.name)}${src.variant ? ` ${escape(src.variant)}` : ''}</b> <span class="mono dim">${escape(src.sku)}</span>. Fill in a new SKU and variant; the rest is already copied.</p>` : ''}
  <form class="pf" method="post" enctype="multipart/form-data" novalidate data-pf
        data-confirm="Create a new product on the selected channels?">
    <input type="hidden" name="csrf" value="${escape(csrf)}">
    <input type="hidden" name="action" value="product_create">
    <input type="hidden" name="back" value="?view=products&amp;new=1">
    <div class="pf__err" role="alert" aria-live="assertive" hidden data-pf-err></div>

    <section class="pf__step" aria-labelledby="pf-s1">
      <header><span class="pf__n" aria-hidden="true">1</span><h2 id="pf-s1">Product</h2><p>How the dashboard knows this product: for stock, orders, invoices and labels.</p></header>
      ${masterFields(seed, { idPrefix: 'pn', fresh: true })}
    </section>

    <section class="pf__step" aria-labelledby="pf-s2">
      <header><span class="pf__n" aria-hidden="true">2</span><h2 id="pf-s2">Listing</h2><p>What buyers see. The same for all selected channels.</p></header>
      <div class="pf__grid">
        <label class="pf__f pf__f--wide"><span>Listing title <i aria-hidden="true">*</i></span>
          <input name="title" required minlength="5" maxlength="255" data-listing placeholder="TREELOGY - Organic Moringa Capsules | Kapsul Daun Kelor Premium" value="${escape(srcL?.title ?? '')}">
          <small data-count="title">${(srcL?.title ?? '').length} / 255</small></label>
        <label class="pf__f pf__f--wide"><span>Description <i aria-hidden="true">*</i></span>
          <textarea name="description" required minlength="20" rows="8" data-listing placeholder="Benefits, contents, how to use, storage, certification…">${escape(srcL?.description ?? '')}</textarea>
          <small>Separate paragraphs with a blank line.</small></label>
        <label class="pf__f"><span>Price (Rp) <i aria-hidden="true">*</i></span>
          <input name="price" type="number" required min="100" step="1" inputmode="numeric" data-listing class="mono" placeholder="525000" value="${escape(String(srcEntry?.tiktok?.price ?? srcEntry?.shopee?.price ?? srcEntry?.shopify?.price ?? ''))}"></label>
        <label class="pf__f"><span>Initial stock <i aria-hidden="true">*</i></span>
          <input name="stock" type="number" required min="1" max="99999" step="1" inputmode="numeric" data-listing class="mono" value="150">
          <small>Becomes the master stock; all channels follow it.</small></label>
        <label class="pf__f"><span>Parcel weight (grams) <i aria-hidden="true">*</i></span>
          <input name="weightGram" type="number" required min="1" step="1" inputmode="numeric" data-listing class="mono" placeholder="600" value="${srcL?.weightGram ?? ''}"></label>
        <div class="pf__f"><span>Parcel dimensions (cm) <i aria-hidden="true">*</i></span>
          <div class="pf__dims">
            <input name="dimL" type="number" min="1" step="1" inputmode="numeric" aria-label="Length (cm)" placeholder="L" data-dim class="mono" value="${srcL?.dims?.l ?? ''}">
            <input name="dimW" type="number" min="1" step="1" inputmode="numeric" aria-label="Width (cm)" placeholder="W" data-dim class="mono" value="${srcL?.dims?.w ?? ''}">
            <input name="dimH" type="number" min="1" step="1" inputmode="numeric" aria-label="Height (cm)" placeholder="H" data-dim class="mono" value="${srcL?.dims?.h ?? ''}">
          </div>
          <small>Required for Tokopedia/TikTok and Shopee.</small></div>
        <div class="pf__f pf__f--wide"><span>Photos <i aria-hidden="true">*</i></span>
          <label class="pf__drop" data-drop>
            <input name="images" type="file" accept="image/jpeg,image/png" multiple data-images>
            ${svg('image')}<b>Choose or drag photos here</b><small>1-9 JPG/PNG photos, up to 10 MB each. The first photo is the main one.</small>
          </label>
          <div class="pf__thumbs" data-thumbs aria-live="polite"></div>
          ${srcL?.images?.length ? `<label class="pf__check pf__reuse"><input type="checkbox" name="photos_from" value="${escape(src.sku)}" checked data-reuse>
            <span>Use the ${Math.min(9, srcL.images.length)} photos of ${escape(src.name)} if there are no new photos</span></label>
            <div class="pe__pics">${srcL.images.slice(0, 9).map((u, i) => `<figure><img src="${escape(u)}" alt="" width="84" height="84" loading="lazy">${i === 0 ? '<figcaption>Main</figcaption>' : ''}</figure>`).join('')}</div>` : ''}</div>
      </div>
    </section>

    <section class="pf__step" aria-labelledby="pf-s3">
      <header><span class="pf__n" aria-hidden="true">3</span><h2 id="pf-s3">Channels</h2><p>Untick the channels you do not use. With no channel, the product only goes into the master. Shopify products are created directly in Shopify; once the SKU matches, the dashboard links it by itself.</p></header>
      <div class="pf__chs">
        ${channelCard('tiktok', 'Tokopedia + TikTok', 'Goes live on Tokopedia and TikTok Shop at once. The BPOM certificate is copied from the sample listing.', listings('tiktok'))}
        ${channelCard('shopee', 'Shopee', 'Shipping service, brand and required attributes are copied from the sample listing.', listings('shopee'))}
      </div>
      <fieldset class="pf__mode"><legend>After creating</legend>
        <label><input type="radio" name="mode" value="live" checked><span><b>Publish now</b><small>Can be bought right away (TikTok still goes through review).</small></span></label>
        <label><input type="radio" name="mode" value="draft"><span><b>Save as draft</b><small>Not visible to buyers: draft on TikTok, inactive on Shopee.</small></span></label>
      </fieldset>
    </section>

    <div class="pf__bar"><a class="pf__ghost" href="?view=products">Cancel</a><button class="pf__primary" type="submit" data-pf-go>Create product</button></div>
  </form>`;
}

const PF_STYLE = `
.pf{display:flex; flex-direction:column; gap:1.1rem; margin-top:1rem}
.pf-back{display:inline-flex; align-items:center; gap:.35rem; min-height:36px; padding:.4rem .8rem .4rem .55rem; font-size:.84rem; font-weight:500;
  color:var(--muted); text-decoration:none; border:1px solid var(--line); border-radius:9px; background:var(--panel); transition:color var(--t-fast), border-color var(--t-fast)}
.pf-back:hover{color:var(--fg); border-color:var(--brand)}
.pf-back:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pf-back .ico{width:16px; height:16px}
.pf--inline{margin:0; padding:1rem}
.pf__step{border:1px solid var(--line); border-radius:var(--radius); background:var(--panel); padding:1.2rem 1.25rem 1.3rem}
.pf__step > header{display:grid; grid-template-columns:auto 1fr; column-gap:.75rem; align-items:center; margin-bottom:1.1rem}
.pf__step > header h2{margin:0; font-size:1rem; font-weight:600}
.pf__step > header p{grid-column:2; margin:.15rem 0 0; font-size:.8rem; color:var(--muted)}
.pf__n{grid-row:span 2; display:inline-grid; place-items:center; width:30px; height:30px; border-radius:50%; font-size:.8rem; font-weight:600;
  background:color-mix(in srgb, var(--brand) 18%, transparent); color:var(--brand); border:1px solid color-mix(in srgb, var(--brand) 40%, transparent)}
.pf__grid{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:1rem 1.1rem}
.pf__f{display:flex; flex-direction:column; gap:.35rem; min-width:0}
.pf__f > span{font-size:.78rem; font-weight:500; color:var(--muted)}
.pf__f > span i{color:var(--cta-a); font-style:normal; margin-left:.15rem}
.pf__f--wide{grid-column:1/-1}
.pf__f small{font-size:.72rem; color:var(--dim); line-height:1.4}
.pf input:not([type=checkbox]):not([type=radio]):not([type=file]), .pf select, .pf textarea{font:inherit; font-size:.9rem; color:var(--fg);
  background:var(--panel-2); border:1px solid var(--line); border-radius:10px; padding:.6rem .75rem; min-height:44px; width:100%;
  transition:border-color var(--t-fast), box-shadow var(--t-fast)}
.pf textarea{resize:vertical; line-height:1.55; min-height:10rem}
.pf input[readonly]{color:var(--muted); background:transparent}
.pf input:focus-visible, .pf select:focus-visible, .pf textarea:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 25%, transparent)}
.pf .is-bad{border-color:var(--bad) !important; box-shadow:0 0 0 3px color-mix(in srgb, var(--bad) 18%, transparent) !important}
.pf__msg{font-size:.72rem; color:var(--bad)}
.pf__dims{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:.5rem}
.pf__parts{display:flex; flex-direction:column; gap:.5rem}
.pf__part{display:grid; grid-template-columns:minmax(0,1fr) 5.5rem 44px; gap:.5rem; align-items:center}
.pf__x{display:inline-grid; place-items:center; width:44px; height:44px; border-radius:10px; border:1px solid var(--line); background:transparent; color:var(--muted); cursor:pointer}
.pf__x:hover{color:var(--bad); border-color:var(--bad)}
.pf__x .ico{width:16px; height:16px}
.pf__add{align-self:flex-start; display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.8rem; min-height:40px; padding:.4rem .8rem;
  border-radius:10px; border:1px dashed var(--line); background:transparent; color:var(--muted); cursor:pointer}
.pf__add:hover{color:var(--fg); border-color:var(--brand)}
.pf__add .ico{width:15px; height:15px}
.pf__check{grid-column:1/-1; display:flex; align-items:center; gap:.55rem; font-size:.85rem; cursor:pointer; min-height:44px}
.pf__check input, .pf__chhead input, .pf__mode input{accent-color:var(--brand); width:18px; height:18px; margin:0}
.pf__drop{position:relative; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:.3rem; text-align:center;
  min-height:8.5rem; padding:1.1rem; border:1.5px dashed var(--line); border-radius:var(--radius-s); background:var(--panel-2); cursor:pointer;
  color:var(--muted); transition:border-color var(--t-fast), background var(--t-fast)}
.pf__drop:hover, .pf__drop.is-over{border-color:var(--brand); background:color-mix(in srgb, var(--brand) 7%, var(--panel-2))}
.pf__drop .ico{width:26px; height:26px; color:var(--brand)}
.pf__drop--s{min-height:6rem; padding:.9rem}
.pf__dup{margin:.8rem 0 0; font-size:.86rem; color:var(--muted)}
.pf__reuse{margin-top:.4rem}
.pf__drop b{font-size:.88rem; color:var(--fg); font-weight:500}
.pf__drop input{position:absolute; inset:0; opacity:0; cursor:pointer}
.pf__drop:focus-within{outline:2px solid var(--brand); outline-offset:2px}
.pf__thumbs{display:flex; flex-wrap:wrap; gap:.55rem}
.pf__thumbs figure{position:relative; margin:0; width:84px}
.pf__thumbs img{width:84px; height:84px; object-fit:cover; border-radius:10px; border:1px solid var(--line); display:block}
.pf__thumbs figcaption{font-size:.66rem; color:var(--dim); margin-top:.2rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.pf__thumbs figure:first-child::after{content:'Main'; position:absolute; top:6px; left:6px; font-size:.6rem; font-weight:600; letter-spacing:.04em;
  padding:.1rem .35rem; border-radius:5px; background:var(--brand); color:#fff}
.pf__chs{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:.8rem}
.pf__ch{display:flex; flex-direction:column; gap:.6rem; padding:.95rem 1rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel-2);
  transition:border-color var(--t-fast), opacity var(--t-fast)}
.pf__ch:has([data-ch-toggle]:checked){border-color:color-mix(in srgb, var(--brand) 55%, var(--line))}
.pf__ch:not(:has([data-ch-toggle]:checked)){opacity:.6}
.pf__ch.is-off{opacity:.45}
.pf__chhead{display:flex; align-items:center; gap:.55rem; cursor:pointer; min-height:32px}
.pf__chname{font-weight:600; font-size:.92rem}
.pf__chnote{margin:0; font-size:.75rem; color:var(--muted); line-height:1.45}
.pf__mode{display:grid; grid-template-columns:repeat(2, minmax(0,1fr)); gap:.75rem; border:0; margin:1rem 0 0; padding:0}
.pf__mode legend{font-size:.78rem; font-weight:500; color:var(--muted); margin-bottom:.5rem; padding:0}
.pf__mode label{display:flex; gap:.65rem; align-items:flex-start; padding:.8rem .9rem; border:1px solid var(--line); border-radius:var(--radius-s); cursor:pointer; background:var(--panel-2)}
.pf__mode label:has(input:checked){border-color:color-mix(in srgb, var(--brand) 55%, var(--line))}
.pf__mode span{display:flex; flex-direction:column; gap:.15rem}
.pf__mode b{font-size:.86rem; font-weight:600}
.pf__mode small{font-size:.74rem; color:var(--muted)}
.pf__bar{position:sticky; bottom:0; z-index:5; display:flex; justify-content:flex-end; gap:.75rem; padding:.9rem 1rem;
  border:1px solid var(--line); border-radius:var(--radius); background:color-mix(in srgb, var(--panel) 88%, transparent); backdrop-filter:blur(var(--blur))}
.pf__go{display:flex; justify-content:flex-end; gap:.65rem; margin-top:1.1rem}
.pf__primary{font:inherit; font-size:.88rem; font-weight:600; padding:.6rem 1.35rem; min-height:44px; border-radius:999px; cursor:pointer; color:#fff;
  border:1px solid transparent; background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset, 0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent); transition:filter var(--t-base)}
.pf__primary:hover{filter:brightness(1.08)}
.pf__primary[aria-busy="true"]{opacity:.7; cursor:progress}
.pf__ghost{display:inline-flex; align-items:center; gap:.4rem; font:inherit; font-size:.82rem; min-height:44px; padding:.5rem 1rem; border-radius:999px;
  border:1px solid var(--line); background:transparent; color:var(--muted); cursor:pointer; text-decoration:none; transition:color var(--t-fast), border-color var(--t-fast)}
.pf__ghost:hover{color:var(--fg); border-color:var(--muted)}
.pf__ghost .ico{width:15px; height:15px}
.pf__primary:focus-visible, .pf__ghost:focus-visible, .pf__add:focus-visible, .pf__x:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
.pf__err{padding:.8rem 1rem; border-radius:var(--radius-s); border:1px solid color-mix(in srgb, var(--bad) 45%, var(--line));
  background:color-mix(in srgb, var(--bad) 10%, var(--panel)); color:var(--fg); font-size:.84rem}
.pf-gone{margin:1.25rem 1rem 0; font-size:.84rem}
.pf-gone summary{cursor:pointer; color:var(--muted); min-height:32px}
.pf-gone ul{list-style:none; margin:.6rem 0 0; padding:0; display:flex; flex-direction:column; gap:.4rem}
.pf-gone li{display:flex; align-items:center; justify-content:space-between; gap:1rem; padding:.45rem .7rem; border:1px solid var(--line); border-radius:10px}
/* The product page: header actions, channel tiles, the one editor. */
.pe__head{display:flex; align-items:center; gap:.6rem; flex-wrap:wrap; margin-bottom:.9rem}
.pe__head form{margin:0}
.pe__grow{flex:1}
.pe__name{font-size:1.05rem}
.pe__chips{display:flex; flex-wrap:wrap; gap:.4rem; margin-top:.55rem}
.pe__chip{display:inline-flex; align-items:center; gap:.4rem; font-size:.74rem; padding:.25rem .6rem; border-radius:999px; border:1px solid var(--line); color:var(--muted)}
.pe__chip i{width:8px; height:8px; border-radius:50%; background:var(--dim)}
.pe__chip--live{color:var(--fg)} .pe__chip--live i{background:var(--good, #6fbf73)}
.pe__chip--off i{background:transparent; border:1.5px solid var(--muted)}
.pe__chip--none{opacity:.7} .pe__chip--none i{background:transparent; border:1.5px dashed var(--dim)}
.cts{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:.75rem; margin:1rem 0; align-items:start}
.ct{display:flex; flex-direction:column; gap:.55rem; padding:.9rem 1rem; border:1px solid var(--line); border-radius:var(--radius-s); background:var(--panel)}
.ct__top{display:flex; align-items:center; gap:.5rem; font-size:.9rem}
.ct__dot{width:9px; height:9px; border-radius:50%; background:var(--dim); flex:none}
.ct--live .ct__dot{background:var(--good, #6fbf73)}
.ct--off .ct__dot{background:transparent; border:1.5px solid var(--muted)}
.ct--none .ct__dot{background:transparent; border:1.5px dashed var(--dim)}
.ct__st{margin-left:auto; font-size:.72rem; color:var(--muted); letter-spacing:.04em; text-transform:uppercase}
.ct__kv{display:flex; gap:1.25rem; margin:0}
.ct__kv dt{font-size:.66rem; color:var(--dim); text-transform:uppercase; letter-spacing:.06em}
.ct__kv dd{margin:.1rem 0 0; font-size:.92rem; font-weight:600}
.ct__held{display:block; font-size:.68rem; font-weight:500; color:var(--dim); font-family:inherit}
.ct__title{margin:0; font-size:.76rem; color:var(--muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis}
.ct__acts{margin-top:.2rem; display:flex; flex-wrap:wrap; gap:.4rem}
.ct__acts form{margin:0}
.ct__btn{display:inline-flex; align-items:center; gap:.35rem; font:inherit; font-size:.78rem; min-height:36px; padding:.35rem .75rem; border-radius:8px; cursor:pointer;
  border:1px solid var(--line); background:transparent; color:var(--muted); list-style:none; transition:color var(--t-fast), border-color var(--t-fast)}
.ct__btn::-webkit-details-marker{display:none}
.ct__btn:hover{color:var(--fg); border-color:var(--muted)}
.ct__btn--go{color:var(--brand); border-color:color-mix(in srgb, var(--brand) 45%, var(--line))}
.ct__btn .ico{width:14px; height:14px}
.ct__btn:focus-visible{outline:2px solid var(--brand); outline-offset:2px}
a.ct__btn{text-decoration:none}
.ct__pub{width:100%}
.ct__pubf{display:flex; flex-direction:column; gap:.6rem; margin-top:.7rem}
.ct__pubf label{display:flex; flex-direction:column; gap:.3rem; font-size:.74rem; color:var(--muted)}
.ct__pubf select{font:inherit; font-size:.84rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.5rem .6rem; min-height:40px}
.ct__pubf .ct__mode{flex-direction:row; align-items:center; gap:.45rem; font-size:.8rem; color:var(--fg)}
.ct__pubf small{font-size:.7rem; color:var(--dim)}
.ct__note{font-size:.74rem; color:var(--dim)}
.ct__need{display:flex; flex-direction:column; gap:.4rem; font-size:.74rem; color:var(--muted)}
.ct__need input{font:inherit; font-size:.84rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:40px; width:100%}
.ct__dims{display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:.4rem}
.ct__fields{display:flex; flex-direction:column; gap:.7rem}
.ct__cat{display:flex; flex-direction:column; gap:.7rem; padding:.75rem; border-radius:var(--radius-s); border:1px solid color-mix(in srgb, var(--brand) 35%, var(--line)); background:color-mix(in srgb, var(--brand) 6%, transparent)}
.ct__catrow{display:flex; gap:.4rem}
.ct__catrow select{flex:1; min-width:0; font:inherit; font-size:.86rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.5rem .6rem; min-height:42px}
.ct__again{display:inline-grid; place-items:center; width:42px; height:42px; flex:none; border-radius:9px; border:1px solid var(--line); background:var(--panel-2); color:var(--muted); cursor:pointer}
.ct__again:hover{color:var(--brand); border-color:var(--brand)}
.ct__again .ico{width:16px; height:16px}
.ct__again.is-busy .ico{animation:ct-spin .9s linear infinite}
@keyframes ct-spin{to{transform:rotate(360deg)}}
.ct__attrs{display:flex; flex-direction:column; gap:.6rem}
.ct__attrs:empty{display:none}
.ct__ah{margin:.1rem 0 0; font-size:.68rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color:var(--muted)}
.ct__a{display:flex; flex-direction:column; gap:.3rem; font-size:.76rem; color:var(--muted)}
.ct__a > b{font-weight:500; color:var(--fg); font-size:.8rem}
.ct__a > b i{font-style:normal; color:var(--bad)}
.ct__a select, .ct__a input[type=text]{font:inherit; font-size:.84rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.45rem .6rem; min-height:40px; width:100%}
.ct__a .ct__pair{display:flex; gap:.4rem} .ct__a .ct__pair select{width:auto}
.ct__chips{display:flex; flex-wrap:wrap; gap:.3rem}
.ct__chips label{display:inline-flex !important; flex-direction:row !important; align-items:center; gap:.3rem !important; font-size:.76rem !important; color:var(--fg) !important; padding:.25rem .6rem; border:1px solid var(--line); border-radius:999px; cursor:pointer; min-height:32px}
.ct__chips label:has(input:checked){border-color:var(--brand); background:color-mix(in srgb, var(--brand) 16%, transparent)}
.ct__chips input{accent-color:var(--brand); margin:0}
.ct__opt{border-top:1px dashed var(--line); padding-top:.5rem}
.ct__opt > summary{cursor:pointer; font-size:.78rem; color:var(--brand); list-style:none}
.ct__opt[open] > summary{margin-bottom:.5rem}
.ct__opt .ct__a + .ct__a{margin-top:.55rem}
.ct__msg{margin:0; font-size:.76rem; color:var(--muted)}
.ct__msg.is-bad{color:var(--bad)}
.ct__adv > summary{cursor:pointer; font-size:.76rem; color:var(--muted); list-style:none}
.ct__adv[open] > summary{margin-bottom:.45rem}
.ct__pubf .ct__f{display:flex; flex-direction:column; gap:.3rem; font-size:.74rem; color:var(--muted)}
.ct__f > span{display:flex; justify-content:space-between; gap:.5rem}
.ct__f em{font-style:normal; color:var(--dim); font-variant-numeric:tabular-nums}
.ct__f em.is-over{color:var(--bad)}
.ct__f input, .ct__f textarea{font:inherit; font-size:.88rem; color:var(--fg); background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding:.5rem .65rem; min-height:42px; width:100%}
.ct__f textarea{resize:vertical; line-height:1.5; min-height:8rem}
.ct__f input:focus-visible, .ct__f textarea:focus-visible{outline:none; border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 22%, transparent)}
.ct__rp{display:flex; align-items:center; background:var(--panel-2); border:1px solid var(--line); border-radius:9px; padding-left:.65rem}
.ct__rp b{font-size:.84rem; color:var(--muted); font-weight:500}
.ct__rp input{border:0; background:none; font-size:1rem; font-weight:600}
.ct__rp:focus-within{border-color:var(--brand); box-shadow:0 0 0 3px color-mix(in srgb, var(--brand) 22%, transparent)}
.ct__rp input:focus-visible{box-shadow:none}
.ct__row{display:grid; grid-template-columns:repeat(auto-fit, minmax(5.5rem, 1fr)); gap:.45rem}
.ct__pics{display:flex; flex-wrap:wrap; gap:.35rem}
.ct__pics img{width:52px; height:52px; object-fit:cover; border-radius:8px; border:1px solid var(--line); background:#fff}
.ct__up{flex-direction:row !important; align-items:center; gap:.45rem !important; font-size:.8rem !important; color:var(--brand) !important; padding:.5rem .7rem; border:1px dashed var(--line); border-radius:9px; cursor:pointer; position:relative}
.ct__up:hover{border-color:var(--brand)}
.ct__up .ico{width:16px; height:16px; flex:none}
.ct__up input{position:absolute; inset:0; opacity:0; cursor:pointer}
.ct__up.has-files{color:var(--fg) !important; border-style:solid; border-color:var(--brand)}
.ct__stock{margin:0; font-size:.76rem; color:var(--muted)}
.pe__pics{display:flex; flex-wrap:wrap; gap:.5rem; margin-bottom:.5rem}
.pe__pics figure{position:relative; margin:0}
.pe__pics img{width:84px; height:84px; object-fit:cover; border-radius:10px; border:1px solid var(--line); display:block; background:var(--panel)}
.pe__pics figcaption{position:absolute; top:6px; left:6px; font-size:.6rem; font-weight:600; padding:.1rem .35rem; border-radius:5px; background:var(--brand); color:#fff}
.pe__bar{align-items:center; flex-wrap:wrap; justify-content:flex-start}
.pe__bar .chp{flex:1}
.pe__to{font-size:.74rem; color:var(--muted); margin-right:.5rem; padding:0; float:left; line-height:40px}
.pe__count{font-size:.8rem; color:var(--muted)}
.pe__count b{color:var(--fg)}
.pf__primary:disabled{opacity:.45; cursor:not-allowed; filter:none}
@media (max-width:860px){.cts{grid-template-columns:minmax(0,1fr)}}
@media (max-width:860px){.pf__chs{grid-template-columns:minmax(0,1fr)} .pf__mode{grid-template-columns:minmax(0,1fr)}}
@media (max-width:640px){.pf__grid{grid-template-columns:minmax(0,1fr)} .pf__step{padding:1rem}}
@media (prefers-reduced-motion:reduce){.pf *{transition:none !important}}
`;

const PF_SCRIPT = `
(function () {
  // Publish form: category suggested from the product's title, then that category's
  // attributes drawn as fields. Every name and value comes from the channel and is set
  // as text, never as markup.
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function field(a, pre) {
    pre = pre || {};
    var wrap = el('div', { 'class': 'ct__a' });
    var head = el('b', { text: a.name });
    if (a.required) head.appendChild(el('i', { text: ' *' }));
    wrap.appendChild(head);
    var ids = pre.ids || [];
    if (a.values.length && a.multiple) {
      var chips = el('div', { 'class': 'ct__chips' });
      a.values.forEach(function (v) {
        var box = el('input', { type: 'checkbox', name: 'attr:' + a.id, value: v.id });
        if (ids.indexOf(v.id) >= 0) box.checked = true;
        chips.appendChild(el('label', {}, [box, el('span', { text: v.name })]));
      });
      wrap.appendChild(chips);
    } else if (a.values.length) {
      var sel = el('select', { name: 'attr:' + a.id });
      sel.appendChild(el('option', { value: '', text: a.required ? 'Choose…' : '— not filled —' }));
      a.values.forEach(function (v) { var o = el('option', { value: v.id, text: v.name }); if (ids.indexOf(v.id) >= 0) o.selected = true; sel.appendChild(o); });
      wrap.appendChild(sel);
    }
    if (!a.values.length || a.custom) {
      var text = el('input', { type: 'text', name: 'attrtext:' + a.id, maxlength: '200', placeholder: a.values.length ? 'or type your own' : (a.numeric ? 'number' : 'value') });
      if (pre.text) text.value = pre.text;
      if (a.units && a.units.length) {
        var unit = el('select', { name: 'attrunit:' + a.id, 'aria-label': 'Unit ' + a.name });
        a.units.forEach(function (u) { var o = el('option', { value: u, text: u }); if (u === pre.unit) o.selected = true; unit.appendChild(o); });
        wrap.appendChild(el('span', { 'class': 'ct__pair' }, [text, unit]));
      } else wrap.appendChild(text);
    }
    return wrap;
  }
  document.querySelectorAll('[data-cat-box]').forEach(function (box) {
    var form = box.closest('form'), channel = box.dataset.channel;
    var cat = box.querySelector('[data-cat]'), attrs = box.querySelector('[data-attrs]'), again = box.querySelector('[data-cat-again]');
    var template = box.querySelector('[data-template]'), title = form.querySelector('[name=title]');
    var base = location.pathname + '?view=products&meta=';
    var loaded = false, chosen = false;
    // Right under the title it is suggested from.
    var titleField = title && title.closest('label');
    if (titleField) titleField.after(box);
    function say(text, bad) { attrs.innerHTML = ''; attrs.appendChild(el('p', { 'class': 'ct__msg' + (bad ? ' is-bad' : ''), text: text })); }
    function loadAttrs() {
      if (!cat.value) { attrs.innerHTML = ''; return; }
      say('Loading category attributes…');
      fetch(base + 'attributes&channel=' + channel + '&category=' + encodeURIComponent(cat.value) + '&template=' + encodeURIComponent(template ? template.value : ''), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          if (d.error) return say('Attributes could not be read: ' + d.error, true);
          attrs.innerHTML = '';
          var need = d.attributes.filter(function (a) { return a.required; });
          var rest = d.attributes.filter(function (a) { return !a.required; });
          if (need.length) { attrs.appendChild(el('p', { 'class': 'ct__ah', text: 'Required attributes' })); need.forEach(function (a) { attrs.appendChild(field(a, d.prefill[a.id])); }); }
          if (rest.length) {
            var filled = rest.filter(function (a) { return d.prefill[a.id]; }).length;
            var more = el('details', { 'class': 'ct__opt' }, [el('summary', { text: 'More attributes (optional) · ' + rest.length + (filled ? ', ' + filled + ' filled' : '') })]);
            rest.forEach(function (a) { more.appendChild(field(a, d.prefill[a.id])); });
            attrs.appendChild(more);
          }
          if (!need.length && !rest.length) say('This category asks for no attributes.');
        })
        .catch(function () { say('Attributes could not be read, try choosing the category again.', true); });
    }
    function loadCats() {
      again.classList.add('is-busy');
      cat.innerHTML = ''; cat.appendChild(el('option', { value: '', text: 'Loading category suggestions…' }));
      fetch(base + 'categories&channel=' + channel + '&title=' + encodeURIComponent(title ? title.value : ''), { credentials: 'same-origin' })
        .then(function (r) { return r.json(); })
        .then(function (d) {
          cat.innerHTML = '';
          if (d.error || !d.categories.length) {
            cat.appendChild(el('option', { value: '', text: d.error ? 'Suggestions could not be read' : 'No suggestions for this title' }));
            return say(d.error ? 'Category suggestions could not be read: ' + d.error : 'Make the title clearer, then press the search button again.', true);
          }
          d.categories.forEach(function (c, i) { cat.appendChild(el('option', { value: c.id, text: (i === 0 ? '★ ' : '') + c.path })); });
          loadAttrs();
        })
        .catch(function () { say('Category suggestions could not be read, press the search button again.', true); })
        .then(function () { again.classList.remove('is-busy'); });
    }
    cat.addEventListener('change', function () { chosen = true; loadAttrs(); });
    // A new title asks again, unless a category was already picked by hand.
    if (title) title.addEventListener('change', function () { if (loaded && !chosen) loadCats(); });
    if (template) template.addEventListener('change', loadAttrs);
    again.addEventListener('click', loadCats);
    // Asked only when the form is opened: a product page is read far more than published from.
    var pub = box.closest('details');
    function open() { if (!loaded && (!pub || pub.open)) { loaded = true; loadCats(); } }
    if (pub) pub.addEventListener('toggle', open);
    open();
  });
})();

(function () {
  // Publish form: a live count on the title, rupiah grouping on the price, and the
  // picked photo files named on their button.
  document.querySelectorAll('.ct__pubf [data-count]').forEach(function (input) {
    var out = document.querySelector('[data-count-for="' + input.id + '"]');
    var sync = function () { if (!out) return; out.textContent = input.value.length + '/' + input.maxLength; out.classList.toggle('is-over', input.value.length < 3); };
    input.addEventListener('input', sync); sync();
  });
  document.querySelectorAll('.ct__pubf [data-rupiah]').forEach(function (input) {
    input.addEventListener('input', function () {
      var digits = input.value.replace(/[^0-9]/g, '').replace(/^0+/, '');
      input.value = digits ? Number(digits).toLocaleString('id-ID') : '';
    });
  });
  document.querySelectorAll('.ct__up input[type=file]').forEach(function (input) {
    input.addEventListener('change', function () {
      var label = input.closest('.ct__up'), text = label.querySelector('span');
      var n = input.files.length;
      label.classList.toggle('has-files', n > 0);
      text.textContent = n ? n + ' photos chosen - replaces the photos above' : 'Replace with other photos (JPG/PNG, max. 9)';
    });
  });
})();

(function () {
  // Bundle rows: add from the template, remove in place.
  document.querySelectorAll('.pf').forEach(function (form) {
    var parts = form.querySelector('[data-parts]');
    var tpl = form.querySelector('[data-part-template]');
    var add = form.querySelector('[data-part-add]');
    if (add && parts && tpl) add.addEventListener('click', function () {
      parts.appendChild(tpl.content.cloneNode(true));
      var rows = parts.querySelectorAll('[data-part]');
      var last = rows[rows.length - 1];
      last.querySelectorAll('[id]').forEach(function (el) { el.id = el.id + '-' + rows.length; });
      last.querySelectorAll('label[for]').forEach(function (el) { el.htmlFor = el.htmlFor + '-' + rows.length; });
      last.querySelector('select').focus();
    });
    if (parts) parts.addEventListener('click', function (e) {
      var x = e.target.closest('[data-part-remove]');
      if (x) x.closest('[data-part]').remove();
    });
  });

  // Pictures preview in the order they will be sent; the first is the main one. Every
  // picture field on the page, the new-product form's and the listing editor's alike.
  document.querySelectorAll('[data-images]').forEach(function (input) {
    var field = input.closest('.pf__f, .le__f');
    var thumbs = field && field.querySelector('[data-thumbs]');
    var zone = input.closest('[data-drop]');
    if (!thumbs) return;
    input.addEventListener('change', function () {
      thumbs.innerHTML = '';
      Array.prototype.slice.call(input.files, 0, 9).forEach(function (file) {
        var fig = document.createElement('figure');
        var img = document.createElement('img');
        img.alt = '';
        img.src = URL.createObjectURL(file);
        var cap = document.createElement('figcaption');
        cap.textContent = file.name;
        fig.appendChild(img); fig.appendChild(cap); thumbs.appendChild(fig);
      });
    });
    if (zone) {
      ['dragenter', 'dragover'].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.add('is-over'); }); });
      ['dragleave', 'drop'].forEach(function (t) { zone.addEventListener(t, function () { zone.classList.remove('is-over'); }); });
    }
  });

  // The product editor: count what changed, and keep Save off until something did.
  var pe = document.querySelector('[data-pe]');
  if (pe) {
    var go = pe.querySelector('[data-pe-go]');
    var counter = pe.querySelector('[data-pe-count]');
    var watched = Array.prototype.filter.call(pe.elements, function (el) {
      return el.name && el.type !== 'hidden' && el.type !== 'submit' && el.name !== 'channel';
    });
    var initial = new Map(watched.map(function (el) { return [el, el.type === 'checkbox' ? el.checked : el.type === 'file' ? '' : el.value]; }));
    var recount = function () {
      var n = 0;
      // Fields and bundle rows can be added and removed; a different set is a change too.
      var now = Array.prototype.filter.call(pe.elements, function (el) { return el.name && el.type !== 'hidden' && el.type !== 'submit' && el.name !== 'channel'; });
      now.forEach(function (el) {
        var v = el.type === 'checkbox' ? el.checked : el.type === 'file' ? (el.files.length ? 'x' : '') : el.value;
        if (!initial.has(el) || initial.get(el) !== v) n += 1;
      });
      initial.forEach(function (_, el) { if (!el.isConnected) n += 1; });
      counter.innerHTML = n ? '<b>' + n + '</b> changes' : 'No changes yet';
      go.disabled = n === 0;
    };
    pe.addEventListener('input', recount);
    pe.addEventListener('change', recount);
    pe.addEventListener('click', function () { setTimeout(recount, 0); });
    recount();
  }

  var form = document.querySelector('[data-pf]');
  if (!form) return;
  var err = form.querySelector('[data-pf-err]');
  var images = form.querySelector('[data-images]');
  var title = form.querySelector('[name="title"]');
  var count = form.querySelector('[data-count="title"]');

  // The example listing follows the product's kind: a new capsule copies a capsule.
  var category = form.querySelector('[data-category]');
  function pickTemplates() {
    form.querySelectorAll('[data-template]:not([data-fixed])').forEach(function (sel) {
      var match = Array.prototype.find.call(sel.options, function (o) { return o.dataset.category === category.value; });
      if (match) sel.value = match.value;
    });
  }
  category.addEventListener('change', pickTemplates);
  pickTemplates();

  title.addEventListener('input', function () { count.textContent = title.value.length + ' / 255'; });

  images.addEventListener('change', function () { check(images); });

  function channels() { return Array.prototype.map.call(form.querySelectorAll('[data-ch-toggle]:checked'), function (c) { return c.value; }); }

  // One message per field, said next to it, checked when the field is left.
  function say(field, text) {
    var holder = field.closest('.pf__f') || field.parentNode;
    var msg = holder.querySelector('.pf__msg');
    field.classList.toggle('is-bad', Boolean(text));
    field.setAttribute('aria-invalid', text ? 'true' : 'false');
    if (!text) { if (msg) msg.remove(); return true; }
    if (!msg) { msg = document.createElement('span'); msg.className = 'pf__msg'; holder.appendChild(msg); }
    msg.textContent = text;
    return false;
  }
  function check(field) {
    var listingNeeded = channels().length > 0;
    var v = (field.value || '').trim();
    if (field.name === 'sku') return say(field, /^[A-Za-z0-9][A-Za-z0-9+&._-]{1,49}$/.test(v) ? '' : 'SKU 2-50 characters: letters, digits, - _ . + &');
    if (field.name === 'name') return say(field, v ? '' : 'Product name is required');
    if (!listingNeeded) return say(field, '');
    if (field.name === 'title') return say(field, v.length >= 5 ? '' : 'Title needs at least 5 characters');
    if (field.name === 'description') return say(field, v.length >= 20 ? '' : 'Description needs at least 20 characters');
    if (field.name === 'price') return say(field, Number(v) >= 100 ? '' : 'Price must be at least Rp100');
    if (field.name === 'stock') return say(field, Number(v) >= 1 && Number(v) <= 99999 ? '' : 'Initial stock 1-99,999');
    if (field.name === 'weightGram') return say(field, Number(v) >= 1 ? '' : 'Weight is required');
    if (field.hasAttribute('data-dim')) {
      var marketplace = channels().some(function (c) { return c !== 'shopify'; });
      return say(field, !marketplace || Number(v) >= 1 ? '' : 'Required');
    }
    if (field === images) {
      var reuse = form.querySelector('[data-reuse]');
      if (reuse && reuse.checked && images.files.length === 0) return say(images, '');
      return say(images, images.files.length >= 1 && images.files.length <= 9 ? '' : 'Choose 1-9 photos');
    }
    return true;
  }
  form.querySelectorAll('input, textarea').forEach(function (f) { f.addEventListener('blur', function () { if (f.value) check(f); }); });

  form.addEventListener('submit', function (e) {
    var fields = form.querySelectorAll('[name="sku"], [name="name"], [data-listing], [data-dim]');
    var bad = Array.prototype.filter.call(fields, function (f) { return !check(f); });
    if (channels().length > 0 && !check(images)) bad.push(images);
    if (bad.length) {
      e.preventDefault();
      e.stopImmediatePropagation();
      err.hidden = false;
      err.textContent = bad.length + ' fields need fixing before the product is created.';
      bad[0].focus();
      return;
    }
    err.hidden = true;
  }, true);
})();
`;

function productDetail({ product, live, ledger, stockOf, csrf, plan, picture = null, images = {}, listing = null, templates = {}, shopifyAdmin = null }) {
  // Shopify is read here, never changed: the team edits, adds and removes it in Shopify.
  const MANAGED = ['tiktok', 'shopee'];
  const entry = live.get(product.sku);
  const hidden = `<input type="hidden" name="csrf" value="${escape(csrf)}">`;
  const back = `<input type="hidden" name="back" value="?view=products&amp;sku=${encodeURIComponent(product.sku)}">`;
  const ledgerRow = ledger?.skus?.[product.sku];
  const LABELS = { tiktok: 'Tokopedia + TikTok', shopee: 'Shopee', shopify: 'Shopify' };
  const switchedOff = (key) => (entry?.[`${key}_ignored`] ?? entry?.[key]?.ignored ?? []).filter((r) => r.status !== 'DELETED');
  const state = (key) => (entry?.[key]?.rows?.length ? 'live' : switchedOff(key).length ? 'off' : 'none');

  /*
   * Where the product stands on each channel, at a glance and with the one action that
   * makes sense there: switch a live listing off, switch an inactive one back on, or put
   * the product on a channel that does not sell it yet.
   */
  const channelTile = (key) => {
    const st = state(key);
    const row = entry?.[key]?.rows?.[0];
    const label = LABELS[key];
    const ask = (action, active, text, cls = '') => `<form method="post" data-confirm="${escape(text)}">
        ${hidden}${back}
        <input type="hidden" name="action" value="${action}"><input type="hidden" name="sku" value="${escape(product.sku)}">
        <input type="hidden" name="channel" value="${key}"><input type="hidden" name="active" value="${active ? '1' : '0'}">
        <button class="ct__btn ${cls}" type="submit">${svg(active ? 'check2' : 'ban')}<span>${active ? 'Activate' : 'Deactivate'}</span></button>
      </form>`;
    const list = templates[key] ?? [];
    const publish = key === 'shopify' || list.length
      ? `<details class="ct__pub"><summary class="ct__btn ct__btn--go">${svg('plus')}<span>Publish</span></summary>
          <form method="post" class="ct__pubf" enctype="multipart/form-data" data-confirm="Publish ${escape(product.sku)} to ${escape(label)} with the title, price and contents in this form?">
            ${hidden}${back}
            <input type="hidden" name="action" value="product_publish"><input type="hidden" name="sku" value="${escape(product.sku)}">
            <input type="hidden" name="channel" value="${key}">
            ${key === 'shopify' ? '' : (() => {
              // The category comes from the product: the channel's own recommendation for
              // this title, with that category's attributes drawn below by the script. The
              // example listing only lends logistics, the warehouse and certificates now,
              // and a free-gift listing is never the one chosen for that.
              const gift = (l) => /free gift|do not order|hadiah/i.test(String(l.title));
              const usable = list.filter((l) => !gift(l)).length ? list.filter((l) => !gift(l)) : list;
              const pick = usable.find((l) => l.category === product.category) ?? usable[0];
              return `<div class="ct__cat" data-cat-box data-channel="${key}">
                <label class="ct__f"><span>Category <em>suggested by ${escape(label)} from the title above</em></span>
                  <span class="ct__catrow"><select name="category" data-cat required aria-label="Category ${escape(label)}"><option value="">Loading category suggestions…</option></select>
                  <button type="button" class="ct__again" data-cat-again title="Search for suggestions again from the current title" aria-label="Search for category suggestions again">${svg('refresh')}</button></span></label>
                <div class="ct__attrs" data-attrs aria-live="polite"></div>
                ${/* Couriers, the warehouse and certificates are the shop's, not the product's:
                   any live listing lends them alike, so the choice is not asked. One of the
                   same category is taken when there is one, so a certificate it holds can
                   carry over; otherwise the first that is not a gift. */''}
                <input type="hidden" name="template" value="${escape(String(pick?.id ?? ''))}" data-template>
                <p class="ct__msg">Shipping service &amp; warehouse follow the existing ${escape(label)} listing.</p>
              </div>`;
            })()}
            ${(() => {
              // Everything the new listing will say, filled in from the live one and open
              // to change before it goes: title, description, price, weight, box, photos.
              // Stock is not here - every channel shows the master stock.
              const L0 = listing?.data ?? {};
              const srcRow = ['tiktok', 'shopee', 'shopify'].map((k) => entry?.[k]?.rows?.[0]).find((r) => r?.price);
              const titleMax = 255;
              const field = (name, ph, val, label) => `<label class="ct__f ct__f--s"><span>${label}</span><input name="${name}" type="number" min="1" step="1" inputmode="numeric" required placeholder="${ph}" value="${escape(val ?? '')}" class="mono"></label>`;
              return `<div class="ct__fields">
                <label class="ct__f"><span>Title <em data-count-for="t-${key}">${String(L0.title ?? '').length}/${titleMax}</em></span>
                  <input id="t-${key}" name="title" required minlength="3" maxlength="${titleMax}" value="${escape(String(L0.title ?? '').slice(0, titleMax))}" data-count></label>
                <label class="ct__f"><span>Description</span>
                  <textarea name="description" rows="6" required minlength="20" maxlength="10000">${escape(L0.description ?? '')}</textarea></label>
                <label class="ct__f"><span>Price</span>
                  <span class="ct__rp"><b>Rp</b><input name="price" type="text" inputmode="numeric" required pattern="[0-9.]{3,12}" value="${escape(srcRow?.price ? Number(srcRow.price).toLocaleString('id-ID') : '')}" class="mono" data-rupiah></span></label>
                <div class="ct__row">
                  ${field('weightGram', 'gram', L0.weightGram, 'Weight (g)')}
                  ${key === 'shopify' ? '' : ['dimL:L:l', 'dimW:W:w', 'dimH:H:h'].map((d) => { const [n, ph, k] = d.split(':'); return field(n, `${ph} cm`, L0.dims?.[k], `${ph === 'L' ? 'Length' : ph === 'W' ? 'Width' : 'Height'} (cm)`); }).join('')}
                </div>
                <div class="ct__f"><span>Photos</span>
                  ${(L0.images ?? []).length ? `<div class="ct__pics">${(L0.images ?? []).slice(0, 9).map((u) => `<img src="${escape(u)}" alt="" loading="lazy" width="52" height="52">`).join('')}</div>` : ''}
                  <label class="ct__up">${svg('image')}<span>Replace with other photos (JPG/PNG, max. 9)</span><input type="file" name="images" accept="image/jpeg,image/png" multiple></label>
                  <small>If you choose no file, the photos above are used.</small>
                </div>
                <p class="ct__stock">Stock follows the master stock: <b class="mono">${escape(String(ledgerRow?.qty ?? row?.qty ?? '-'))}</b></p>
              </div>`;
            })()}
            <label class="ct__mode"><input type="checkbox" name="mode" value="draft"><span>Save as draft first</span></label>
            <button class="pf__primary" type="submit">Publish</button>
            <small>The fields above are taken from the live listing - edit as needed before publishing.</small>
          </form></details>`
      : '<span class="ct__note">No sample listing on this channel yet.</span>';
    return `<div class="ct ct--${st}">
      <div class="ct__top"><span class="ct__dot" aria-hidden="true"></span><b>${label}</b>
        <span class="ct__st">${st === 'live' ? 'Live' : st === 'off' ? (switchedOff(key).some((r) => r.status === 'DRAFT') ? 'Draft' : key === 'shopee' ? 'Draft / inactive' : 'Inactive') : 'None yet'}</span></div>
      ${(() => {
        // A listing not yet live shows what it holds, so a draft is recognisable as one.
        const shown = row ?? (st === 'off' ? switchedOff(key)[0] : null);
        return shown ? `<dl class="ct__kv"><div><dt>Stock</dt><dd class="mono">${shown.qty}${shown.reserved > 0 ? `<small class="ct__held" title="Set aside by a Shopee promo (e.g. live / flash sale): still our stock, but only sold through that promo">${shown.reserved} locked by promo</small>` : ''}</dd></div><div><dt>Price</dt><dd class="mono">${escape(rupiah(shown.price ?? 0))}</dd></div></dl>
        <p class="ct__title" title="${escape(shown.title ?? '')}">${escape(shown.title ?? '')}</p>` : '';
      })()}
      <div class="ct__acts">${key === 'shopify'
        ? (() => {
          const gid = row?.productId ?? switchedOff('shopify')[0]?.productId ?? '';
          const id = String(gid).split('/').pop();
          return id && shopifyAdmin
            ? `<a class="ct__btn" href="${escape(shopifyAdmin + id)}" target="_blank" rel="noopener">${svg('ext')}<span>Manage in Shopify</span></a>`
            : '<span class="ct__note">Managed directly in Shopify.</span>';
        })()
        : st === 'live'
          ? ask('listing_active', false, `Deactivate ${product.sku} on ${label}? The listing is hidden from buyers and can be reactivated.`)
          : st === 'off' ? `${ask('listing_active', true, `Put ${product.sku} live on ${label}? The listing is immediately visible to buyers.`, 'ct__btn--go').replace('<span>Activate</span>', '<span>Go live</span>')}<a class="ct__btn" href="#konten">${svg('pencil')}<span>Edit content</span></a>` : publish}</div>
    </div>`;
  };

  const bundle = isBundle(product) ? buildableFrom(product, stockOf) : null;
  // What the bundle is made of, beside its picture. Display figures only, nothing judged.
  const composition = bundle
    ? `<section class="bx" aria-labelledby="bx-h">
        <header class="bx__head"><h2 class="bx__h" id="bx-h">Bundle contents</h2><span class="bx__make">${bundle.parts.length} products</span></header>
        <ul class="bx__list">${bundle.parts.map((part) => {
          const component = findProduct(part.sku);
          const pic = images[part.sku];
          return `<li><a class="bx__row" href="?view=products&sku=${encodeURIComponent(part.sku)}">
            ${pic?.thumb ? `<img class="bx__pic" src="${escape(pic.thumb)}" alt="" width="44" height="44" loading="lazy" decoding="async">` : '<span class="bx__pic bx__pic--none" aria-hidden="true"></span>'}
            <span class="bx__id"><span class="bx__name">${escape(component?.name ?? part.sku)}${component?.variant ? ` <span class="bx__var">${escape(component.variant)}</span>` : ''}</span>
              <span class="bx__sku mono">${escape(part.sku)}</span></span>
            <span class="bx__qty mono" aria-label="${part.qty} per bundle">&times;${part.qty}</span>
            <span class="bx__stock"><b class="mono">${part.available ?? '&mdash;'}</b><span>stock</span></span>
          </a></li>`;
        }).join('')}</ul>
      </section>`
    : '';

  const L = listing?.data ?? null;
  // Channels the editor writes to: live ones, and one holding a draft or a switched-off
  // listing - that is what will show when it goes live.
  const liveOn = MANAGED.filter((k) => state(k) === 'live' || state(k) === 'off');
  const price = entry?.tiktok?.price ?? entry?.shopee?.price ?? switchedOff('tiktok')[0]?.price ?? switchedOff('shopee')[0]?.price ?? '';
  const before = {
    qty: ledgerRow?.qty ?? null,
    price: price === '' ? null : price,
    listing: L ? { title: L.title, description: L.description, weightGram: L.weightGram, dims: L.dims } : {},
  };
  const field = (label, html, { wide = false, hint = '' } = {}) => `<label class="pf__f${wide ? ' pf__f--wide' : ''}"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</label>`;

  /*
   * One form for the whole product, one save. Each part goes only where it belongs and
   * only when it changed: the master facts to the catalogue, the stock to the master and
   * from there to every channel, the price and listing content to the channels ticked.
   */
  const editor = `<form class="pf pe" method="post" enctype="multipart/form-data" data-pe
      data-confirm="Save changes to ${escape(product.sku)} and sync to the selected channels?">
    ${hidden}${back}
    <input type="hidden" name="action" value="product_save">
    <input type="hidden" name="before" value="${escape(JSON.stringify(before))}">

    <section class="pf__step"><header><span class="pf__n" aria-hidden="true">1</span><h2>Product information</h2>
      <p>How the dashboard knows this product. Stored only in the dashboard, not sent to the channels.</p></header>
      ${masterFields(product, { idPrefix: 'pe' })}</section>

    ${liveOn.length ? `<section class="pf__step" id="konten"><header><span class="pf__n" aria-hidden="true">2</span><h2>Listing content</h2>
      <p>${L ? `Filled from ${escape(LABELS[listing.source])}.` : listing?.error ? `The listing content could not be read (${escape(listing.error)}).` : ''} Changes are sent to the ticked channels below.${L?.variants > 1 ? ` Applies to the whole listing (${L.variants} variants).` : ''}</p></header>
      <div class="pf__grid">
        ${field('Listing title', `<input name="title" maxlength="255" value="${escape(L?.title ?? '')}" autocomplete="off">`, { wide: true })}
        ${field('Description', `<textarea name="description" rows="9">${escape(L?.description ?? '')}</textarea>`, { wide: true })}
        <div class="pf__f pf__f--wide"><span>Photos</span>
          ${L?.images?.length ? `<div class="pe__pics">${L.images.slice(0, 9).map((u, i) => `<figure><img src="${escape(u)}" alt="" width="84" height="84" loading="lazy">${i === 0 ? '<figcaption>Main</figcaption>' : ''}</figure>`).join('')}</div>` : ''}
          <label class="pf__drop pf__drop--s" data-drop><input name="images" type="file" accept="image/jpeg,image/png" multiple data-images>
            ${svg('image')}<b>Replace photos</b><small>New photos replace all photos on the selected channels. 1-9 JPG/PNG, 10 MB each.</small></label>
          <div class="pf__thumbs" data-thumbs aria-live="polite"></div></div>
      </div></section>` : ''}

    <section class="pf__step"><header><span class="pf__n" aria-hidden="true">${liveOn.length ? 3 : 2}</span><h2>Price, stock &amp; shipping</h2>
      <p>All channels follow the master stock automatically, Shopify included. The price is sent to the ticked channels; Shopify prices are edited in Shopify.</p></header>
      <div class="pf__grid">
        ${liveOn.length ? field('Price (Rp)', `<input name="price" type="number" min="100" step="1" inputmode="numeric" class="mono" value="${escape(String(price))}">`) : ''}
        ${field('Master stock', `<input name="qty" type="number" min="0" step="1" inputmode="numeric" class="mono" value="${ledgerRow?.qty ?? ''}" placeholder="&mdash;">`, { hint: 'Below 100, 100 is added automatically.' })}
        ${liveOn.length ? field('Parcel weight (grams)', `<input name="weightGram" type="number" min="1" step="1" inputmode="numeric" class="mono" value="${L?.weightGram ?? ''}">`) : ''}
        ${liveOn.length ? `<div class="pf__f"><span>Parcel dimensions (cm)</span><div class="pf__dims">
            <input name="dimL" type="number" min="1" step="1" inputmode="numeric" aria-label="Length (cm)" placeholder="L" class="mono" value="${L?.dims?.l ?? ''}">
            <input name="dimW" type="number" min="1" step="1" inputmode="numeric" aria-label="Width (cm)" placeholder="W" class="mono" value="${L?.dims?.w ?? ''}">
            <input name="dimH" type="number" min="1" step="1" inputmode="numeric" aria-label="Height (cm)" placeholder="H" class="mono" value="${L?.dims?.h ?? ''}">
          </div><small>Sent to Tokopedia/TikTok and Shopee. Shopify is edited directly in Shopify.</small></div>` : ''}
      </div></section>

    <div class="pf__bar pe__bar">
      ${liveOn.length ? `<fieldset class="chp"><legend class="pe__to">Send to</legend>${liveOn.map((k) => `<label class="chp__opt"><input type="checkbox" name="channel" value="${k}" checked><span>${LABELS[k]}${state(k) === 'off' ? ' <em class="dim">(draft)</em>' : ''}</span></label>`).join('')}</fieldset>` : '<span class="pe__to">Not live on any channel yet</span>'}
      <span class="pe__count" data-pe-count aria-live="polite"></span>
      <button class="pf__primary" type="submit" data-pe-go>Save &amp; sync</button>
    </div>
  </form>`;

  return `
    <div class="pe__head">
      <a class="pf-back" href="?view=products">${svg('chevL')}<span>Products</span></a>
      <span class="pe__grow"></span>
      <a class="pf__ghost" href="?view=products&amp;new=1&amp;from=${encodeURIComponent(product.sku)}">${svg('plus')}<span>Duplicate</span></a>
      <form method="post" data-confirm="Remove ${escape(product.sku)} from the product list? Marketplace listings are not touched, old orders stay readable, and the product can be restored.">
        ${hidden}<input type="hidden" name="action" value="product_remove"><input type="hidden" name="sku" value="${escape(product.sku)}"><input type="hidden" name="removed" value="1">
        <button class="pf__ghost" type="submit">${svg('trash')}<span>Remove from list</span></button></form>
    </div>
    <div class="pd__hero${composition ? ' pd__hero--bx' : ''}">
      ${picture?.url ? `<img class="pd__img" src="${escape(picture.thumb || picture.url)}" alt="${escape(picture.alt || product.name)}" width="200" height="200">` : '<span class="pd__img pd__img--none" aria-hidden="true"></span>'}
      <div class="pd__cap">
        <b class="pe__name">${escape(product.name)}</b>${product.variant ? `<span class="note">${escape(product.variant)}</span>` : ''}
        <span class="mono dim">${escape(product.sku)}</span>
        <span class="pe__chips">${['tiktok', 'shopee', 'shopify'].map((k) => `<span class="pe__chip pe__chip--${state(k)}"><i aria-hidden="true"></i>${LABELS[k]}</span>`).join('')}</span>
      </div>
      ${composition}
    </div>
    <div class="cts">${['tiktok', 'shopee', 'shopify'].map(channelTile).join('')}</div>
    ${editor}`;
}

/**
 * Shown when a print run was not complete.
 *
 * The PDF alone cannot say which parcels are missing from it, and a count in an HTTP
 * header is invisible to the person at the printer. This page names every order that did
 * not print and why, and still hands over the labels that did.
 */
/**
 * What came out of a print run, one stack per channel.
 *
 * The stacks are handed over separately - Shopee's waybills go to the Shopee pickup and
 * J&T's do not - so each gets its own print job rather than one interleaved PDF the bench
 * has to sort. Each opens in its own tab with the print dialog already up.
 *
 * Opening those tabs is attempted on load and will sometimes be refused: a browser only
 * lets a page open windows off a real click, and arriving here was a form submission. So
 * the buttons are always present and always work, and the page says plainly when the
 * browser stopped it rather than leaving somebody waiting for tabs that are not coming.
 */
export function renderLabelReport({
  pageCount, requested, failures, size, groups = [], csrf = null, retried = false, unrecorded = '',
}) {
  /*
   * A failure is sorted by what the bench should do about it, not by what went wrong.
   *
   * These three used to share one table and one tone: a platform having a bad second, a
   * document the courier has not issued yet, and an order that is never going to print.
   * They read identically, so all three cost the operator the same thing - going back to
   * the list, finding the orders again, ticking them again, for seventeen orders that had
   * nothing wrong with them.
   */
  const ACTIONS = {
    retry: {
      title: 'A momentary platform glitch',
      hint: 'Already waited and retried automatically, but it still refuses. It almost always works if tried once more.',
    },
    wait: {
      title: 'Document not issued by the courier yet',
      hint: 'Nothing is wrong - the courier has not issued the waybill yet. Try again in a few minutes.',
    },
    check: {
      title: 'Needs checking first',
      hint: 'Printing again will not help; the order itself needs to be looked at.',
    },
  };
  const kindOf = (f) => (ACTIONS[f.kind] ? f.kind : 'check');

  const byKind = new Map();
  for (const failure of failures) {
    const kind = kindOf(failure);
    if (!byKind.has(kind)) byKind.set(kind, []);
    byKind.get(kind).push(failure);
  }

  // Asking again is free for these two and pointless for the third, so only they are put
  // on the button. A retry that is certain to fail wastes the one thing the bench has
  // least of, which is the minutes before the courier arrives.
  const retryable = failures.filter((f) => kindOf(f) !== 'check');

  const rowsFor = (list) => list
    .map((f) => `<tr>
      <td class="mono nowrap">${escape(f.id)}</td>
      <td class="dim">${escape(f.channel)}</td>
      <td>${escape(f.reason)}</td>
      <td class="nowrap">${kindOf(f) === 'check'
        ? `<a class="tiny" href="/api/dashboard?view=orders&amp;q=${encodeURIComponent(f.id)}" target="_blank" rel="noopener">View order</a>`
        : ''}</td>
    </tr>`)
    .join('');

  const sections = ['retry', 'wait', 'check']
    .filter((kind) => byKind.has(kind))
    .map((kind) => `<div class="fgroup">
      <p class="fgroup__h">${escape(ACTIONS[kind].title)} <span class="dim">&middot; ${byKind.get(kind).length}</span></p>
      <p class="fgroup__n">${escape(ACTIONS[kind].hint)}</p>
      <table>
        <colgroup><col class="c1"><col class="c2"><col><col class="c4"></colgroup>
        <thead><tr><th>Order ID</th><th>Channel</th><th>Details</th><th></th></tr></thead>
        <tbody>${rowsFor(byKind.get(kind))}</tbody>
      </table>
    </div>`)
    .join('');

  /*
   * The whole point of the panel: one button that reprints exactly what did not print.
   *
   * Without it the only route back is the label list, where seventeen orders have to be
   * found and ticked again by hand - and a parcel missed in that count is a parcel that
   * does not ship. The selection is already known here, so it travels as hidden fields
   * and the operator presses one thing.
   */
  const retryForm = csrf && retryable.length > 0
    ? `<form class="bar bar--in" method="post" action="/api/labels" id="retryform">
        <input type="hidden" name="csrf" value="${escape(csrf)}">
        <input type="hidden" name="size" value="${escape(size)}">
        <input type="hidden" name="retried" value="1">
        ${retryable.map((f) => `<input type="hidden" name="order" value="${escape(`${f.channel}:${f.id}`)}">`).join('')}
        <button class="btn" type="submit" id="retrygo">Retry printing ${plural(retryable.length, 'order')}</button>
        <span class="dim" id="countdown" aria-live="polite" hidden></span>
      </form>`
    : '';

  /*
   * Retried by itself only when there is nothing on this page to lose.
   *
   * Navigating away takes the printed stacks with it - they live in this page's memory
   * and nowhere else - so a run that produced labels waits for a person. A run that
   * produced none has nothing to protect and every reason to try again by itself, which
   * is exactly the case the operator hit: seventeen selected, seventeen failed, nothing
   * to print. Once only, and visibly, with a way to stop it.
   */
  const autoRetry = Boolean(retryForm) && !retried && groups.length === 0
    && retryable.length === failures.length && retryable.every((f) => kindOf(f) === 'retry');

  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Label print result</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Fira+Code:wght@400&display=swap">
<style>
/* Same Treelogy tokens as everywhere else - the print result is part of the product,
   not a stray page that kept the old palette. */
:root{--bg:#141A17;--panel:#1B2320;--panel-2:#222B27;--line:#2E3A34;--fg:#F1F3EE;
  --muted:#A7B3A6;--dim:#839187;--brand:#8FA97F;--fill-a:#5E7352;--fill-b:#3C4C36;
  --good:#6FBF8B;--warn:#E2B252;--ease-out:cubic-bezier(.25,1,.5,1);color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#F4F5F0;--panel:#FFF;--panel-2:#F8F8F2;--line:#E1E4DA;
  --fg:#1E2A24;--muted:#57655A;--dim:#67776C;--brand:#526547;--fill-a:#526547;--fill-b:#3C4C36;
  --good:#2F7D4F;--warn:#8A5A12;color-scheme:light}}
*{box-sizing:border-box}
body{margin:0;padding:1.5rem;background:var(--bg);color:var(--fg);
  font:400 15px/1.6 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.wrap{max-width:60rem;margin:0 auto}
h1{font-size:1.2rem;margin:0 0 .3rem;font-weight:600}
p.lead{margin:0 0 1.25rem;color:var(--muted);font-size:.9rem}
.bar{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center;margin-bottom:1.25rem}
.btn{font:inherit;font-size:.9rem;font-weight:600;padding:.6rem 1.2rem;min-height:42px;border-radius:10px;
  cursor:pointer;color:#fff;border:1px solid transparent;text-decoration:none;display:inline-flex;align-items:center;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b));transition:filter var(--t-base) var(--ease-out)}
.btn:hover{filter:brightness(1.12)}
.btn--ghost{background:var(--panel-2);color:var(--fg);border-color:var(--line)}
.card{background:var(--panel);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin-bottom:1.25rem}
.head{padding:.85rem 1rem;border-bottom:1px solid var(--line);font-size:.8rem;letter-spacing:.06em;
  text-transform:uppercase;color:var(--muted);background:var(--panel-2)}
table{width:100%;border-collapse:collapse;font-size:.88rem}
th{text-align:left;font-weight:500;font-size:.74rem;letter-spacing:.06em;text-transform:uppercase;
  color:var(--muted);padding:.65rem 1rem}
td{padding:.65rem 1rem;border-top:1px solid var(--line);vertical-align:top}
.mono{font-family:"Fira Code",ui-monospace,monospace;font-size:.86em}
.dim{color:var(--dim)}
.count{font-family:"Fira Code",monospace;font-size:1.9rem;font-weight:600;letter-spacing:-.02em}
.ok{color:var(--good)}.warn{color:var(--warn)}
iframe{width:100%;height:38vh;min-height:19rem;border:0;background:#fff;display:block}
.bar--in{margin:0;padding:.85rem 1rem;border-bottom:1px solid var(--line)}
.note{margin:0 0 1.25rem;padding:.8rem 1rem;border-radius:10px;font-size:.86rem;
  color:var(--warn);background:var(--panel);border:1px solid var(--line)}
/* One column layout across all three, or the same order id sits in a different place in
   each section and the eye has to re-find it every time. */
.fgroup table{table-layout:fixed}
.fgroup col.c1{width:13rem}.fgroup col.c2{width:7.5rem}.fgroup col.c4{width:8.5rem}
.fgroup{border-top:1px solid var(--line)}
.fgroup:first-of-type{border-top:0}
.fgroup__h{margin:0;padding:.9rem 1rem .1rem;font-size:.92rem;font-weight:600}
.fgroup__n{margin:0;padding:0 1rem .55rem;font-size:.82rem;color:var(--muted);max-width:52rem}
.tiny{font-size:.8rem;color:var(--brand);text-decoration:none;white-space:nowrap}
.tiny:hover{text-decoration:underline}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body>
<div class="wrap">
  <h1>Label print result</h1>
  <p class="lead">
    <span class="count ${pageCount > 0 ? 'ok' : 'warn'}">${pageCount}</span> of <span class="count">${requested}</span> ${requested === 1 ? 'label' : 'labels'} created
    &middot; size ${escape(size)}
  </p>
  ${unrecorded ? `<p class="lead" role="alert" style="color:var(--warn)">The label came out, but its print record could not be saved (${escape(unrecorded)}). This order may still show as not printed.</p>` : ''}

  <div class="bar">
    ${groups.length > 0 ? `<button class="btn" id="openall" type="button">Open ${plural(groups.length, 'print tab')}</button>` : ''}
    <a class="btn btn--ghost" href="/api/dashboard?view=labels">Back</a>
  </div>

  ${groups.length > 0 ? `<p class="note" id="blocked" hidden>
    Press <b>Open ${plural(groups.length, 'print tab')}</b> above to print everything at once, or print
    the piles one by one below. The browser only lets tabs open automatically if pop-ups
    are allowed for this site.
  </p>` : ''}

  ${failures.length > 0 ? `<div class="card">
    <p class="head"><span class="warn">${plural(failures.length, 'order')} not printed</span></p>
    ${retryForm}
    ${sections}
  </div>` : ''}

  ${groups.map((group) => `<div class="card" data-group="${escape(group.key)}">
    <p class="head">${escape(group.label)} &middot; ${plural(group.pageCount, 'label')}</p>
    <div class="bar bar--in">
      <button class="btn" type="button" data-print="${escape(group.key)}">Print ${plural(group.pageCount, 'label')}</button>
      <a class="btn btn--ghost" data-dl="${escape(group.key)}" download="label-${escape(group.key)}-${escape(size)}.pdf">Download PDF</a>
    </div>
    <iframe data-pdf="${escape(group.key)}" title="Label ${escape(group.label)}"></iframe>
  </div>`).join('')}
</div>
<script>
(function () {
  // Every stack travels inline, so this page needs no second request, no temporary file
  // and no second trip to the couriers for documents already fetched.
  var groups = ${JSON.stringify(groups.map((g) => ({ key: g.key, label: g.label })))};
  var data = ${JSON.stringify(Object.fromEntries(groups.map((g) => [g.key, g.pdfBase64])))};
  var urls = {};

  groups.forEach(function (group) {
    var raw = atob(data[group.key]);
    var bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    urls[group.key] = url;
    document.querySelector('[data-pdf="' + group.key + '"]').src = url;
    document.querySelector('[data-dl="' + group.key + '"]').href = url;
  });

  // A tab per stack, with the print dialog already up. The fallback is the preview on
  // this page, which needs no permission from anybody.
  function openStack(key, printHere) {
    var tab = window.open(urls[key], '_blank');
    if (!tab) {
      // Only when one stack was asked for. Falling back for a whole blocked run would
      // raise a print dialog per channel at the same moment, and they queue behind each
      // other badly enough that the operator loses track of which stack they are on.
      if (printHere) {
        var frame = document.querySelector('[data-pdf="' + key + '"]');
        try { frame.contentWindow.focus(); frame.contentWindow.print(); } catch (e) { /* the preview is still there */ }
      }
      return false;
    }
    // Chrome will not let a blob tab be printed from here until its viewer has loaded,
    // and there is no event for that across browsers - a short wait is the honest way.
    try { tab.addEventListener('load', function () { tab.print(); }); } catch (e) { /* cross-origin blob */ }
    window.setTimeout(function () { try { tab.print(); } catch (e) { /* the operator can press print */ } }, 900);
    return true;
  }

  function openAll() {
    var blocked = 0;
    groups.forEach(function (group) { if (!openStack(group.key, false)) blocked += 1; });
    document.getElementById('blocked').hidden = blocked === 0;
  }

  var openAllButton = document.getElementById('openall');
  if (openAllButton) openAllButton.addEventListener('click', openAll);
  document.querySelectorAll('[data-print]').forEach(function (button) {
    button.addEventListener('click', function () { openStack(button.getAttribute('data-print'), true); });
  });

  /*
   * One automatic retry, counted down in the open.
   *
   * The server has already waited the fault out and split the batch; if it still says
   * "ask again", asking again is what the operator would do anyway - and every second
   * they spend doing it by hand is a second closer to the courier standing at the door.
   * Visible and cancellable, because a page that navigates itself without warning is a
   * page nobody trusts. Only ever once: the form it submits says so, and the server
   * hands that back, so a broken platform cannot put this into a loop.
   */
  var retryForm = document.getElementById('retryform');
  if (retryForm) {
    // Two taps at a bench is one intention. The second would ask the couriers for the
    // same documents again while the first is still in flight.
    retryForm.addEventListener('submit', function () {
      var go = document.getElementById('retrygo');
      window.setTimeout(function () { go.disabled = true; go.textContent = 'Retrying\u2026'; }, 0);
    });
  }
  if (retryForm && ${autoRetry ? 'true' : 'false'}) {
    var left = 5;
    var label = document.getElementById('countdown');
    var button = document.getElementById('retrygo');
    var timer = null;
    var stop = function () {
      if (timer) window.clearInterval(timer);
      timer = null;
      label.hidden = true;
    };
    label.hidden = false;
    var tick = function () {
      label.textContent = 'retrying automatically in ' + left + ' seconds \u00b7 click anywhere to cancel';
      if (left <= 0) { stop(); button.disabled = true; retryForm.submit(); return; }
      left -= 1;
    };
    tick();
    timer = window.setInterval(tick, 1000);
    // Any deliberate act cancels it: the operator has decided to do something else.
    ['click', 'keydown', 'touchstart'].forEach(function (name) {
      document.addEventListener(name, function (event) {
        if (event.target === button) return;
        stop();
      }, { once: true, capture: true });
    });
  }

  // Tried once on arrival, because what was asked for is the labels and not a page about
  // the labels. This page is itself a new tab, and a tab cannot open tabs without a click
  // behind it, so unless pop-ups are allowed for this site the attempt is refused - in
  // which case the line above says which button does it instead of nothing happening.
  if (groups.length > 0) openAll();
})();
</script>
</body></html>`;
}

/**
 * The login screen. Deliberately says nothing about why a key was rejected - a wrong key
 * and an unknown one look identical from the outside.
 */
export function renderLogin({ failed = false, lockedFor = 0, email = '', redirectTo = '/api/dashboard' } = {}) {
  const minutes = Math.ceil(lockedFor / 60);
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Sign in &mdash; Omnichannel Treelogy</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="mask-icon" href="/favicon.svg" color="#526547">
<meta name="theme-color" content="#1E2A27" media="(prefers-color-scheme: dark)">
<meta name="theme-color" content="#F3F4EF" media="(prefers-color-scheme: light)">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&display=swap">
<style>
/* Same Treelogy tokens as the dashboard - the sign-in screen is the first impression
   of the brand, so it cannot be the one page still wearing the old palette. */
:root{--bg:#121A18;--bg-2:#1E2A27;--glow:#526547;--accent:#3FB8A4;--panel:#1A2320;--panel-2:#222D29;--line:#2C3934;
  --glass:rgba(255,255,255,.06);--glass-line:rgba(255,255,255,.1);--fg:#F1F3EE;
  --muted:#A7B3A6;--dim:#839187;--brand:#8FA97F;--fill-a:#5E7352;--fill-b:#3C4C36;--cta-a:#C2531C;--cta-b:#9E4216;
  --bad:#E08573;--ease-out:cubic-bezier(.25,1,.5,1);--t-base:240ms;color-scheme:dark}
@media (prefers-color-scheme:light){:root{--bg:#E8EBE4;--bg-2:#F3F4EF;--glow:#8FA97F;--accent:#0E7A6B;--panel:#FFF;--panel-2:#F3F5EF;--line:#DADFD3;
  --glass:rgba(255,255,255,.7);--glass-line:rgba(30,42,36,.1);
  --fg:#1B2621;--muted:#4F5D53;--dim:#66746A;--brand:#526547;--fill-a:#526547;--fill-b:#3C4C36;--cta-a:#B9491A;--cta-b:#8F3812;
  --bad:#A8412E;color-scheme:light}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:1.5rem;color:var(--fg);background-color:var(--bg);
  background-image:radial-gradient(70rem 34rem at 8% -12%,color-mix(in srgb,var(--glow) 30%,transparent),transparent 62%),
    radial-gradient(48rem 26rem at 104% 4%,color-mix(in srgb,var(--accent) 12%,transparent),transparent 60%),
    linear-gradient(180deg,var(--bg-2),var(--bg));
  font:400 15px/1.6 "Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
.card{width:100%;max-width:24rem;padding:2.25rem;background:var(--glass);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);
  border:1px solid var(--glass-line);border-radius:22px;
  box-shadow:0 1px 2px rgba(0,0,0,.3),0 30px 60px -30px rgba(0,0,0,.7),inset 0 1px 0 rgba(255,255,255,.06);
  animation:rise 420ms var(--ease-out) both}
.mark{width:46px;height:46px;border-radius:50%;display:grid;place-items:center;margin:0 auto 1.1rem;
  background:linear-gradient(155deg,var(--fill-a),var(--fill-b));color:#fff}
.mark svg{width:22px;height:22px}
h1{margin:0 0 .3rem;font-size:1.35rem;font-weight:600;text-align:center;letter-spacing:-.025em}
p.lead{margin:0 0 1.5rem;font-size:.85rem;color:var(--muted);text-align:center}
label{display:block;font-size:.78rem;color:var(--muted);margin-bottom:.4rem}
input{width:100%;font:inherit;font-size:.92rem;padding:.7rem 1rem;min-height:46px;border-radius:999px;
  border:1px solid var(--glass-line);background:var(--panel-2);color:var(--fg)}
input:focus-visible{outline:2px solid var(--brand);outline-offset:1px;border-color:transparent}
button{width:100%;margin-top:1.1rem;font:inherit;font-size:.92rem;font-weight:600;padding:.7rem;min-height:46px;
  border-radius:999px;cursor:pointer;color:#fff;border:1px solid transparent;
  background:linear-gradient(155deg,var(--cta-a),var(--cta-b));
  box-shadow:0 1px 0 rgba(255,255,255,.14) inset,0 12px 26px -14px color-mix(in srgb,var(--cta-a) 85%,transparent);
  transition:filter var(--t-base) var(--ease-out)}
button:hover{filter:brightness(1.08)}
button:focus-visible{outline:2px solid var(--brand);outline-offset:2px}
button:disabled,input:disabled{opacity:.5;cursor:not-allowed}
.gap{height:.85rem}
.err{margin:0 0 1rem;padding:.6rem .8rem;border-radius:9px;font-size:.83rem;color:var(--bad);
  border:1px solid color-mix(in srgb,var(--bad) 40%,transparent);
  background:color-mix(in srgb,var(--bad) 12%,transparent)}
.hint{margin:1.1rem 0 0;font-size:.8rem;color:var(--dim);text-align:center}
.hint a{color:var(--muted);text-underline-offset:3px}.hint a:hover{color:var(--fg)}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
</style></head><body>
<main class="card">
  <div class="mark">${svg('lock')}</div>
  <h1>Omnichannel Orders</h1>
  ${lockedFor > 0
    ? `<p class="err" role="alert">Too many failed attempts. Try again in ${minutes} minutes.</p>`
    : failed
      ? '<p class="err" role="alert">Wrong email or password.</p>'
      : ''}
  <form method="post" action="${escape(redirectTo)}">
    <label for="email">Email</label>
    <input id="email" name="email" type="email" required ${lockedFor > 0 ? 'disabled' : 'autofocus'}
      autocomplete="username" value="${escape(email)}" placeholder="name@treelogy.com">
    <div class="gap"></div>
    <label for="password">Password</label>
    <input id="password" name="password" type="password" required ${lockedFor > 0 ? 'disabled' : ''}
      autocomplete="current-password" placeholder="Password">
    <button type="submit" ${lockedFor > 0 ? 'disabled' : ''}>Sign in</button>
  </form>
  <p class="hint"><a href="/api/forgot">Forgot password?</a></p>
</main>
</body></html>`;
}

export const dashboardError = (heading, detail) => `<!doctype html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(heading)}</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0E14;color:#E8ECF4;
font:16px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:1.5rem}
.c{max-width:30rem;padding:2rem;border:1px solid #232937;border-radius:14px;background:#12161F;text-align:center}
h1{font-size:1.1rem;margin:0 0 .5rem}p{margin:0;color:#94A3B8;font-size:.9rem}</style>
<div class="c"><h1>${escape(heading)}</h1><p>${escape(detail)}</p></div>`;
