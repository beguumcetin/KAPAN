import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
  server: {
    port: 5173,
    proxy: {
      // Sonda "/" şart: "/api" anahtarı "/api-docs" sayfasını da backend'e yolluyordu.
      "/api/": { target: "http://localhost:8000", changeOrigin: true },
      // /health API öneki altında değil; rozet bunu okuyor.
      "/health": { target: "http://localhost:8000", changeOrigin: true },
      "/ws": { target: "ws://localhost:8000", ws: true },
    },
  },
});
