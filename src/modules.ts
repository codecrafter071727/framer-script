import { fetchUrl, log, mapPool } from "./http.ts";
import { extractUrls, isFramerModuleUrl } from "./urls.ts";

const RELATIVE_MODULE_RE = /["'`](\.\/[^"'`]+\.mjs)["'`]/g;

export type DownloadedModule = {
  url: string;
  fileName: string;
  source: string;
};

function fileNameFromUrl(urlString: string): string {
  const url = new URL(urlString);
  const base = url.pathname.split("/").filter(Boolean).pop() || "module.mjs";
  if (url.hostname === "framer.com") {
    return `ext-${base.replace(/[^a-zA-Z0-9._-]+/g, "-")}`;
  }
  return base;
}

export async function downloadModuleGraph(seeds: string[]): Promise<{
  modules: DownloadedModule[];
  warnings: string[];
}> {
  const warnings: string[] = [];
  const queue = [...new Set(seeds.filter((url) => url && !url.includes("framer.com/edit/")))];
  const seen = new Set<string>();
  const modules: DownloadedModule[] = [];

  while (queue.length) {
    const batch = queue.splice(0, 8).filter((url) => {
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });
    if (!batch.length) continue;

    const downloaded = await mapPool(batch, 6, async (url) => {
      try {
        const response = await fetchUrl(url);
        if (response.status >= 400) {
          warnings.push(`Module ${url} returned HTTP ${response.status}.`);
          return null;
        }
        return { url, source: response.text };
      } catch (error) {
        warnings.push(`Module ${url} failed: ${error instanceof Error ? error.message : String(error)}`);
        return null;
      }
    });

    for (const item of downloaded) {
      if (!item) continue;
      const fileName = fileNameFromUrl(item.url);
      modules.push({ url: item.url, fileName, source: item.source });
      log(`  module ${fileName}`);

      const base = item.url;
      for (const match of item.source.matchAll(RELATIVE_MODULE_RE)) {
        try {
          queue.push(new URL(match[1], base).href);
        } catch {
          // Ignore bad relative specifiers.
        }
      }
      for (const found of extractUrls(item.source)) {
        if (found.includes("framer.com/edit/")) continue;
        if (isFramerModuleUrl(found)) queue.push(found);
      }
    }
  }

  return { modules, warnings };
}

export function rewriteModules(
  modules: DownloadedModule[],
  rewrite: (value: string) => string,
): DownloadedModule[] {
  const byUrl = new Map(modules.map((mod) => [mod.url, mod.fileName]));
  return modules.map((mod) => {
    let source = mod.source.replace(
      /https:\/\/framer\.com\/edit\/init\.mjs/g,
      "data:text/javascript,export function createEditorBar(){return function EditorBar(){return null}}",
    );
    source = rewrite(source);
    for (const [url, fileName] of byUrl) {
      source = source.split(url).join(`./${fileName}`);
    }
    source = source.split("/framer/modules/ext-init.mjs").join(
      "data:text/javascript,export function createEditorBar(){return function EditorBar(){return null}}",
    );
    return { ...mod, source };
  });
}
