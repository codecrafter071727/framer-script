# Framer to Next.js

Give this tool a published Framer link. It deep-fetches the live site and writes a Next.js project with the pages, text styles, fonts, assets, appear animations, and page transitions.

Use it only on sites you own or have permission to copy.

## Run a conversion

```bash
npm install
npm run convert -- https://your-template.framer.website --out ./converted/my-site
```

Then start the generated site:

```bash
cd converted/my-site
npm install
npm run dev
```

`inspect` lists the pages the converter can see, without writing a project:

```bash
npm run inspect -- https://your-template.framer.website
```

## What it fetches

- Every page from the sitemap, Framer search index, published routes, and internal links
- Inline CSS, including breakpoint rules, color tokens, and text style presets
- `@font-face` files, images, `srcset` variants, icons, and other media
- Appear-animation JSON, spring and tween settings, and page enter/exit transitions
- The published Framer modules, rewritten to load from the Next.js project so menus, hovers, CMS pages, and transitions keep working
- A Chrome pass that scrolls each page at desktop, tablet, and phone widths and collects late-loaded files

## Output

The generated folder is a Next.js app:

- one route per captured path, including CMS pages
- the original page HTML, served by Next.js so Framer hydration, text effects, and transitions still run
- local assets in `public/assets`
- CMS chunks in `public/cdn`
- design tokens, text styles, and animation data in `design/`
- `CONVERSION.md` with the capture summary and any warnings

## Options

| Flag | Meaning |
| --- | --- |
| `--out <dir>` | Where to write the Next.js project |
| `--max-pages <n>` | Cap on fetched pages. Default `200` |
| `--no-browser` | Skip Chrome and use HTML plus module crawling only |

Chrome or Chromium must be installed for the deep-fetch pass. Set `CHROME_PATH` if the browser is not in a standard location.

## Limits

The published Framer site is compiled output. This converter keeps that published behavior running inside Next.js and also extracts the readable design data. Framer analytics are removed. Form posts still go through the published runtime until you replace them. A Framer editor project file is not recreated.
