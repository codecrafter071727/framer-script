const ASSET_HOSTS = new Set([
  "framerusercontent.com",
  "fonts.gstatic.com",
  "fonts.googleapis.com",
]);

export function normalizeInputUrl(input: string): URL {
  const trimmed = input.trim();
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const url = new URL(withProtocol);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Only http and https URLs can be converted: ${input}`);
  }
  url.hash = "";
  return url;
}

export function pagePath(url: URL, origin: string): string | null {
  if (url.origin !== origin) return null;
  let pathname = decodeURIComponent(url.pathname || "/");
  if (!pathname.startsWith("/")) pathname = `/${pathname}`;
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);
  return pathname || "/";
}

export function absoluteUrl(href: string, base: string): string | null {
  const value = href.trim();
  if (!value || value.startsWith("data:") || value.startsWith("blob:") || value.startsWith("mailto:") || value.startsWith("tel:") || value.startsWith("javascript:")) {
    return null;
  }
  try {
    return new URL(value, base).href;
  } catch {
    return null;
  }
}

export function isSkippablePath(pathname: string): boolean {
  return (
    pathname.startsWith("/_next") ||
    pathname.endsWith(".xml") ||
    pathname.endsWith(".txt") ||
    pathname.endsWith(".json") ||
    pathname.endsWith(".mjs") ||
    pathname.endsWith(".js") ||
    pathname.endsWith(".css")
  );
}

export function decodeHtmlUrl(value: string): string {
  return value
    .replaceAll("&amp;", "&")
    .replaceAll("&#38;", "&")
    .replaceAll("&quot;", '"')
    .trim();
}

const URL_RE = /(?:https?:)?\/\/[^\s"'<>\\)`{},]+/gi;

export function extractUrls(text: string): string[] {
  const found = new Set<string>();
  const decoded = decodeHtmlUrl(text);
  for (const match of decoded.matchAll(URL_RE)) {
    let raw = match[0].replace(/[),.;\]]+$/g, "");
    if (raw.startsWith("//")) raw = `https:${raw}`;
    try {
      const url = new URL(raw);
      url.hash = "";
      found.add(url.href);
    } catch {
      // Ignore malformed URL fragments inside minified code.
    }
  }
  return [...found];
}

export function isDownloadableAsset(urlString: string, origin: string): boolean {
  try {
    const url = new URL(urlString);
    if (ASSET_HOSTS.has(url.hostname)) {
      if (url.pathname.endsWith(".mjs") || url.pathname.endsWith("/")) return false;
      if (url.pathname.startsWith("/modules/") || url.pathname.startsWith("/cms/")) return false;
      return /\.[a-zA-Z0-9]{2,5}$/.test(url.pathname);
    }
    if (url.origin === origin) {
      return /\.(png|jpe?g|gif|webp|svg|avif|ico|woff2?|ttf|otf|mp4|webm|mov|mp3|wav|pdf|json)(\?|$)/i.test(
        url.pathname + url.search,
      );
    }
    return false;
  } catch {
    return false;
  }
}

export function isFramerModuleUrl(urlString: string): boolean {
  try {
    const url = new URL(urlString);
    return (
      (url.hostname === "framerusercontent.com" && url.pathname.includes("/sites/") && url.pathname.endsWith(".mjs")) ||
      (url.hostname === "framer.com" && url.pathname.startsWith("/m/") && url.pathname.endsWith(".mjs"))
    );
  } catch {
    return false;
  }
}

export function fileSlug(pathname: string): string {
  if (pathname === "/") return "index";
  return pathname
    .replace(/^\//, "")
    .split("/")
    .map((part) => part.replace(/[^a-zA-Z0-9._-]+/g, "-") || "page")
    .join("__");
}
