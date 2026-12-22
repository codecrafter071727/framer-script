import { fetchUrl, log } from "./http.ts";
import {
  extractInternalLinks,
  extractScriptMain,
  extractSearchIndex,
  looksLikeFramer,
  parseFramerPage,
} from "./parse-page.ts";
import { isSkippablePath, pagePath } from "./urls.ts";
import type { PageRecord } from "./types.ts";

export type DiscoveredPage = {
  path: string;
  url: string;
  html: string;
  record: PageRecord;
};

function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map((match) => match[1].trim());
}

async function readSitemap(origin: string): Promise<string[]> {
  const found: string[] = [];
  const queue = [`${origin}/sitemap.xml`];
  const seen = new Set<string>();
  while (queue.length) {
    const url = queue.pop()!;
    if (seen.has(url)) continue;
    seen.add(url);
    try {
      const response = await fetchUrl(url, { timeoutMs: 20000 });
      if (response.status >= 400) continue;
      const locs = sitemapLocs(response.text);
      for (const loc of locs) {
        if (loc.endsWith(".xml")) queue.push(loc);
        else found.push(loc);
      }
    } catch {
      // A missing sitemap is normal; link crawling still finds pages.
    }
  }
  return found;
}

async function readSearchIndex(indexUrl: string): Promise<string[]> {
  try {
    const response = await fetchUrl(indexUrl, { timeoutMs: 20000 });
    if (response.status >= 400) return [];
    const data = JSON.parse(response.text) as Record<string, unknown>;
    return Object.keys(data);
  } catch {
    return [];
  }
}

export function routesFromScriptMain(source: string): string[] {
  return [...source.matchAll(/path:`([^`]+)`/g)].map((match) => match[1]);
}

export function transitionsFromScriptMain(source: string): unknown {
  const marker = "global:{";
  const start = source.indexOf(marker);
  if (start === -1) return null;
  let depth = 0;
  for (let i = start + "global:".length; i < source.length; i++) {
    const char = source[i];
    if (char === "{") depth++;
    if (char === "}") {
      depth--;
      if (depth === 0) {
        const literal = source.slice(start + "global:".length, i + 1);
        try {
          return Function(`"use strict"; return (${literal});`)();
        } catch {
          return { raw: literal };
        }
      }
    }
  }
  return null;
}

export async function discoverPages(options: {
  startUrl: URL;
  maxPages: number;
}): Promise<{
  origin: string;
  homeHtml: string;
  homeHeaders: Headers;
  siteId: string;
  scriptMain: string;
  pages: DiscoveredPage[];
  routePatterns: string[];
  warnings: string[];
}> {
  const warnings: string[] = [];
  const home = await fetchUrl(options.startUrl.href);
  if (home.status >= 400) {
    throw new Error(`Could not fetch ${options.startUrl.href} (HTTP ${home.status}).`);
  }
  if (!looksLikeFramer(home.text, home.headers)) {
    throw new Error(
      `${home.url} does not look like a published Framer site. Use the live framer.website, framer.app, or custom-domain URL.`,
    );
  }

  const origin = new URL(home.url).origin;
  const scriptMain = extractScriptMain(home.text);
  if (!scriptMain) {
    throw new Error("Found a Framer page, but could not locate script_main. The publish format may have changed.");
  }

  const siteId = home.headers.get("framer-site-id") || "";
  const script = await fetchUrl(scriptMain);
  const routePatterns = script.status < 400 ? routesFromScriptMain(script.text) : [];

  const pending = new Set<string>();
  const addPath = (pathname: string | null) => {
    if (!pathname || isSkippablePath(pathname)) return;
    if (pathname.includes(":")) return;
    pending.add(pathname);
  };

  addPath(pagePath(new URL(home.url), origin));
  addPath("/");
  addPath("/404");

  for (const loc of await readSitemap(origin)) {
    try {
      addPath(pagePath(new URL(loc), origin));
    } catch {
      // Ignore bad sitemap entries.
    }
  }

  const searchIndex = extractSearchIndex(home.text);
  if (searchIndex) {
    for (const key of await readSearchIndex(searchIndex)) {
      if (key.startsWith("/")) addPath(key === "/" ? "/" : key.replace(/\/$/, "") || "/");
    }
  }

  for (const pattern of routePatterns) {
    if (!pattern.includes(":")) addPath(pattern);
  }

  const pages: DiscoveredPage[] = [];
  const fetched = new Set<string>();

  while (pending.size && pages.length < options.maxPages) {
    const path = [...pending][0];
    pending.delete(path);
    if (fetched.has(path)) continue;
    fetched.add(path);

    const url = path === "/" ? `${origin}/` : `${origin}${path}`;
    log(`  page ${path}`);
    let response;
    const homePath = pagePath(new URL(home.url), origin);
    try {
      response = path === homePath ? home : await fetchUrl(url);
    } catch (error) {
      warnings.push(`Failed to fetch ${url}: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    const framerErrorPage = response.status === 404 && response.text.includes('id="main"') && response.text.includes("framer");
    if (response.status >= 400 && !framerErrorPage) {
      warnings.push(`Skipped ${url} (HTTP ${response.status}).`);
      continue;
    }
    const finalPath = pagePath(new URL(response.url), origin) ?? path;
    if (pages.some((page) => page.path === finalPath)) continue;

    let record: PageRecord;
    try {
      record = parseFramerPage(response.text, finalPath);
    } catch (error) {
      warnings.push(error instanceof Error ? error.message : String(error));
      continue;
    }
    pages.push({ path: finalPath, url: response.url, html: response.text, record });

    for (const link of extractInternalLinks(response.text, response.url)) {
      try {
        const parsed = new URL(link);
        parsed.hash = "";
        addPath(pagePath(parsed, origin));
      } catch {
        // Ignore invalid links.
      }
    }
  }

  if (pending.size) {
    warnings.push(`Stopped after ${options.maxPages} pages. ${pending.size} discovered paths were left out.`);
  }
  if (!pages.length) throw new Error("No Framer pages could be fetched.");

  pages.sort((a, b) => a.path.localeCompare(b.path));
  return {
    origin,
    homeHtml: home.text,
    homeHeaders: home.headers,
    siteId:
      siteId ||
      home.text.match(/data-fid="([^"]+)"/)?.[1] ||
      "",
    scriptMain,
    pages,
    routePatterns,
    warnings,
  };
}
