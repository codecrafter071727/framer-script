import type { PageRecord } from "./types.ts";

export function extractTokens(css: string): Record<string, string> {
  const tokens: Record<string, string> = {};
  for (const match of css.matchAll(/(--(?:token|framer)-[a-zA-Z0-9_-]+)\s*:\s*([^;]+);/g)) {
    tokens[match[1]] = match[2].trim();
  }
  return tokens;
}

export function extractTextStyles(css: string): { className: string; css: string }[] {
  const styles: { className: string; css: string }[] = [];
  const seen = new Set<string>();
  for (const match of css.matchAll(/\.((?:framer-styles-preset-)[a-zA-Z0-9_-]+)[^{]*\{([^}]*)\}/g)) {
    const className = match[1];
    if (seen.has(className)) continue;
    seen.add(className);
    styles.push({ className, css: match[2].trim() });
  }
  return styles;
}

export function extractFontFaces(css: string): string[] {
  return [...css.matchAll(/@font-face\s*\{[^}]+\}/g)].map((match) => match[0]);
}

export function collectDesign(pages: PageRecord[]) {
  const css = pages.flatMap((page) => page.styles.map((style) => style.css)).join("\n");
  const animations: Record<string, unknown> = {};
  for (const page of pages) {
    try {
      animations[page.path] = JSON.parse(page.appear || "{}");
    } catch {
      animations[page.path] = {};
    }
  }
  return {
    tokens: extractTokens(css),
    textStyles: extractTextStyles(css),
    fonts: extractFontFaces(css),
    animations,
  };
}

export function tokensCss(tokens: Record<string, string>): string {
  const lines = Object.entries(tokens).map(([name, value]) => `  ${name}: ${value};`);
  return `:root {\n${lines.join("\n")}\n}\n`;
}

export function textStylesCss(styles: { className: string; css: string }[]): string {
  return styles.map((style) => `.${style.className} {\n  ${style.css}\n}\n`).join("\n");
}
