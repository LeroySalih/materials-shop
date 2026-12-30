/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ isSsrBuild }) => ({
  // `npm run api` runs the API (server/) on :3000 for local development.
  // The build's time (UTC, DD-MM-YYYY HH:MM like every date in the UI), shown in the footer so anyone
  // can tell which version their browser runs.
  define: { __BUILD__: JSON.stringify(new Date().toISOString().replace(/^(\d{4})-(\d\d)-(\d\d)T(\d\d:\d\d).*/, "$3-$2-$1 $4")) },
  server: { proxy: { "/api": "http://localhost:3000" } },
  plugins: [
    react(),
    // The prerender build (scripts/prerender.mjs) needs no service worker.
    !isSsrBuild &&
      VitePWA({
        registerType: "autoUpdate",
        includeAssets: ["icon.svg", "apple-touch-icon.png"],
        manifest: {
          name: "The Materials Shop",
          short_name: "Materials Shop",
          description: "GCSE Design and Technology materials game: pick the right material and say why.",
          lang: "en-GB",
          theme_color: "#2f6f73",
          background_color: "#f6efe2",
          display: "standalone",
          start_url: "/",
          icons: [
            { src: "pwa-192.png", sizes: "192x192", type: "image/png" },
            { src: "pwa-512.png", sizes: "512x512", type: "image/png" },
            { src: "maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
          ],
        },
        // /api/ is never the app shell: sign-in (/api/auth/login, /api/auth/callback, and /auth/… in the UK) must reach the server.
        workbox: { globPatterns: ["**/*.{js,css,html,svg,png}"], navigateFallback: "/index.html", navigateFallbackDenylist: [/^\/api\//, /^\/auth\//] },
      }),
  ],
  test: { include: ["src/**/*.test.ts", "tests/**/*.test.ts"], exclude: ["tests/e2e/**"] },
}));
