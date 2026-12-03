import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { rasterizePdf, loadFonts } from '../src/label-raster.js';
import { inkBands, OKAY_D100 } from '../src/direct-print.js';

const label = async (text) => {
  const doc = await PDFDocument.create();
  const page = doc.addPage([298, 420]);
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawText(text, { x: 20, y: 380, size: 22, font, color: rgb(0, 0, 0) });
  page.drawRectangle({ x: 10, y: 10, width: 278, height: 400, borderWidth: 2, borderColor: rgb(0, 0, 0), color: rgb(1, 1, 1) });
  return doc.save();
};

test('a label PDF becomes one TSPL job per page, drawn at the bench printer\'s fit', async () => {
  const bytes = await label('PICK-000013761');
  const jobs = await rasterizePdf(bytes);
  assert.equal(jobs.length, 1);
  const text = Buffer.from(jobs[0]).toString('latin1');
  assert.match(text, /^SIZE 100 mm,150 mm\r\nGAP 2 mm,0 mm\r\nSPEED 6\r\nDENSITY 10\r\nDIRECTION 0\r\nCLS\r\n/);
  // Only the inked columns go: the page is drawn at 70% of the paper, centred, so the
  // bitmap starts past the left margin and is narrower than the 100-byte row.
  const [, x, w] = text.match(/BITMAP (\d+),\d+,(\d+),\d+,0,/).map(Number);
  assert.ok(x > 0 && x % 8 === 0, `x ${x}`);
  assert.ok(w > 60 && w < 100, `width ${w} bytes`);
  assert.ok(text.endsWith('PRINT 1,1\r\n'));
  // The frame drawn 10pt in from the page edge lands inside the fitted, centred box.
  const widthDots = OKAY_D100.widthMm * OKAY_D100.dotsPerMm;
  const boxW = Math.round(298 * Math.min((widthDots * OKAY_D100.fit) / 298, (1200 * OKAY_D100.fit) / 420));
  assert.ok(boxW > 500 && boxW < 600, `page drawn ${boxW} dots wide`);
});

test('a blank page sends the size and PRINT, and not a single row of dots', async () => {
  const doc = await PDFDocument.create();
  doc.addPage([298, 420]);
  const [job] = await rasterizePdf(await doc.save());
  const text = Buffer.from(job).toString('latin1');
  assert.doesNotMatch(text, /BITMAP/);
  assert.match(text, /PRINT 1,1/);
});

test('ink bands of a rendered label are few and bounded', async () => {
  const [job] = await rasterizePdf(await label('X'));
  const text = Buffer.from(job).toString('latin1');
  const bands = (text.match(/BITMAP \d+,(\d+),\d+,(\d+),0,/g) ?? []).length;
  assert.ok(bands >= 1 && bands <= 6, `${bands} bands`);
  assert.ok(inkBands !== undefined);
});

const fontsDir = createRequire(import.meta.url).resolve('pdfjs-dist/package.json').replace(/package\.json$/, 'standard_fonts/');
const inked = (job) => Buffer.from(job).length;

test('text still prints after the font files vanish from disk, as during a deploy', async () => {
  // npm ci deletes node_modules under the running server; DP-261203-0000GQD printed in
  // that minute with its lines and barcode and none of its text.
  const dir = await mkdtemp(join(tmpdir(), 'fonts-'));
  await cp(fontsDir, dir, { recursive: true });
  const fonts = await loadFonts(dir);
  await rm(dir, { recursive: true, force: true });

  const [withText] = await rasterizePdf(await label('JL RA KARTINI NO 18 MAKASSAR'), undefined, { fonts });
  const [frameOnly] = await rasterizePdf(await label(''), undefined, { fonts });
  assert.ok(inked(withText) > inked(frameOnly) + 1000, `${inked(withText)} vs ${inked(frameOnly)} bytes`);
});

test('a label whose font cannot be read is refused, not printed blank', async () => {
  const bytes = await label('DANEYA');
  await assert.rejects(
    () => rasterizePdf(bytes, undefined, { fonts: new Map() }),
    /label tidak dicetak: font .* tidak terbaca/,
  );
});
