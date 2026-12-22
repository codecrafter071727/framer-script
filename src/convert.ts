import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { downloadAssets, buildRewriter, collectAssetUrls } from "./assets.ts";
import { absolutizeCdnBases, collectCdnUrls, downloadCdnTree } from "./cdn.ts";
import { deepFetchInBrowser } from "./browser.ts";
import { collectDesign } from "./design.ts";
import { discoverPages, transitionsFromScriptMain } from "./discover.ts";
import { fetchUrl, log } from "./http.ts";
import { generateNextProject } from "./generate-next.ts";
import { downloadModuleGraph, rewriteModules } from "./modules.ts";
import { extractModulePreloads, extractSearchIndex } from "./parse-page.ts";
import { rewritePage } from "./rewrite-page.ts";
import { normalizeInputUrl } from "./urls.ts";
import type { SiteCapture } from "./types.ts";

export type ConvertOptions = {
  url: string;
  outDir: string;
  maxPages: number;
  browser: boolean;
};

export async function convertSite(options: ConvertOptions): Promise<SiteCapture> {
  const startUrl = normalizeInputUrl(options.url);
  log(`Converting ${startUrl.href}`);
  log("Discovering pages");

  const discovered = await discoverPages({ startUrl, maxPages: options.maxPages });
  const warnings = [...discovered.warnings];

  const scriptResponse = await fetchUrl(discovered.scriptMain);
  const pageTransitions = scriptResponse.status < 400 ? transitionsFromScriptMain(scriptResponse.text) : null;

  const seeds = new Set<string>([discovered.scriptMain]);
  for (const page of discovered.pages) {
    for (const preload of extractModulePreloads(page.html)) {
      if (preload.includes("framer.com/edit/")) continue;
      seeds.add(preload);
    }
  }

  log("Downloading Framer modules");
  const graph = await downloadModuleGraph([...seeds]);
  warnings.push(...graph.warnings);

  const browserUrls: string[] = [];
  if (options.browser) {
    log("Deep-fetching pages in Chrome");
    browserUrls.push(
      ...(await deepFetchInBrowser({
        origin: discovered.origin,
        paths: discovered.pages.map((page) => page.path),
        warnings,
      })),
    );
  }

  const extraModuleUrls = browserUrls.filter((url) => url.includes("/sites/") && url.endsWith(".mjs"));
  if (extraModuleUrls.length) {
    const extra = await downloadModuleGraph(extraModuleUrls);
    warnings.push(...extra.warnings);
    const known = new Set(graph.modules.map((mod) => mod.url));
    for (const mod of extra.modules) {
      if (!known.has(mod.url)) graph.modules.push(mod);
    }
  }

  let searchIndexBody = "";
  const searchIndexUrl = extractSearchIndex(discovered.homeHtml);
  if (searchIndexUrl) {
    try {
      const search = await fetchUrl(searchIndexUrl);
      if (search.status < 400) searchIndexBody = search.text;
    } catch (error) {
      warnings.push(`Search index failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  const texts = [
    ...discovered.pages.flatMap((page) => [
      page.html,
      page.record.mainHtml,
      page.record.handover,
      ...page.record.styles.map((style) => style.css),
    ]),
    ...graph.modules.map((mod) => mod.source),
    searchIndexBody,
    ...browserUrls,
  ];

  log("Downloading CMS modules and assets");
  const cdnFiles = await downloadCdnTree(collectCdnUrls(texts), warnings);
  log(`  saved ${cdnFiles.length} CMS files`);
  const assetUrls = collectAssetUrls(texts, discovered.origin);
  const assets = await downloadAssets(assetUrls, warnings);
  log(`  saved ${assets.length} assets`);

  const scriptMainFile =
    graph.modules.find((mod) => mod.url === discovered.scriptMain)?.fileName ??
    new URL(discovered.scriptMain).pathname.split("/").pop() ??
    "script_main.mjs";

  const rewrite = buildRewriter({
    origin: discovered.origin,
    assets,
    modules: graph.modules,
    scriptMainFile,
  });

  const rewrittenModules = rewriteModules(graph.modules, rewrite).map((mod) => ({
    ...mod,
    source: absolutizeCdnBases(mod.source),
  }));
  const rewrittenPages = discovered.pages.map((page) => rewritePage(page.record, rewrite));
  const htmlPages = discovered.pages.map((page) => ({
    path: page.path,
    html: rewrite(
      page.html
        .replace(/<script[^>]*src="https:\/\/events\.framer\.com\/[^"]*"[^>]*>\s*<\/script>/gi, "")
        .replace(/<link[^>]*href="https:\/\/framer\.com\/edit\/init\.mjs"[^>]*>/gi, ""),
    ),
  }));
  const design = collectDesign(rewrittenPages);

  const files: { relative: string; body: Buffer | string }[] = [
    ...assets.map((asset) => ({ relative: asset.file, body: asset.body })),
    ...rewrittenModules.map((mod) => ({
      relative: `framer/modules/${mod.fileName}`,
      body: mod.source,
    })),
    ...cdnFiles.map((file) => ({
      relative: file.relative,
      body: /\.(m?js)$/i.test(file.relative)
        ? absolutizeCdnBases(rewrite(file.body.toString("utf8")))
        : /\.(json|css|svg|txt)$/i.test(file.relative)
          ? rewrite(file.body.toString("utf8"))
          : file.body,
    })),
  ];

  let searchIndex = "";
  if (searchIndexBody) {
    searchIndex = "/framer/search-index.json";
    files.push({ relative: "framer/search-index.json", body: rewrite(searchIndexBody) });
  }

  const capture: SiteCapture = {
    sourceUrl: startUrl.href,
    origin: discovered.origin,
    siteId: discovered.siteId,
    scriptMain: `/framer/modules/${scriptMainFile}`,
    searchIndex,
    moduleBase: new URL(".", discovered.scriptMain).href,
    pages: rewrittenPages,
    routes: discovered.routePatterns,
    pageTransitions,
    fonts: design.fonts,
    tokens: design.tokens,
    textStyles: design.textStyles,
    animations: design.animations,
    assets: assets.map((asset) => ({ url: asset.url, file: asset.file, bytes: asset.bytes })),
    modules: rewrittenModules.map((mod) => mod.fileName),
    warnings,
  };

  await rm(options.outDir, { recursive: true, force: true });
  await mkdir(options.outDir, { recursive: true });
  log(`Writing Next.js project to ${options.outDir}`);
  await generateNextProject({
    outDir: options.outDir,
    capture,
    pages: rewrittenPages,
    htmlPages,
    files,
  });

  log(`Done. ${rewrittenPages.length} pages, ${assets.length} assets, ${rewrittenModules.length} modules.`);
  if (warnings.length) {
    log(`${warnings.length} warnings. See CONVERSION.md.`);
  }
  return capture;
}
