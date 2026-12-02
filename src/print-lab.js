import { buildShopifyLabel } from './shopify/label.js';
import { rasterizePdf } from './label-raster.js';
import { OKAY_D100 } from './direct-print.js';

/**
 * The compression test the printer bar offers the owner and admins (2 Dec 2026).
 *
 * Three copies of one label, and the printer decides which ones come out right:
 *   1. BIASA: plain BITMAP, as every label is sent today.
 *   2. KOMPRES A: zlib, rows as Xprinter's SDK packs them.
 *   3. KOMPRES B: zlib, rows inverted.
 * The label is the real Shopify sheet through the real renderer - barcode, small text,
 * the bag mark - filled with made-up data, so no buyer's details are printed. Only the
 * order number differs between the three, and it says which copy is which; everything
 * else must match BIASA dot for dot.
 */
const SAMPLE = {
  channel: 'shopify', createdAt: 1796180400, total: 0, status: 'PAID/UNFULFILLED', stage: 'to_ship',
  buyer: 'Contoh Pembeli', buyerPhone: '0812-0000-0000',
  shipTo: 'Jl. Contoh Alamat No. 1, RT 01/RW 02, Kelurahan Contoh, Kecamatan Contoh, Kota Contoh, 12345',
  weightGram: 1200, note: 'label tes printer, bukan pesanan',
  finance: { shipping: 0 },
  lines: [
    { sku: 'TES-SKU-001', name: 'Produk contoh dengan nama yang panjang supaya terbungkus dua baris', variant: '60 kapsul', qty: 2 },
    { sku: 'TES-SKU-002', name: 'Produk contoh kedua', variant: '', qty: 1 },
  ],
};

export const LAB_STEPS = [
  { key: 'plain', title: 'BIASA', id: 'TES-BIASA', compress: null },
  { key: 'a', title: 'KOMPRES A', id: 'TES-KOMPRES-A', compress: 'A' },
  { key: 'b', title: 'KOMPRES B', id: 'TES-KOMPRES-B', compress: 'B' },
];

/** @returns {Promise<{key: string, title: string, bytes: number, tspl: string}[]>} base64 TSPL per step */
export async function compressionLab({ printer = OKAY_D100, build = buildShopifyLabel, raster = rasterizePdf } = {}) {
  const out = [];
  for (const step of LAB_STEPS) {
    // eslint-disable-next-line no-await-in-loop
    const pdf = await build({ ...SAMPLE, id: `#${step.id}` }, { pick: '000000000', printedAt: SAMPLE.createdAt });
    // eslint-disable-next-line no-await-in-loop
    const [job] = await raster(pdf, { ...printer, compress: step.compress });
    out.push({ key: step.key, title: step.title, bytes: job.length, tspl: Buffer.from(job).toString('base64') });
  }
  return out;
}
