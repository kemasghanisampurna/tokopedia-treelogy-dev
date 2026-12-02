import zlib from 'node:zlib';
import { inkBands, inkColumns, tsplJob } from './direct-print.js';

/**
 * A TSPL label with its picture zlib-compressed, for printers that can unpack it.
 *
 * Over the iPad's Bluetooth every byte costs time: a Shopee waybill is ~36 KB raw and
 * ~8 KB compressed (measured 2 Dec 2026), about 5.5 s against 1.3 s.
 *
 * The OKAY D100 is a rebadged 4BARCODE 4B-2054L from Xinye, the Xprinter maker. The
 * byte layout here is the one Xprinter's own Android SDK sends: its classes.jar was taken
 * apart on 2 Dec 2026, so this is the SDK's layout and not a guess.
 *   - TSPLPrinter.bitmapCompression writes
 *     `BITMAP x,y,widthBytes,height,3,<compressed length>,<zlib bytes>\r\n`
 *     (TSPLConst.BMP_MODE_OVERWRITE_C = 3).
 *   - net.posprinter.d.a compresses with `new Deflater(3)`: zlib with its header and
 *     Adler-32 trailer.
 *   - The rows are packed by the same routine as plain BITMAP, so a 0 bit is a dot
 *     ("A").
 * The SDK's manual says compression works on "some models". This printer is unproven
 * until a test print shows it, so polarity "B" (1 = dot, as another maker's app sends)
 * is kept as the fallback to test, and the profile switch stays off until then.
 *
 * Every job is unpacked again here and compared with the rows it came from. A job that
 * does not round-trip bit for bit is not sent; the plain one goes instead.
 */

export const COMPRESS_MODE = 3;

/**
 * The rows that carry ink, cut to the inked columns, as one block: [top, bottom) by
 * [left, right) in bytes. With compression, white rows cost next to nothing, so one block
 * beats a BITMAP per band.
 */
export function inkBlock(mono, { blank = 0xff } = {}) {
  const bands = inkBands(mono, { blank });
  if (bands.length === 0) return null;
  const [left, right] = inkColumns(mono, { blank });
  const top = bands[0][0];
  const bottom = bands[bands.length - 1][1];
  const span = right - left;
  const rows = new Uint8Array(span * (bottom - top));
  for (let y = top; y < bottom; y += 1) {
    rows.set(mono.bytes.subarray(y * mono.widthBytes + left, y * mono.widthBytes + right), (y - top) * span);
  }
  return { left, top, span, height: bottom - top, rows };
}

/**
 * @param {{bytes: Uint8Array, widthBytes: number, height: number}} mono packed `black: 0`,
 *   as tsplJob takes it
 * @param {object} options the tsplJob options, plus `polarity`: 'A' sends the rows as
 *   they are (0 = dot, as Xprinter's SDK does), 'B' inverts them (1 = dot)
 * @returns {{job: Uint8Array, compressed: boolean, raw: number, packed: number}}
 */
export function tsplJobCompressed(mono, { widthMm = 100, heightMm = 150, gapMm = 2, rotate = false, blank = 0xff, speed = null, density = null, polarity = 'A' } = {}) {
  const plain = () => tsplJob(mono, { widthMm, heightMm, gapMm, rotate, blank, speed, density });
  const block = inkBlock(mono, { blank });
  // A white label has nothing to compress: the plain job sends no bitmap at all.
  if (!block) { const job = plain(); return { job, compressed: false, raw: 0, packed: 0 }; }

  const rows = polarity === 'B' ? block.rows.map((b) => b ^ 0xff) : block.rows;
  const packed = zlib.deflateSync(rows, { level: 9 });
  // Unpacked again and compared, so a job that would not draw the same dots is not sent.
  let same = false;
  try { same = Buffer.compare(zlib.inflateSync(packed), Buffer.from(rows.buffer, rows.byteOffset, rows.byteLength)) === 0; } catch { same = false; }
  if (!same) { const job = plain(); return { job, compressed: false, raw: block.rows.length, packed: 0 }; }

  const ascii = (text) => Buffer.from(text, 'latin1');
  const tuning = `${speed ? `SPEED ${speed}\r\n` : ''}${density ? `DENSITY ${density}\r\n` : ''}`;
  const job = Buffer.concat([
    ascii(`SIZE ${widthMm} mm,${heightMm} mm\r\nGAP ${gapMm} mm,0 mm\r\n${tuning}DIRECTION ${rotate ? 1 : 0}\r\nCLS\r\n`),
    ascii(`BITMAP ${block.left * 8},${block.top},${block.span},${block.height},${COMPRESS_MODE},${packed.length},`),
    packed,
    ascii('\r\nPRINT 1,1\r\n'),
  ]);
  return { job: new Uint8Array(job.buffer, job.byteOffset, job.byteLength), compressed: true, raw: block.rows.length, packed: packed.length };
}

/**
 * The page a printer that understands mode 3 would draw from a job, as packed rows of the
 * full width - for the tests, and for checking a real label end to end. Plain BITMAPs
 * (mode 0) and compressed ones (mode 3) both land; `polarity` says how mode 3 was packed.
 */
export function drawnPage(job, { widthBytes, height, blank = 0xff, polarity = 'A' }) {
  const page = new Uint8Array(widthBytes * height).fill(blank);
  const bytes = Buffer.from(job.buffer, job.byteOffset, job.byteLength);
  const text = bytes.toString('latin1');
  const head = /BITMAP (\d+),(\d+),(\d+),(\d+),(\d+),(?:(\d+),)?/g;
  let m;
  while ((m = head.exec(text))) {
    const [x, y, w, h, mode] = m.slice(1, 6).map(Number);
    const start = m.index + m[0].length;
    let rows;
    if (mode === COMPRESS_MODE) {
      const length = Number(m[6]);
      rows = zlib.inflateSync(bytes.subarray(start, start + length));
      if (polarity === 'B') rows = rows.map((b) => b ^ 0xff);
      head.lastIndex = start + length;
    } else {
      // A plain BITMAP has no length field: the regex took the first data bytes as one
      // if they happened to be digits and a comma. Step back to the true start.
      const plainStart = m.index + `BITMAP ${x},${y},${w},${h},${mode},`.length;
      rows = bytes.subarray(plainStart, plainStart + w * h);
      head.lastIndex = plainStart + w * h;
    }
    for (let r = 0; r < h; r += 1) page.set(rows.subarray(r * w, (r + 1) * w), (y + r) * widthBytes + x / 8);
  }
  return page;
}
