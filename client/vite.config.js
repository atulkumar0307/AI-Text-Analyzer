import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The backend (apis/server.js) runs on :5000 and has no CORS headers,
// so all calls go through the Vite dev proxy under /api.
const BACKEND = process.env.BACKEND_URL || "http://localhost:5000";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": {
        target: BACKEND,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
