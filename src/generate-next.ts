import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileSlug } from "./urls.ts";
import { textStylesCss, tokensCss } from "./design.ts";
import type { PageRecord, SiteCapture } from "./types.ts";

const NEXT_VERSION = "16.5.3";
const REACT_VERSION = "19.2.9";

async function write(file: string, contents: string | Buffer) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, contents);
}

function pageFileName(pagePath: string) {
  return `${fileSlug(pagePath)}.json`;
}

export async function generateNextProject(options: {
  outDir: string;
  capture: SiteCapture;
  pages: PageRecord[];
  htmlPages: { path: string; html: string }[];
  files: { relative: string; body: Buffer | string }[];
}) {
  const { outDir, capture, pages, htmlPages } = options;
  await mkdir(outDir, { recursive: true });

  for (const file of options.files) {
    await write(path.join(outDir, "public", file.relative), file.body);
  }

  const registryImports: string[] = [];
  const registryEntries: string[] = [];
  for (const [index, page] of pages.entries()) {
    const file = pageFileName(page.path);
    await write(path.join(outDir, "content", "pages", file), JSON.stringify(page));
    registryImports.push(`import p${index} from "./pages/${file}";`);
    registryEntries.push(`  ${JSON.stringify(page.path)}: p${index} as unknown as PageRecord,`);
  }

  const htmlManifest: Record<string, string> = {};
  for (const page of htmlPages) {
    const file = `${fileSlug(page.path)}.html`;
    htmlManifest[page.path] = file;
    await write(path.join(outDir, "content", "html", file), page.html);
  }
  await write(path.join(outDir, "content", "html-manifest.json"), JSON.stringify(htmlManifest, null, 2));

  const site = {
    sourceUrl: capture.sourceUrl,
    origin: capture.origin,
    siteId: capture.siteId,
    scriptMain: capture.scriptMain,
    lang: pages.find((page) => page.path === "/")?.lang ?? "en",
    dir: pages.find((page) => page.path === "/")?.dir ?? "ltr",
    searchIndex: capture.searchIndex,
  };
  await write(path.join(outDir, "content", "site.json"), JSON.stringify(site, null, 2));

  await write(
    path.join(outDir, "content", "registry.ts"),
    `import type { PageRecord } from "@/lib/page-types";
${registryImports.join("\n")}

export const pages: Record<string, PageRecord> = {
${registryEntries.join("\n")}
};
`,
  );

  await write(path.join(outDir, "design", "tokens.json"), JSON.stringify(capture.tokens, null, 2));
  await write(path.join(outDir, "design", "tokens.css"), tokensCss(capture.tokens));
  await write(path.join(outDir, "design", "text-styles.css"), textStylesCss(capture.textStyles));
  await write(path.join(outDir, "design", "fonts.css"), `${capture.fonts.join("\n\n")}\n`);
  await write(path.join(outDir, "design", "animations.json"), JSON.stringify(capture.animations, null, 2));
  await write(path.join(outDir, "design", "page-transitions.json"), JSON.stringify(capture.pageTransitions, null, 2));
  await write(
    path.join(outDir, "design", "assets.json"),
    JSON.stringify(
      capture.assets.map((asset) => ({ url: asset.url, file: `/${asset.file}`, bytes: asset.bytes })),
      null,
      2,
    ),
  );

  await write(
    path.join(outDir, "package.json"),
    JSON.stringify(
      {
        name: path.basename(outDir).replace(/[^a-zA-Z0-9-_]/g, "-") || "framer-site",
        private: true,
        scripts: {
          dev: "next dev",
          build: "next build",
          start: "next start",
        },
        dependencies: {
          next: NEXT_VERSION,
          react: REACT_VERSION,
          "react-dom": REACT_VERSION,
        },
        devDependencies: {
          "@types/node": "^22.19.0",
          "@types/react": "^19.2.0",
          "@types/react-dom": "^19.2.0",
          typescript: "^5.9.3",
        },
      },
      null,
      2,
    ),
  );

  await write(
    path.join(outDir, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2017",
          lib: ["dom", "dom.iterable", "esnext"],
          allowJs: true,
          skipLibCheck: true,
          strict: true,
          noEmit: true,
          esModuleInterop: true,
          module: "esnext",
          moduleResolution: "bundler",
          resolveJsonModule: true,
          isolatedModules: true,
          jsx: "react-jsx",
          incremental: true,
          plugins: [{ name: "next" }],
          paths: { "@/*": ["./*"] },
        },
        include: ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
        exclude: ["node_modules"],
      },
      null,
      2,
    ),
  );

  await write(
    path.join(outDir, "next-env.d.ts"),
    `/// <reference types="next" />
/// <reference types="next/image-types/global" />
`,
  );

  await write(
    path.join(outDir, "next.config.ts"),
    `import type { NextConfig } from "next";
import site from "./content/site.json";

const nextConfig: NextConfig = {
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Framer-Site-Id", value: site.siteId }],
      },
    ];
  },
};

export default nextConfig;
`,
  );

  await write(
    path.join(outDir, "lib", "page-types.ts"),
    `export type PageRecord = {
  path: string;
  title: string;
  description: string;
  lang: string;
  dir: string;
  htmlAttrs: Record<string, string>;
  bodyAttrs: Record<string, string>;
  canonical: string;
  openGraph: Record<string, string>;
  twitter: Record<string, string>;
  icons: { rel: string; href: string; media?: string }[];
  styles: { attrs: Record<string, string>; css: string }[];
  mainAttrs: Record<string, string>;
  mainHtml: string;
  hasBadge: boolean;
  appear: string;
  breakpoints: string;
  handover: string;
  bootScripts: { attrs: Record<string, string>; code: string }[];
  customHead: string;
  customBodyStart: string;
  customBodyEnd: string;
  routeId: string;
};
`,
  );

  await write(
    path.join(outDir, "lib", "pages.ts"),
    `import { pages } from "@/content/registry";
import type { PageRecord } from "@/lib/page-types";

export function listPaths(): string[] {
  return Object.keys(pages);
}

export function getPage(path: string): PageRecord | undefined {
  return pages[path];
}

export function pathFromSlug(slug?: string[]): string {
  if (!slug || slug.length === 0) return "/";
  return \`/\${slug.join("/")}\`;
}
`,
  );

  await write(
    path.join(outDir, "lib", "render-page.ts"),
    `import site from "@/content/site.json";
import type { PageRecord } from "@/lib/page-types";

function escapeAttr(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;");
}

function attrs(record: Record<string, string>) {
  return Object.entries(record)
    .filter(([key]) => key !== "id")
    .map(([key, value]) => \`\${key}="\${escapeAttr(value)}"\`)
    .join(" ");
}

function safeScript(value: string) {
  return value.replaceAll("</script", "<\\\\/script");
}

export function renderPage(page: PageRecord) {
  const styles = page.styles
    .map((style) => \`<style \${attrs(style.attrs)}>\${style.css}</style>\`)
    .join("\\n");
  const icons = page.icons
    .map((icon) => \`<link rel="\${escapeAttr(icon.rel)}" href="\${escapeAttr(icon.href)}"\${icon.media ? \` media="\${escapeAttr(icon.media)}"\` : ""}>\`)
    .join("\\n");
  const boot = page.bootScripts
    .map((script) => \`<script \${attrs(script.attrs)}>\${safeScript(script.code)}</script>\`)
    .join("\\n");

  return \`<!doctype html>
<html lang="\${escapeAttr(page.lang)}" dir="\${escapeAttr(page.dir)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width">
  <title>\${escapeAttr(page.title)}</title>
  <meta name="description" content="\${escapeAttr(page.description)}">
  \${site.searchIndex ? \`<meta name="framer-search-index" content="\${escapeAttr(site.searchIndex)}">\` : ""}
  \${icons}
  \${styles}
  \${page.customHead}
</head>
<body \${attrs(page.bodyAttrs)}>
  \${page.customBodyStart}
  <div id="main" \${attrs(page.mainAttrs)}>\${page.mainHtml}</div>
  \${page.hasBadge ? '<div id="__framer-badge-container"></div>' : ""}
  <script type="framer/appear" id="__framer__appearAnimationsContent">\${safeScript(page.appear)}</script>
  <script type="framer/appear" id="__framer__breakpoints">\${safeScript(page.breakpoints)}</script>
  \${boot}
  \${page.handover ? \`<script type="framer/handover" id="__framer__handoverData">\${safeScript(page.handover)}</script>\` : ""}
  <script type="module" async data-framer-bundle="main" src="\${escapeAttr(site.scriptMain)}"></script>
  \${page.customBodyEnd}
</body>
</html>\`;
}

export function htmlResponse(page: PageRecord, status = 200) {
  return new Response(renderPage(page), {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "Framer-Site-Id": site.siteId,
    },
  });
}
`,
  );

  await write(
    path.join(outDir, "app", "[[...slug]]", "route.ts"),
    `import { readFile } from "node:fs/promises";
import path from "node:path";
import manifest from "@/content/html-manifest.json";
import site from "@/content/site.json";
import { pathFromSlug } from "@/lib/pages";

type Props = { params: Promise<{ slug?: string[] }> };

async function pageResponse(pagePath: string, status: number) {
  const file = (manifest as Record<string, string>)[pagePath];
  if (!file) return null;
  const html = await readFile(path.join(process.cwd(), "content", "html", file), "utf8");
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "Framer-Site-Id": site.siteId,
    },
  });
}

export async function GET(_request: Request, { params }: Props) {
  const pagePath = pathFromSlug((await params).slug);
  const found = await pageResponse(pagePath, 200);
  if (found) return found;
  const missing = await pageResponse("/404", 404);
  return missing ?? new Response("Page not found", { status: 404 });
}

export async function HEAD(request: Request, context: Props) {
  const response = await GET(request, context);
  return new Response(null, { status: response.status, headers: response.headers });
}
`,
  );

  await write(
    path.join(outDir, "components", "framer-page.tsx"),
    `import site from "@/content/site.json";
import type { PageRecord } from "@/lib/page-types";

function dataAttrs(attrs: Record<string, string>) {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(attrs)) {
    if (key === "id" || key === "children") continue;
    next[key] = value;
  }
  return next;
}

export function FramerPage({ page }: { page: PageRecord }) {
  return (
    <>
      {site.searchIndex ? <meta name="framer-search-index" content={site.searchIndex} /> : null}
      {page.icons.map((icon) => (
        <link key={\`\${icon.rel}-\${icon.href}-\${icon.media ?? ""}\`} rel={icon.rel} href={icon.href} media={icon.media} />
      ))}
      {page.styles.map((style, index) => (
        <style
          key={index}
          {...dataAttrs(style.attrs)}
          dangerouslySetInnerHTML={{ __html: style.css }}
        />
      ))}
      {page.customHead ? <div hidden dangerouslySetInnerHTML={{ __html: page.customHead }} /> : null}
      {page.customBodyStart ? <div dangerouslySetInnerHTML={{ __html: page.customBodyStart }} /> : null}
      <div
        id="main"
        suppressHydrationWarning
        {...dataAttrs(page.mainAttrs)}
        dangerouslySetInnerHTML={{ __html: page.mainHtml }}
      />
      {page.hasBadge ? <div id="__framer-badge-container" /> : null}
      <script
        type="framer/appear"
        id="__framer__appearAnimationsContent"
        dangerouslySetInnerHTML={{ __html: page.appear }}
      />
      <script
        type="framer/appear"
        id="__framer__breakpoints"
        dangerouslySetInnerHTML={{ __html: page.breakpoints }}
      />
      {page.bootScripts.map((script, index) => (
        <script
          key={index}
          {...dataAttrs(script.attrs)}
          dangerouslySetInnerHTML={{ __html: script.code }}
        />
      ))}
      {page.handover ? (
        <script
          type="framer/handover"
          id="__framer__handoverData"
          dangerouslySetInnerHTML={{ __html: page.handover }}
        />
      ) : null}
      <script type="module" async data-framer-bundle="main" src={site.scriptMain} />
      {page.customBodyEnd ? <div dangerouslySetInnerHTML={{ __html: page.customBodyEnd }} /> : null}
    </>
  );
}
`,
  );

  await write(
    path.join(outDir, "app", "globals.css"),
    `html, body {
  margin: 0;
  padding: 0;
}
`,
  );

  await write(
    path.join(outDir, "app", "layout.tsx"),
    `import type { ReactNode } from "react";
import site from "@/content/site.json";
import "./globals.css";

export const metadata = {
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang={site.lang} dir={site.dir} suppressHydrationWarning>
      <body suppressHydrationWarning>{children}</body>
    </html>
  );
}
`,
  );

  await write(
    path.join(outDir, "app", "not-found.tsx"),
    `import { FramerPage } from "@/components/framer-page";
import { getPage } from "@/lib/pages";

export default function NotFound() {
  const page = getPage("/404");
  if (!page) {
    return (
      <main style={{ fontFamily: "sans-serif", padding: 48 }}>
        <h1>Page not found</h1>
        <p>This path was not part of the converted Framer site.</p>
      </main>
    );
  }
  return <FramerPage page={page} />;
}
`,
  );

  await write(
    path.join(outDir, "app", "robots.ts"),
    `import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/" },
    sitemap: "/sitemap.xml",
  };
}
`,
  );

  const sitemapPaths = pages.map((page) => page.path).filter((pagePath) => pagePath !== "/404");
  await write(
    path.join(outDir, "app", "sitemap.ts"),
    `import type { MetadataRoute } from "next";

const paths = ${JSON.stringify(sitemapPaths)};

export default function sitemap(): MetadataRoute.Sitemap {
  const base = process.env.SITE_URL ?? "http://localhost:3000";
  return paths.map((pagePath) => ({
    url: pagePath === "/" ? base : \`\${base}\${pagePath}\`,
  }));
}
`,
  );

  await write(
    path.join(outDir, ".gitignore"),
    `node_modules/
.next/
out/
.env
.env.*
`,
  );

  const warnings = capture.warnings.length
    ? capture.warnings.map((warning) => `- ${warning}`).join("\n")
    : "- None";

  await write(
    path.join(outDir, "CONVERSION.md"),
    `# Conversion report

Source: ${capture.sourceUrl}

- Pages: ${pages.length}
- Routes found in Framer: ${capture.routes.join(", ") || "none"}
- Modules: ${capture.modules.length}
- Assets: ${capture.assets.length}
- Text styles: ${capture.textStyles.length}
- Design tokens: ${Object.keys(capture.tokens).length}
- Font faces: ${capture.fonts.length}

## Where things live

- \`app/\` Next.js routes for every captured path
- \`content/html/\` the published page HTML, rewritten to local assets and modules
- \`content/pages/\` extracted page markup, appear animations, and handover data
- \`public/assets/\` images, fonts, video, and other files
- \`public/framer/modules/\` the published Framer runtime, kept so interactions and transitions still run
- \`design/tokens.css\` color and style tokens
- \`design/text-styles.css\` Framer text style presets
- \`design/animations.json\` appear and scroll-appear animation data
- \`design/page-transitions.json\` page enter and exit transitions

## Warnings

${warnings}

Forms still submit through the published Framer runtime. Point them at your own endpoint before you retire the original Framer project.
`,
  );

  await write(
    path.join(outDir, "README.md"),
    `# Converted Framer site

This Next.js project was generated from ${capture.sourceUrl}.

\`\`\`bash
npm install
npm run dev
\`\`\`

Open the local URL Next prints. Each original path is a route in \`app/\`.

Design tokens, text styles, fonts, and animation data are in \`design/\`. Images and fonts used by the pages are in \`public/assets/\`.

Read \`CONVERSION.md\` for the capture summary.
`,
  );
}
