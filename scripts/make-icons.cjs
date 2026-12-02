// Renders public/icon.svg to the PNG icons the web app manifest needs. Run: node scripts/make-icons.cjs
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
(async () => {
  const svg = fs.readFileSync(path.join(__dirname, "../public/icon.svg"), "utf8");
  const b = await chromium.launch();
  for (const [name, size, pad] of [["pwa-192.png", 192, 0], ["pwa-512.png", 512, 0], ["maskable-512.png", 512, 0.12], ["apple-touch-icon.png", 180, 0]]) {
    const p = await b.newPage({ viewport: { width: size, height: size } });
    const inner = Math.round(size * (1 - 2 * pad));
    await p.setContent(`<body style="margin:0;background:#2f6f73;display:grid;place-items:center;height:${size}px">${svg.replace("<svg ", `<svg width="${inner}" height="${inner}" `)}</body>`);
    await p.screenshot({ path: path.join(__dirname, "../public", name), omitBackground: false });
    await p.close();
  }
  await b.close();
})();
