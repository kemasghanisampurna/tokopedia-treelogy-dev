import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { dashboardCss } from './dashboard-css.js';

/**
 * Files every page needs, served once and then kept by the browser.
 *
 * The dashboard used to carry its whole stylesheet inline (about 125 KB, uncompressed,
 * `no-store`) and load its typefaces from Google, so every click paid for the same bytes
 * again and every first paint waited on two other hosts. Here each file is named after
 * a hash of its content, so it can be cached for a year without ever going stale: a
 * deploy that changes the stylesheet changes its name, and the next page asks for the
 * new one.
 *
 * Everything is built once, in memory, on first use. The stylesheet is compressed ahead
 * of time with Brotli and gzip at their highest settings, which is affordable exactly
 * because it happens once per process and not once per request.
 */

const FONT_DIR = path.join(process.cwd(), 'public', 'fonts');
const YEAR = 'public, max-age=31536000, immutable';

/** The faces the stylesheet names. Latin covers Indonesian; latin-ext catches names and marks. */
const FONTS = [
  { file: 'inter-latin-wght-normal.woff2', family: 'Inter', weight: '100 900', preload: true,
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { file: 'inter-latin-ext-wght-normal.woff2', family: 'Inter', weight: '100 900',
    range: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' },
  { file: 'fira-code-latin-400-normal.woff2', family: 'Fira Code', weight: '400',
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { file: 'fira-code-latin-500-normal.woff2', family: 'Fira Code', weight: '500',
    range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
];

const hashOf = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 12);

function textAsset(type, text) {
  const raw = Buffer.from(text, 'utf8');
  return {
    type,
    raw,
    br: zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } }),
    gzip: zlib.gzipSync(raw, { level: 9 }),
  };
}

let built = null;

function build() {
  if (built) return built;
  const files = new Map();
  const faces = [];
  const preloads = [];
  for (const font of FONTS) {
    let raw;
    try {
      raw = fs.readFileSync(path.join(FONT_DIR, font.file));
    } catch (error) {
      // A missing face is a fallback font, not a broken page.
      console.warn(`assets: ${font.file} tidak ada - ${error.message}`);
      continue;
    }
    const href = `/assets/fonts/${font.file.replace(/\.woff2$/, '')}.${hashOf(raw)}.woff2`;
    files.set(href, { type: 'font/woff2', raw });
    faces.push(`@font-face{font-family:"${font.family}";font-style:normal;font-display:swap;font-weight:${font.weight};src:url(${href}) format("woff2");unicode-range:${font.range}}`);
    if (font.preload) preloads.push(href);
  }
  const fontCss = faces.join('\n');
  const fontText = textAsset('text/css; charset=utf-8', fontCss);
  const fontHref = `/assets/fonts.${hashOf(fontText.raw)}.css`;
  files.set(fontHref, fontText);

  const appText = textAsset('text/css; charset=utf-8', `${fontCss}\n${dashboardCss()}`);
  const appHref = `/assets/app.${hashOf(appText.raw)}.css`;
  files.set(appHref, appText);

  const rulesText = textAsset('application/speculationrules+json', SPECULATION_RULES);
  const rulesHref = `/assets/speculation.${hashOf(rulesText.raw)}.json`;
  files.set(rulesHref, rulesText);

  built = { files, appHref, fontHref, fontCss, preloads, rulesHref };
  return built;
}

const preloadTags = (hrefs) =>
  hrefs.map((href) => `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>`).join('\n');

/**
 * Pages inside the dashboard prefetch the menu link a person is about to click.
 *
 * Only plain page views: never a link that logs out, drops the cache, trades a key for a
 * session, or opens the printer host - prefetching any of those would do the thing.
 * "moderate" waits for a hover of about 200 ms (or a press on touch screens), so a mouse
 * crossing the menu does not render every page behind it.
 */
const SPECULATION_RULES = JSON.stringify({
  prefetch: [{
    where: {
      and: [
        { href_matches: '/api/dashboard\\?*' },
        { not: { href_matches: '*logout*' } },
        { not: { href_matches: '*retry=*' } },
        { not: { href_matches: '*key=*' } },
        { not: { href_matches: '*view=printer*' } },
        { not: { selector_matches: '[data-no-prefetch], [download], [target]' } },
      ],
    },
    eagerness: 'moderate',
  }],
});

/** What a dashboard page puts in its <head>: the stylesheet and its main face. */
export function assetHead() {
  const { appHref, preloads } = build();
  return `${preloadTags(preloads)}
<link rel="stylesheet" href="${appHref}">`;
}

/**
 * The value of the Speculation-Rules response header for a signed-in page.
 *
 * A header rather than an inline <script type="speculationrules">: the rules then live in
 * one cached file, and the page markup carries no script that is not JavaScript.
 */
export function speculationRulesHeader() {
  return `"${build().rulesHref}"`;
}

/** The @font-face rules, as served. */
export const fontCss = () => build().fontCss;

/** The typefaces alone, for the standalone pages that have their own small stylesheet. */
export function fontHead() {
  const { fontHref, preloads } = build();
  return `${preloadTags(preloads)}
<link rel="stylesheet" href="${fontHref}">`;
}

/** The encoding to answer with, from an Accept-Encoding header: Brotli, then gzip, then none. */
export function pickEncoding(header = '') {
  const accepted = new Set();
  for (const part of String(header).toLowerCase().split(',')) {
    const [name, ...params] = part.split(';').map((s) => s.trim());
    const q = params.find((p) => p.startsWith('q='));
    // "br;q=0" is a refusal, not an offer.
    if (name && !(q && Number(q.slice(2)) === 0)) accepted.add(name);
  }
  if (accepted.has('br')) return 'br';
  if (accepted.has('gzip')) return 'gzip';
  return null;
}

/**
 * Answers a request for one of the files above.
 *
 * @returns {boolean} false when the path is not an asset, so the caller can carry on
 */
export function serveAsset(req, res, pathname) {
  const file = build().files.get(pathname);
  if (!file) return false;
  const encoding = file.br ? pickEncoding(req.headers['accept-encoding']) : null;
  const body = encoding ? file[encoding] : file.raw;
  const headers = { 'Content-Type': file.type, 'Cache-Control': YEAR, 'Content-Length': body.length };
  if (file.br) headers.Vary = 'Accept-Encoding';
  if (encoding) headers['Content-Encoding'] = encoding;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}
