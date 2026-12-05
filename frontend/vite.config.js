import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  // In development the app calls /api/… on its own origin and Vite forwards it to the backend.
  // The session cookie is then first-party, and a phone on the same Wi-Fi (npm run dev:lan)
  // only needs to reach this one server.
  const proxy = {
    "/api": {
      target: env.BACKEND_PROXY_TARGET || "http://localhost:5000",
      rewrite: (path) => path.replace(/^\/api/, ""),
    },
  };
  return {
    plugins: [react()],
    // Port 3000: the backend's FRONTEND_LINK (OAuth redirects) and the Maps key's allowed
    // referrers expect it.
    server: { port: 3000, strictPort: true, proxy },
    preview: { port: 3000, strictPort: true, proxy },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.js"],
    },
  };
});
