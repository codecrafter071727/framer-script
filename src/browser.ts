import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { log } from "./http.ts";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "/usr/local/bin/google-chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((value): value is string => Boolean(value));

export function findChrome(): string | null {
  return CHROME_CANDIDATES.find((candidate) => existsSync(candidate)) ?? null;
}

export async function deepFetchInBrowser(options: {
  origin: string;
  paths: string[];
  warnings: string[];
}): Promise<string[]> {
  const chrome = findChrome();
  if (!chrome) {
    options.warnings.push("Chrome was not found, so the browser deep-fetch was skipped. HTML and module crawling still ran.");
    return [];
  }

  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
  });

  const found = new Set<string>();
  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });
    page.on("response", (response) => {
      const url = response.url();
      if (url.startsWith("http")) found.add(url.split("#")[0]);
    });

    for (const path of options.paths) {
      const url = path === "/" ? `${options.origin}/` : `${options.origin}${path}`;
      log(`  browser ${path}`);
      try {
        await page.goto(url, { waitUntil: "networkidle2", timeout: 45000 });
        // String evaluation avoids tsx/esbuild injecting helpers the page does not have.
        await page.evaluate(`(async () => {
          const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
          const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
          for (let y = 0; y < height; y += 700) {
            window.scrollTo(0, y);
            await delay(80);
          }
          window.scrollTo(0, 0);
        })()`);
        await new Promise((resolve) => setTimeout(resolve, 400));

        for (const width of [810, 390]) {
          await page.setViewport({ width, height: 900 });
          await new Promise((resolve) => setTimeout(resolve, 250));
        }
        await page.setViewport({ width: 1440, height: 900 });
      } catch (error) {
        options.warnings.push(
          `Browser pass failed for ${path}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  } finally {
    await browser.close();
  }

  return [...found];
}
