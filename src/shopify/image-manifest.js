import crypto from 'node:crypto';
import { readDoc, writeDoc } from '../store/index.js';
import { fetchProductImages, sizedUrl } from './images.js';

/**
 * Product pictures for the dashboard, from Shopify.
 *
 * The dashboard shows them from a small manifest in the state store, keyed by master SKU.
 * The manifest remembers what it was last given, so an unchanged picture costs nothing on
 * the next run.
 */

// Legacy storage key, kept as it is so the existing manifest (and the thumbnails on the dashboard) carry on.
export const IMAGES_PATHNAME = 'mekari/images.json';
export const THUMB_WIDTH = 240;

export async function loadImageManifest() {
  try {
    return (await readDoc(IMAGES_PATHNAME)) ?? { version: 1, images: {} };
  } catch {
    return { version: 1, images: {} };
  }
}

export async function saveImageManifest(manifest) {
  await writeDoc(IMAGES_PATHNAME, { ...manifest, version: 1, updated_at: new Date().toISOString() });
}

/** A picture's identity is its Shopify URL without the size parameter Shopify lets us add. */
export const imageKey = (url) => crypto.createHash('sha1').update(String(url).replace(/\?.*$/, '')).digest('hex').slice(0, 16);

/**
 * Shopify to the dashboard manifest.
 *
 * @returns {Promise<{total: number, changed: number, unknown: string[]}>}
 */
export async function refreshImageManifest() {
  const [{ images, unknown }, manifest] = await Promise.all([fetchProductImages(), loadImageManifest()]);

  let changed = 0;
  for (const image of images.values()) {
    const key = imageKey(image.url);
    const known = manifest.images[image.sku];
    if (known?.key === key && known?.thumb) continue;
    manifest.images[image.sku] = {
      ...(known ?? {}),
      sku: image.sku,
      source: image.source,
      key,
      url: image.url,
      thumb: sizedUrl(image.url, THUMB_WIDTH),
      alt: image.alt,
      at: new Date().toISOString(),
    };
    changed += 1;
  }
  if (changed > 0) await saveImageManifest(manifest);
  return { total: images.size, changed, unknown };
}
