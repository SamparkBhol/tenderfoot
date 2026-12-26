import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
  server: { proxy: { "/api": "https://tenderfoot.sampark-bhol.workers.dev", "/feeds": "https://tenderfoot.sampark-bhol.workers.dev" } }
});
