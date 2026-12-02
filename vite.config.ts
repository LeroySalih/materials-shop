/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  // `npm run flags` runs the flags service on :3000 for local development.
  server: { proxy: { "/api": "http://localhost:3000" } },
  plugins: [
    react(),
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
      workbox: { globPatterns: ["**/*.{js,css,html,svg,png}"], navigateFallback: "/index.html" },
    }),
  ],
  test: { include: ["src/**/*.test.ts", "tests/**/*.test.ts"], exclude: ["tests/e2e/**"] },
});
