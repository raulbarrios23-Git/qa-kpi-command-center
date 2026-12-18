import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const root = dirname(fileURLToPath(import.meta.url));

function copyScorecardConfig(): Plugin {
  return {
    name: "copy-scorecard-config",
    closeBundle() {
      const destDir = resolve(root, "docs/config");
      mkdirSync(destDir, { recursive: true });
      copyFileSync(resolve(root, "config/kpis.json"), resolve(destDir, "kpis.json"));
      writeFileSync(resolve(root, "docs/.nojekyll"), "");
    },
  };
}

export default defineConfig({
  root: resolve(root, "src/client"),
  base: "./",
  plugins: [react(), copyScorecardConfig()],
  build: {
    outDir: resolve(root, "docs"),
    emptyOutDir: true,
    assetsDir: "assets",
  },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
});
