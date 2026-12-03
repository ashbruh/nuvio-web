import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { fileURLToPath, URL } from "node:url";
import pkg from "./package.json" with { type: "json" };

// Development twin of the container's /relay/ routes (docker/nginx.conf.template).
const relay = (target: string, prefix: string, extraQuery = "") => ({
  target,
  changeOrigin: true,
  rewrite: (path: string) => {
    const rewritten = path.replace(new RegExp(`^/relay/[^/]+`), prefix);
    return extraQuery ? `${rewritten}${rewritten.includes("?") ? "&" : "?"}${extraQuery}` : rewritten;
  },
  configure: (proxy: { on: (event: "proxyReq", fn: (req: { removeHeader: (name: string) => void }) => void) => void }) =>
    proxy.on("proxyReq", (req) => ["origin", "referer", "cookie"].forEach((h) => req.removeHeader(h)))
});

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(process.env.APP_VERSION || pkg.version) },
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: ["icons/*.svg", "icons/*.png"],
      manifest: {
        name: "Nuvio Web",
        short_name: "Nuvio",
        description: "Stream from your Nuvio addons, synced across every device.",
        theme_color: "#0b0b10",
        background_color: "#0b0b10",
        display: "standalone",
        orientation: "any",
        start_url: "/",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" }
        ]
      },
      workbox: {
        navigateFallback: "/index.html",
        // env.js is generated at container start; never serve it from cache.
        globIgnores: ["**/env.js"],
        navigateFallbackDenylist: [/^\/env\.js$/, /^\/healthz$/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname === "/env.js",
            handler: "NetworkFirst",
            options: { cacheName: "runtime-env" }
          },
          {
            urlPattern: ({ request }) => request.destination === "image",
            handler: "CacheFirst",
            options: {
              cacheName: "artwork",
              expiration: { maxEntries: 600, maxAgeSeconds: 60 * 60 * 24 * 14 }
            }
          }
        ]
      }
    })
  ],
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ },
            { name: "supabase", test: /node_modules[\\/]@supabase[\\/]/ },
            { name: "vendor", test: /node_modules[\\/](@tanstack|zustand|lucide-react|clsx)[\\/]/ }
          ]
        }
      }
    }
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      "/relay/realdebrid": relay("https://api.real-debrid.com", "/rest/1.0"),
      "/relay/torbox": relay("https://api.torbox.app", ""),
      "/relay/premiumize": relay("https://www.premiumize.me", ""),
      "/relay/mdblist": relay("https://api.mdblist.com", "", `apikey=${process.env.MDBLIST_API_KEY ?? ""}`)
    }
  }
});
