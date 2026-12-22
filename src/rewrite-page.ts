import type { PageRecord } from "./types.ts";

export function rewritePage(page: PageRecord, rewrite: (value: string) => string): PageRecord {
  const rewriteRecord = (record: Record<string, string>) =>
    Object.fromEntries(Object.entries(record).map(([key, value]) => [key, rewrite(value)]));

  return {
    ...page,
    canonical: rewrite(page.canonical),
    openGraph: rewriteRecord(page.openGraph),
    twitter: rewriteRecord(page.twitter),
    icons: page.icons.map((icon) => ({ ...icon, href: rewrite(icon.href) })),
    styles: page.styles.map((style) => ({ ...style, css: rewrite(style.css) })),
    mainAttrs: rewriteRecord(page.mainAttrs),
    mainHtml: rewrite(page.mainHtml),
    appear: rewrite(page.appear),
    breakpoints: page.breakpoints,
    handover: rewrite(page.handover),
    bootScripts: page.bootScripts.map((script) => ({ ...script, code: rewrite(script.code) })),
    customHead: rewrite(page.customHead),
    customBodyStart: rewrite(page.customBodyStart),
    customBodyEnd: rewrite(page.customBodyEnd),
  };
}
