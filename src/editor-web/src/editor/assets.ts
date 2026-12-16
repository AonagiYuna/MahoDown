import { sendBridgeRequest } from '../bridge';
import { DOC_ASSET_ORIGIN } from './markdown';

/** dataUrl → relative path for save round-trip */
const dataUrlToRelative = new Map<string, string>();
/** relative path → dataUrl cache for fast flicker-free preview & rich display */
const relativeToDataUrl = new Map<string, string>();
/** in-flight requests deduped by relative path */
const inFlight = new Map<string, Promise<string | null>>();

export function clearAssetCache(): void {
  dataUrlToRelative.clear();
  relativeToDataUrl.clear();
  inFlight.clear();
}

export function rememberDataUrl(dataUrl: string, relativePath: string): void {
  const clean = normalizeRelative(relativePath);
  dataUrlToRelative.set(dataUrl, clean);
  relativeToDataUrl.set(clean, dataUrl);
}

export function getCachedAssetDataUrl(relativePath: string): string | undefined {
  return relativeToDataUrl.get(normalizeRelative(relativePath));
}

export function collapseAssetUrls(markdown: string): string {
  let result = markdown;
  for (const [dataUrl, relative] of dataUrlToRelative) {
    if (result.includes(dataUrl)) {
      result = result.split(dataUrl).join(relative);
    }
  }

  // Also collapse virtual-host form.
  const escaped = DOC_ASSET_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  result = result.replace(
    new RegExp(`!\\[([^\\]]*)\\]\\(${escaped}/([^)\\s]+)(?:\\s+"[^"]*")?\\)`, 'g'),
    '![$1]($2)'
  );
  return result;
}

function isRemoteOrData(url: string): boolean {
  return /^(https?:|data:|blob:)/i.test(url) && !url.startsWith(DOC_ASSET_ORIGIN);
}

export function normalizeRelative(url: string): string {
  return url
    .trim()
    .replace(new RegExp(`^${DOC_ASSET_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`), '')
    .replace(/^\.\//, '')
    .replace(/\\/g, '/');
}

export async function readAssetDataUrl(relativePath: string): Promise<string | null> {
  const clean = normalizeRelative(relativePath);
  if (!clean || isRemoteOrData(clean)) {
    return null;
  }
  const cached = relativeToDataUrl.get(clean);
  if (cached) {
    return cached;
  }
  const existing = inFlight.get(clean);
  if (existing) {
    return existing;
  }
  const promise = sendBridgeRequest<{ dataUrl: string; relativePath?: string }>('file:readAsset', {
    relativePath: clean
  })
    .then((response) => {
      if (response?.dataUrl) {
        rememberDataUrl(response.dataUrl, response.relativePath ?? clean);
        // Also index under requested key in case backend normalized differently
        relativeToDataUrl.set(clean, response.dataUrl);
        return response.dataUrl;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      inFlight.delete(clean);
    });
  inFlight.set(clean, promise);
  return promise;
}

/** Expand relative image paths to data URLs so Milkdown / Print / HTML export can always render them. */
export async function expandImagesForDisplay(markdown: string): Promise<string> {
  const re = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
  const matches = [...markdown.matchAll(re)];
  if (matches.length === 0) {
    return markdown;
  }

  // Fetch all unique relative images in parallel
  const uniqueRel = new Set<string>();
  for (const match of matches) {
    const rawUrl = match[2] ?? '';
    if (!rawUrl || isRemoteOrData(rawUrl) || rawUrl.startsWith('data:')) continue;
    const relative = normalizeRelative(rawUrl);
    if (relative && !relative.startsWith('http')) {
      uniqueRel.add(relative);
    }
  }

  await Promise.all([...uniqueRel].map((rel) => readAssetDataUrl(rel)));

  return markdown.replace(re, (full, alt: string, rawUrl: string) => {
    if (!rawUrl || isRemoteOrData(rawUrl) || rawUrl.startsWith('data:')) {
      return full;
    }
    const relative = normalizeRelative(rawUrl);
    const dataUrl = relativeToDataUrl.get(relative);
    if (!dataUrl) {
      return full;
    }
    return `![${alt}](${dataUrl})`;
  });
}

/**
 * Hydrate local `<img data-local-src="...">` elements inside split preview DOM
 * by resolving them through Tauri `file:readAsset` into cached Data URLs.
 */
export async function hydratePreviewImages(root: ParentNode): Promise<void> {
  const imgs = Array.from(root.querySelectorAll<HTMLImageElement>('img[data-local-src]'));
  if (!imgs.length) return;

  await Promise.all(
    imgs.map(async (img) => {
      const rel = img.dataset.localSrc;
      if (!rel) return;
      if (img.src.startsWith('data:')) return;
      const dataUrl = await readAssetDataUrl(rel);
      if (dataUrl && img.isConnected) {
        img.src = dataUrl;
      }
    })
  );
}
