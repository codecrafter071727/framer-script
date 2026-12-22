import { fetchUrl, mapPool } from "./http.ts";

export type CdnFile = {
  url: string;
  relative: string;
  body: Buffer;
};

const MODULE_URL_RE = /https:\/\/framerusercontent\.com\/(?:modules|cms)\/[^"'`\s)]+/g;
const CMS_REF_RE =
  /new URL\(\s*[`"'](\.\/[^`"']+\.framercms)[`"']\s*,\s*[`"'](https:\/\/framerusercontent\.com\/modules\/[^`"']+)[`"']\s*\)/g;
const RELATIVE_IMPORT_RE = /(?:from|import)\s*\(?\s*[`"'](\.\/[^`"']+)[`"']/g;

export function isPathPreservedCdnUrl(urlString: string): boolean {
  try {
    const url = new URL(urlString);
    return (
      url.hostname === "framerusercontent.com" &&
      (url.pathname.startsWith("/modules/") || url.pathname.startsWith("/cms/"))
    );
  } catch {
    return false;
  }
}

function localPath(urlString: string): string {
  const url = new URL(urlString);
  return `cdn${url.pathname}`;
}

export function collectCdnUrls(texts: string[]): string[] {
  const urls = new Set<string>();
  for (const text of texts) {
    for (const match of text.matchAll(MODULE_URL_RE)) {
      urls.add(match[0].replace(/[),.;]+$/g, ""));
    }
    for (const match of text.matchAll(CMS_REF_RE)) {
      const resolved = new URL(match[1], match[2]).href.replace("/modules/", "/cms/");
      urls.add(resolved);
    }
  }
  return [...urls];
}

export async function downloadCdnTree(seedUrls: string[], warnings: string[]): Promise<CdnFile[]> {
  const queue = [...seedUrls];
  const seen = new Set<string>();
  const files: CdnFile[] = [];

  while (queue.length) {
    const batch = queue.splice(0, 8).filter((url) => {
      if (seen.has(url) || !isPathPreservedCdnUrl(url)) return false;
      seen.add(url);
      return true;
    });
    if (!batch.length) continue;

    const downloaded = await mapPool(batch, 6, async (url) => {
      try {
        const response = await fetchUrl(url);
        if (response.status >= 400) {
          warnings.push(`CDN file ${url} returned HTTP ${response.status}.`);
          return null;
        }
        return { url, body: response.body, text: response.text };
      } catch (error) {
        warnings.push(`CDN file ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    });

    for (const item of downloaded) {
      if (!item) continue;
      files.push({ url: item.url, relative: localPath(item.url), body: item.body });
      if (!/\.(m?js)$/i.test(new URL(item.url).pathname)) continue;
      for (const match of item.text.matchAll(RELATIVE_IMPORT_RE)) {
        queue.push(new URL(match[1], item.url).href);
      }
      for (const match of item.text.matchAll(CMS_REF_RE)) {
        queue.push(new URL(match[1], match[2]).href.replace("/modules/", "/cms/"));
      }
      for (const match of item.text.matchAll(/[`"'](\.\/[^`"']+\.framercms)[`"']/g)) {
        queue.push(new URL(match[1], item.url).href.replace("/modules/", "/cms/"));
      }
    }
  }

  return files;
}

export function rewriteCdnUrls(value: string): string {
  return value.replaceAll("https://framerusercontent.com/modules/", "/cdn/modules/").replaceAll(
    "https://framerusercontent.com/cms/",
    "/cdn/cms/",
  );
}

/** `new URL(relative, base)` requires an absolute base, so local /cdn paths must include the origin at runtime. */
export function absolutizeCdnBases(source: string): string {
  return source
    .replace(/`\/cdn\//g, "`${globalThis.location.origin}/cdn/")
    .replace(/(["'])\/cdn\/([^"']*)\1/g, (_match, _quote, rest: string) => `(globalThis.location.origin+"/cdn/${rest}")`);
}
