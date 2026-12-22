#!/usr/bin/env node
import path from "node:path";
import { convertSite } from "./convert.ts";
import { discoverPages } from "./discover.ts";
import { normalizeInputUrl } from "./urls.ts";

function printHelp() {
  console.log(`framer-to-next

Convert a published Framer site into a Next.js project.

Usage:
  npm run convert -- <framer-url> [--out <dir>] [--max-pages <n>] [--no-browser]
  npm run inspect -- <framer-url>

Examples:
  npm run convert -- https://your-template.framer.website --out ./converted/my-site
  npm run inspect -- https://your-template.framer.website

Options:
  --out <dir>         Output folder. Defaults to ./converted/<hostname>
  --max-pages <n>     Maximum pages to fetch. Defaults to 200
  --no-browser        Skip the Chrome deep-fetch pass
`);
}

function readFlag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  if (index === -1) return undefined;
  return args[index + 1];
}

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];
  if (!command || command === "-h" || command === "--help") {
    printHelp();
    return;
  }

  const url = args.find((arg, index) => index > 0 && !arg.startsWith("--") && args[index - 1] !== "--out" && args[index - 1] !== "--max-pages");
  if (!url) {
    printHelp();
    process.exitCode = 1;
    return;
  }

  if (command === "inspect") {
    const startUrl = normalizeInputUrl(url);
    const discovered = await discoverPages({ startUrl, maxPages: 200 });
    console.log(`Origin: ${discovered.origin}`);
    console.log(`Site id: ${discovered.siteId || "unknown"}`);
    console.log(`Pages: ${discovered.pages.length}`);
    for (const page of discovered.pages) console.log(`  ${page.path}`);
    if (discovered.routePatterns.length) {
      console.log("Framer routes:");
      for (const route of discovered.routePatterns) console.log(`  ${route}`);
    }
    return;
  }

  if (command !== "convert") {
    printHelp();
    process.exitCode = 1;
    return;
  }

  const host = normalizeInputUrl(url).hostname.replace(/[^a-zA-Z0-9.-]+/g, "-");
  const outDir = path.resolve(readFlag(args, "--out") ?? path.join("converted", host));
  const maxPages = Number(readFlag(args, "--max-pages") ?? "200");
  const browser = !args.includes("--no-browser");

  await convertSite({ url, outDir, maxPages, browser });
  console.log("");
  console.log("Next steps:");
  console.log(`  cd ${outDir}`);
  console.log("  npm install");
  console.log("  npm run dev");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
