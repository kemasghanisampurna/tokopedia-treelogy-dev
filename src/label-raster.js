import { createRequire } from 'node:module';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { packMono, tsplJob, placePage, OKAY_D100 } from './direct-print.js';
import { tsplJobCompressed } from './tspl-compress.js';

/**
 * A label PDF, rendered here into the printer's own language.
 *
 * The bench agent only moves bytes; everything that needs a brain - reading the PDF,
 * drawing it, packing it to dots - happens on this machine, once, whoever pressed the
 * button and whatever they pressed it on. The same encoders the phone uses over
 * Bluetooth, so a label looks the same whichever road it took.
 *
 * pdf.js and the canvas are loaded on first use: they are the heaviest modules in the
 * project and most requests never print.
 */

const require = createRequire(import.meta.url);
const STANDARD_FONTS = require.resolve('pdfjs-dist/package.json').replace(/package\.json$/, 'standard_fonts/');

/**
 * pdf.js's standard fonts, read into memory once rather than from disk at every print.
 *
 * Our own labels (manual sales, picklists) use Helvetica without embedding it, so pdf.js
 * fetches the font file while rendering. A deploy runs `npm ci` in the live directory,
 * which deletes node_modules for about a minute while the old server is still answering.
 * A label rendered in that minute (DP-261203-0000GQD, 3 Dec 2026) could not read its font,
 * and pdf.js only warns about that: the label printed with its lines and barcode and no
 * text at all. About 800 KB, loaded when the renderer warms at boot.
 */
export async function loadFonts(dir = STANDARD_FONTS) {
  const names = (await readdir(dir)).filter((name) => /\.(pfb|ttf)$/i.test(name));
  const fonts = new Map();
  for (const name of names) fonts.set(name, new Uint8Array(await readFile(join(dir, name))));
  if (fonts.size === 0) throw new Error(`font standar pdf.js tidak ada di ${dir}`);
  return fonts;
}

/**
 * The factory pdf.js calls for a font. It serves from memory and writes down whatever it
 * could not serve, so rasterizePdf can refuse the label: pdf.js would draw it without the
 * text.
 */
const fontFactory = (fonts, missing) => class MemoryStandardFonts {
  async fetch({ filename }) {
    const data = fonts.get(filename);
    if (!data) {
      missing.push(filename);
      throw new Error(`font ${filename} tidak tersedia`);
    }
    return data.slice();
  }
};

let engine = null;
const load = () => {
  engine ??= Promise.all([import('pdfjs-dist/legacy/build/pdf.mjs'), import('@napi-rs/canvas'), loadFonts()])
    .then(([pdfjs, canvas, fonts]) => ({ getDocument: pdfjs.getDocument, createCanvas: canvas.createCanvas, fonts }))
    // A failed start is not cached: the next print tries again instead of failing forever.
    .catch((error) => { engine = null; throw error; });
  return engine;
};

/** @returns {Promise<Uint8Array[]>} one TSPL job per page */
export async function rasterizePdf(bytes, printer = OKAY_D100, { fonts: given } = {}) {
  const { getDocument, createCanvas, fonts } = await load();
  const width = printer.widthMm * printer.dotsPerMm;
  const height = printer.heightMm * printer.dotsPerMm;
  const missing = [];
  const doc = await getDocument({
    data: new Uint8Array(bytes), disableFontFace: true, isEvalSupported: false, useSystemFonts: false,
    StandardFontDataFactory: fontFactory(given ?? fonts, missing), verbosity: 0,
  }).promise;
  const jobs = [];
  try {
    for (let n = 1; n <= doc.numPages; n += 1) {
      const page = await doc.getPage(n);
      const sized = page.getViewport({ scale: 1 });
      const at = placePage(sized.width, sized.height, { width, height, fit: printer.fit ?? 1 });
      const canvas = createCanvas(width, height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.translate(at.x, at.y);
      await page.render({ canvasContext: ctx, viewport: page.getViewport({ scale: at.scale }) }).promise;
      ctx.restore();
      const px = ctx.getImageData(0, 0, width, height).data;
      const mono = packMono(px, width, height, { black: 0 });
      const shape = { widthMm: printer.widthMm, heightMm: printer.heightMm, gapMm: printer.gapMm, blank: 0xff, speed: printer.speed ?? null, density: printer.density ?? null };
      // `compress` ('A' or 'B') is set on a printer profile only once a test print has
      // shown that printer unpacks zlib bitmaps (src/tspl-compress.js); off, it is plain.
      jobs.push(printer.compress ? tsplJobCompressed(mono, { ...shape, polarity: printer.compress }).job : tsplJob(mono, shape));
      page.cleanup();
    }
    // Better no label than a label with no address on it.
    if (missing.length > 0) {
      throw new Error(`label tidak dicetak: font ${[...new Set(missing)].join(', ')} tidak terbaca, teksnya akan hilang`);
    }
  } finally {
    await doc.destroy().catch(() => {});
  }
  return jobs;
}

/**
 * The first render after a start pays for loading pdf.js and compiling its paths - half
 * a second nobody should pay at the printer. Done once when the server comes up.
 */
export async function warm() {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  doc.addPage([298, 420]);
  await rasterizePdf(await doc.save());
  return true;
}
