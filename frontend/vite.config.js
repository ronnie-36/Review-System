import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Port 3000: the backend's FRONTEND_LINK (CORS, OAuth redirects) and the Maps key's allowed
  // referrers expect it.
  server: { port: 3000, strictPort: true },
  preview: { port: 3000, strictPort: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.js"],
  },
});
