import * as cheerio from "cheerio";
import type { PageRecord } from "./types.ts";

function attrsOf(node: cheerio.Cheerio<any>): Record<string, string> {
  const raw = node.attr() ?? {};
  const attrs: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === "string") attrs[key] = value;
  }
  return attrs;
}

function metaMap($: cheerio.CheerioAPI, attr: "property" | "name", prefix: string): Record<string, string> {
  const out: Record<string, string> = {};
  $(`meta[${attr}]`).each((_, el) => {
    const key = $(el).attr(attr) ?? "";
    const content = $(el).attr("content");
    if (key.startsWith(prefix) && content) out[key] = content;
  });
  return out;
}

function sectionBetween(html: string, start: string, end: string): string {
  const from = html.indexOf(start);
  const to = html.indexOf(end);
  if (from === -1 || to === -1 || to <= from) return "";
  return html.slice(from + start.length, to).trim();
}

function isRuntimeScript(code: string, attrs: Record<string, string>): boolean {
  if (attrs.src?.includes("events.framer.com")) return true;
  if (attrs.src?.includes("script_main")) return true;
  if (attrs.id === "__framer__appearAnimationsContent") return true;
  if (attrs.id === "__framer__breakpoints") return true;
  if (attrs.id === "__framer__handoverData") return true;
  if (code.includes("__framer_force_showing_editorbar_since")) return true;
  return false;
}

function isBootScript(code: string, attrs: Record<string, string>): boolean {
  if (attrs["data-framer-appear-animation"]) return true;
  if (code.includes("var animator=")) return true;
  if (code.includes("dataset.hydrated")) return true;
  if (code.includes("data-framer-preserve-params")) return true;
  if (code.includes('NODE_ENV:"production"') || code.includes("NODE_ENV:\"production\"")) return true;
  if (code.includes("window.process")) return true;
  return false;
}

export function parseFramerPage(html: string, path: string): PageRecord {
  const $ = cheerio.load(html);
  const main = $("#main");
  if (!main.length) {
    throw new Error(`Page ${path} has no #main root. This does not look like a published Framer page.`);
  }

  const styles: PageRecord["styles"] = [];
  $("style").each((_, el) => {
    const node = $(el);
    if (node.parents("#main").length) return;
    styles.push({ attrs: attrsOf(node), css: node.html() ?? "" });
  });

  const bootScripts: PageRecord["bootScripts"] = [];
  $("script").each((_, el) => {
    const node = $(el);
    const attrs = attrsOf(node);
    const code = node.html() ?? "";
    if (attrs.src) return;
    if (isRuntimeScript(code, attrs)) return;
    if (isBootScript(code, attrs)) bootScripts.push({ attrs, code });
  });

  const icons: PageRecord["icons"] = [];
  $("link[rel]").each((_, el) => {
    const rel = $(el).attr("rel") ?? "";
    const href = $(el).attr("href");
    if (!href) return;
    if (rel.includes("icon") || rel === "apple-touch-icon") {
      icons.push({ rel, href, media: $(el).attr("media") });
    }
  });

  const hydrate = main.attr("data-framer-hydrate-v2") ?? "";
  let routeId = "";
  try {
    routeId = JSON.parse(hydrate).routeId ?? "";
  } catch {
    routeId = main.attr("data-framer-hydrate") ?? "";
  }

  const htmlAttrs = attrsOf($("html"));
  const bodyAttrs = attrsOf($("body"));

  return {
    path,
    title: $("title").first().text().trim(),
    description: $('meta[name="description"]').attr("content") ?? "",
    lang: htmlAttrs.lang || "en",
    dir: htmlAttrs.dir || "ltr",
    htmlAttrs,
    bodyAttrs,
    canonical: $('link[rel="canonical"]').attr("href") ?? "",
    openGraph: metaMap($, "property", "og:"),
    twitter: metaMap($, "name", "twitter:"),
    icons,
    styles,
    mainAttrs: attrsOf(main),
    mainHtml: main.html() ?? "",
    hasBadge: $("#__framer-badge-container").length > 0,
    appear: $("#__framer__appearAnimationsContent").text() || "{}",
    breakpoints: $("#__framer__breakpoints").text() || "[]",
    handover: $("#__framer__handoverData").text() || "",
    bootScripts,
    customHead: [
      sectionBetween(html, "<!-- Start of headStart -->", "<!-- End of headStart -->"),
      sectionBetween(html, "<!-- Start of headEnd -->", "<!-- End of headEnd -->"),
    ]
      .filter(Boolean)
      .join("\n"),
    customBodyStart: sectionBetween(html, "<!-- Start of bodyStart -->", "<!-- End of bodyStart -->"),
    customBodyEnd: sectionBetween(html, "<!-- Start of bodyEnd -->", "<!-- End of bodyEnd -->"),
    routeId,
  };
}

export function looksLikeFramer(html: string, headers: Headers): boolean {
  const server = headers.get("server") ?? "";
  return (
    /framer/i.test(server) ||
    headers.has("framer-site-id") ||
    /name="generator"\s+content="Framer/i.test(html) ||
    html.includes("framerusercontent.com") ||
    html.includes("data-framer-hydrate")
  );
}

export function extractSearchIndex(html: string): string | null {
  const match = html.match(/name="framer-search-index"\s+content="([^"]+)"/i);
  return match?.[1] ?? null;
}

export function extractScriptMain(html: string): string | null {
  const match = html.match(/https:\/\/framerusercontent\.com\/sites\/[^"' ]+\/script_main\.[^"' ]+\.mjs/);
  return match?.[0] ?? null;
}

export function extractModulePreloads(html: string): string[] {
  return [...html.matchAll(/rel="modulepreload"[^>]*href="([^"]+)"|href="([^"]+)"[^>]*rel="modulepreload"/g)].map(
    (match) => match[1] || match[2],
  );
}

export function extractInternalLinks(html: string, base: string): string[] {
  const $ = cheerio.load(html);
  const links: string[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (href) links.push(new URL(href, base).href);
  });
  return links;
}
