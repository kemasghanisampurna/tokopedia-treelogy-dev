import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { packMono, tsplJob, OKAY_D100, directPrintHostPage } from '../src/direct-print.js';
import { tsplJobCompressed, drawnPage, inkBlock, COMPRESS_MODE } from '../src/tspl-compress.js';
import { rasterizePdf } from '../src/label-raster.js';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { code128Modules } from '../src/shopify/label.js';

/*
 * A label-shaped PDF without pictures: frame, a Code 128 barcode, lines of small and
 * large text. The real Shopify sheet carries a PNG mark, and rendering a PDF picture
 * through pdf.js + @napi-rs/canvas makes Node abort while it shuts down (seen on Node
 * 24 and 26, 2 Dec 2026, with the old plain encoder too) - harmless in the server,
 * which does not exit, but fatal to a test file.
 */
async function labelPdf(number) {
  const doc = await PDFDocument.create();
  const page = doc.addPage([283.46, 425.2]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  page.drawRectangle({ x: 8, y: 8, width: 267, height: 409, borderWidth: 0.7, borderColor: rgb(0, 0, 0) });
  page.drawText('PICK-000000712', { x: 14, y: 400, size: 7, font: bold });
  page.drawText('Shopify', { x: 14, y: 370, size: 13, font: bold });
  const modules = code128Modules(number);
  const unit = 230 / modules.reduce((a, b) => a + b, 0);
  let x = 26;
  modules.forEach((n, i) => { if (i % 2 === 0) page.drawRectangle({ x, y: 300, width: n * unit, height: 34, color: rgb(0, 0, 0) }); x += n * unit; });
  page.drawText(number, { x: 110, y: 288, size: 9, font: bold });
  const lines = ['Kepada : Anik Maturafiah', 'No.Telp : 0812-3456-7890', 'Jln. Belida 1 Blok C2 no 21 Rt 31, Timbau, Tenggarong', 'Kalimantan Timur, 75511, ID',
    'Inside Out Moringa Protocol - 60 Days   270 Moringa Capsules   6', 'TREELOGY Mystery Gift   GFT-MYST-001   6', 'Catatan : titip di pos satpam', 'Total Qty : 12'];
  lines.forEach((t, i) => page.drawText(t, { x: 14, y: 260 - i * 11, size: 6.5, font: i % 2 ? font : bold }));
  for (let i = 0; i < 6; i += 1) page.drawLine({ start: { x: 14, y: 160 - i * 12 }, end: { x: 270, y: 160 - i * 12 }, thickness: 0.25 });
  return doc.save();
}
import { compressionLab, LAB_STEPS } from '../src/print-lab.js';

const W = 800, H = 1200, WB = 100;

// A page with text-like strokes, a barcode-like run and isolated dots.
function busyPage(seed = 1) {
  const rgba = new Uint8Array(W * H * 4).fill(255);
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const dot = (x, y) => rgba.set([0, 0, 0, 255], (y * W + x) * 4);
  for (let k = 0; k < 400; k += 1) {
    const x0 = 120 + Math.floor(rnd() * 540), y0 = 30 + Math.floor(rnd() * 800), w = 1 + Math.floor(rnd() * 30), h = 1 + Math.floor(rnd() * 12);
    for (let y = y0; y < y0 + h; y += 1) for (let x = x0; x < x0 + w; x += 1) dot(x, y);
  }
  for (let x = 140; x < 660; x += 1) if (Math.floor(x / (1 + (x % 4))) % 2) for (let y = 900; y < 980; y += 1) dot(x, y);
  return packMono(rgba, W, H, { black: 0 });
}

test('a compressed job is exactly the byte layout Xprinter\'s SDK sends', () => {
  const mono = busyPage(7);
  const { job, compressed, packed } = tsplJobCompressed(mono, { speed: 6, density: 10 });
  assert.equal(compressed, true);
  const text = Buffer.from(job).toString('latin1');
  assert.match(text, /^SIZE 100 mm,150 mm\r\nGAP 2 mm,0 mm\r\nSPEED 6\r\nDENSITY 10\r\nDIRECTION 0\r\nCLS\r\nBITMAP \d+,\d+,\d+,\d+,3,\d+,/);
  const m = text.match(/BITMAP (\d+),(\d+),(\d+),(\d+),3,(\d+),/);
  assert.equal(Number(m[5]), packed);
  const start = m.index + m[0].length;
  // zlib with its header (Deflater, not nowrap): 0x78 first, Adler-32 at the end.
  assert.equal(job[start], 0x78);
  assert.doesNotThrow(() => zlib.inflateSync(job.subarray(start, start + packed)));
  assert.equal(Buffer.from(job.subarray(start + packed)).toString('latin1'), '\r\nPRINT 1,1\r\n');
  assert.equal(COMPRESS_MODE, 3);
});

test('the printer draws the same dots from the compressed job as from the plain one', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const mono = busyPage(seed);
    const plain = drawnPage(tsplJob(mono), { widthBytes: WB, height: H });
    for (const polarity of ['A', 'B']) {
      const { job } = tsplJobCompressed(mono, { polarity });
      const drawn = drawnPage(job, { widthBytes: WB, height: H, polarity });
      assert.equal(Buffer.compare(Buffer.from(drawn), Buffer.from(plain)), 0, `seed ${seed} polarity ${polarity}`);
      // And both are the page itself.
      assert.equal(Buffer.compare(Buffer.from(drawn), Buffer.from(mono.bytes)), 0);
    }
  }
});

test('polarity B sends every row inverted, A sends them as plain BITMAP does', () => {
  const mono = busyPage(9);
  const block = inkBlock(mono);
  const rowsOf = (job) => { const t = Buffer.from(job).toString('latin1'); const m = t.match(/BITMAP \d+,\d+,\d+,\d+,3,(\d+),/); const s = m.index + m[0].length; return zlib.inflateSync(job.subarray(s, s + Number(m[1]))); };
  assert.equal(Buffer.compare(rowsOf(tsplJobCompressed(mono, { polarity: 'A' }).job), Buffer.from(block.rows)), 0);
  assert.equal(Buffer.compare(rowsOf(tsplJobCompressed(mono, { polarity: 'B' }).job), Buffer.from(block.rows.map((b) => b ^ 0xff))), 0);
});

test('a white page stays the plain job with no bitmap', () => {
  const white = packMono(new Uint8Array(16 * 4 * 4).fill(255), 16, 4, { black: 0 });
  const { job, compressed } = tsplJobCompressed(white);
  assert.equal(compressed, false);
  assert.doesNotMatch(Buffer.from(job).toString('latin1'), /BITMAP/);
});

test('a real-shaped label: compressed is several times smaller and draws the very same page', async () => {
  const pdf = await labelPdf('10926');
  const [plain] = await rasterizePdf(pdf, { ...OKAY_D100, compress: null });
  const [packedA] = await rasterizePdf(pdf, { ...OKAY_D100, compress: 'A' });
  const [packedB] = await rasterizePdf(pdf, { ...OKAY_D100, compress: 'B' });
  assert.match(Buffer.from(plain).toString('latin1'), /BITMAP \d+,\d+,\d+,\d+,0,/);
  assert.match(Buffer.from(packedA).toString('latin1'), /BITMAP \d+,\d+,\d+,\d+,3,\d+,/);
  assert.ok(packedA.length * 3 < plain.length, `${packedA.length} vs ${plain.length}`);
  const base = drawnPage(plain, { widthBytes: WB, height: H });
  assert.equal(Buffer.compare(Buffer.from(drawnPage(packedA, { widthBytes: WB, height: H })), Buffer.from(base)), 0);
  assert.equal(Buffer.compare(Buffer.from(drawnPage(packedB, { widthBytes: WB, height: H, polarity: 'B' })), Buffer.from(base)), 0);
});

test('the printer profile leaves compression off until a test print proves it', () => {
  assert.equal(OKAY_D100.compress, null);
});

test('the lab prints one made-up label three ways', async () => {
  // The real lab draws the Shopify sheet; here the same steps over a picture-free label.
  const steps = await compressionLab({ build: (order) => labelPdf(order.id.replace('#', '')) });
  assert.deepEqual(steps.map((s) => s.key), LAB_STEPS.map((s) => s.key));
  const text = (s) => Buffer.from(s.tspl, 'base64').toString('latin1');
  assert.match(text(steps[0]), /BITMAP \d+,\d+,\d+,\d+,0,/);
  assert.match(text(steps[1]), /BITMAP \d+,\d+,\d+,\d+,3,\d+,/);
  assert.match(text(steps[2]), /BITMAP \d+,\d+,\d+,\d+,3,\d+,/);
  assert.ok(steps[1].bytes * 3 < steps[0].bytes);
  // Made up: no real buyer on a test label.
  const pdfText = JSON.stringify(steps.map((s) => s.title));
  assert.match(pdfText, /BIASA/);
});

test('only the owner and admins get the Tes kompres button', () => {
  const printer = OKAY_D100;
  const withLab = directPrintHostPage({ printer, go: '/api/dashboard?view=labels', lab: true });
  const without = directPrintHostPage({ printer, go: '/api/dashboard?view=labels' });
  assert.match(withLab, /id="lab"/);
  assert.match(withLab, /data-lab="a"/);
  assert.doesNotMatch(without, /id="lab"|data-lab=/);
  const script = withLab.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.match(script, /fetch\(HOST \+ '&lab=compress'/);
});
