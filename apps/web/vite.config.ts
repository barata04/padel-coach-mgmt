import { fileURLToPath, URL } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

// The API is served on the app's own origin under /api (ADR-025): Vite proxies it here, Caddy in
// production. API_ORIGIN overrides where it runs (e2e uses its own port).
const apiProxy = { "/api": { target: process.env.API_ORIGIN ?? "http://localhost:3000" } };

export default defineConfig({
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  plugins: [
    // Must come before the React plugin.
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "prompt",
      // Never answer an API request from the service worker (ADR-025).
      workbox: {
        navigateFallbackDenylist: [/^\/api\//],
        // Fonts too, so the first offline match looks right (S3c D6).
        globPatterns: ["**/*.{js,css,html,woff2}"],
      },
      includeAssets: ["favicon.svg", "apple-touch-icon-180x180.png"],
      manifest: {
        name: "Padel Coach Mgmt",
        short_name: "Padel Coach Mgmt",
        description: "Padel match manager, live scorer and analytics",
        lang: "pt",
        theme_color: "#0a0a0a",
        background_color: "#0a0a0a",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        icons: [
          { src: "pwa-64x64.png", sizes: "64x64", type: "image/png" },
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          {
            src: "maskable-icon-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
    }),
  ],
});
