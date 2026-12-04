// Writes the public pages (src/prerender.tsx) as static HTML after `vite build`, with each page's
// title, description, canonical address and Open Graph tags, plus sitemap.xml and robots.txt.
//
//   dist/_pages/index.html, dist/_pages/pricing.html, dist/_pages/pricing/pupils.html, …
//
// nginx (deploy/nginx.conf) serves these for their addresses; every other address still gets the
// app's shell, dist/index.html, which stays as it was (empty #root), so the offline app and its
// service worker are unchanged. SITE_ORIGIN sets the address used in links (default: the live site).
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(import.meta.dirname, "..");
const dist = join(root, "dist");
const origin = (process.env.SITE_ORIGIN || "https://materials.mr-salih.org").replace(/\/+$/, "");
const { STATIC_PAGES, renderPage } = await import(pathToFileURL(join(root, "dist-ssr", "prerender.js")).href);

const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const shell = readFileSync(join(dist, "index.html"), "utf8");
if (!shell.includes('<div id="root"></div>')) throw new Error("dist/index.html has no empty #root");

/** Where a page's file goes, under dist/_pages. */
const fileFor = (path) => (path === "/" ? "index.html" : `${path.slice(1)}.html`);

rmSync(join(dist, "_pages"), { recursive: true, force: true });
for (const p of STATIC_PAGES) {
  const url = origin + p.path;
  const body = renderPage(p);
  if (!/<h1[ >]/.test(body)) throw new Error(`${p.path} rendered without a heading`);
  const head = [
    `<title>${esc(p.title)}</title>`,
    `<meta name="description" content="${esc(p.description)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="The Materials Shop" />`,
    `<meta property="og:title" content="${esc(p.title)}" />`,
    `<meta property="og:description" content="${esc(p.description)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(origin)}/pwa-512.png" />`,
    `<meta property="og:locale" content="en_GB" />`,
    `<meta name="twitter:card" content="summary" />`,
  ].join("\n    ");
  const html = shell
    .replace(/<title>[^<]*<\/title>/, "")
    .replace(/<meta name="description"[^>]*>\s*/, "")
    .replace("</head>", `  ${head}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root" data-prerendered="">${body}</div>`);
  const file = join(dist, "_pages", fileFor(p.path));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
}

const today = new Date().toISOString().slice(0, 10);
writeFileSync(
  join(dist, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${STATIC_PAGES.map(
    (p) => `  <url><loc>${esc(origin + p.path)}</loc><lastmod>${today}</lastmod></url>`,
  ).join("\n")}\n</urlset>\n`,
);
writeFileSync(
  join(dist, "robots.txt"),
  ["User-agent: *", "Allow: /", "Disallow: /api/", "Disallow: /teacher", "Disallow: /game", "Disallow: /reset-password", "", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n"),
);
rmSync(join(root, "dist-ssr"), { recursive: true, force: true });
console.log(`Prerendered ${STATIC_PAGES.length} pages for ${origin}, with sitemap.xml and robots.txt.`);
