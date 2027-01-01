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
    // FontThings, and the pages of OTF Stemhist and Variable fonts when they are started alone.
    rollupOptions: { input: ["index.html", "stemhist.html", "variable.html"].map((page) => path.resolve(import.meta.dirname, page)) },
  },
  server: { proxy: { "/api": "http://127.0.0.1:8765", "/stemhist/": "http://127.0.0.1:8765", "/variable/": "http://127.0.0.1:8765" } },
})
