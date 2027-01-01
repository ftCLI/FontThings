import { defineConfig } from "vite"
import react from "@vitejs/plugin-react"
import tailwindcss from "@tailwindcss/vite"
import path from "node:path"

export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  build: {
    outDir: "../src/font_things/web",
    emptyOutDir: true,
    // FontThings and OTF Stemhist, each the page of a window.
    rollupOptions: { input: ["index.html", "stemhist.html"].map((page) => path.resolve(import.meta.dirname, page)) },
  },
  server: { proxy: { "/api": "http://127.0.0.1:8765", "/stemhist/": "http://127.0.0.1:8765" } },
})
