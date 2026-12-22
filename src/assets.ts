import { createHash } from "node:crypto";
import { fetchUrl, mapPool } from "./http.ts";
import { decodeHtmlUrl, extractUrls, isDownloadableAsset } from "./urls.ts";

export type SavedAsset = {
  url: string;
  file: string;
  bytes: number;
  body: Buffer;
};

const EXT_BY_TYPE: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/svg+xml": ".svg",
  "image/avif": ".avif",
  "image/x-icon": ".ico",
  "font/woff2": ".woff2",
  "font/woff": ".woff",
  "font/ttf": ".ttf",
  "font/otf": ".otf",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "audio/mpeg": ".mp3",
  "application/json": ".json",
  "application/pdf": ".pdf",
};

function extensionFor(urlString: string, contentType: string | null): string {
  const url = new URL(urlString);
  const fromPath = url.pathname.match(/\.[a-zA-Z0-9]{2,5}$/)?.[0];
  if (fromPath) return fromPath.toLowerCase();
  const type = (contentType ?? "").split(";")[0].trim().toLowerCase();
  return EXT_BY_TYPE[type] ?? ".bin";
}

export function collectAssetUrls(texts: string[], origin: string): string[] {
  const urls = new Set<string>();
  for (const text of texts) {
    for (const found of extractUrls(text)) {
      const clean = decodeHtmlUrl(found);
      if (isDownloadableAsset(clean, origin)) urls.add(clean);
    }
  }
  return [...urls];
}

export async function downloadAssets(
  urls: string[],
  warnings: string[],
): Promise<SavedAsset[]> {
  const saved = await mapPool(urls, 8, async (url) => {
    try {
      const response = await fetchUrl(url, { timeoutMs: 60000 });
      if (response.status >= 400) {
        warnings.push(`Asset ${url} returned HTTP ${response.status}.`);
        return null;
      }
      const ext = extensionFor(url, response.headers.get("content-type"));
      const hash = createHash("sha1").update(url).digest("hex").slice(0, 16);
      const file = `${hash}${ext}`;
      return { url, file: `assets/${file}`, bytes: response.body.length, body: response.body };
    } catch (error) {
      warnings.push(`Asset ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  });
  return saved.filter((item): item is SavedAsset => item !== null);
}

export function buildRewriter(options: {
  origin: string;
  assets: SavedAsset[];
  modules: { url: string; fileName: string }[];
  scriptMainFile: string;
}): (value: string) => string {
  const replacements: [string, string][] = [];

  for (const asset of options.assets) {
    replacements.push([asset.url, `/${asset.file}`]);
    const encoded = asset.url.replaceAll("&", "&amp;");
    if (encoded !== asset.url) replacements.push([encoded, `/${asset.file}`]);
  }
  for (const mod of options.modules) {
    replacements.push([mod.url, `/framer/modules/${mod.fileName}`]);
  }

  replacements.sort((a, b) => b[0].length - a[0].length);

  const origin = options.origin.replace(/\/$/, "");
  return (value: string) => {
    let next = value
      .replaceAll("https://framerusercontent.com/modules/", "/cdn/modules/")
      .replaceAll("https://framerusercontent.com/cms/", "/cdn/cms/");
    for (const [from, to] of replacements) {
      if (from && next.includes(from)) next = next.split(from).join(to);
    }
    next = next.split(`${origin}/`).join("/");
    next = next.split(origin).join("");
    next = next.replaceAll("https://events.framer.com/script?v=2", "");
    return next;
  };
}
