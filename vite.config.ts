import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Tauri sets this env var to enable HMR over the Tauri dev server host
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  // Tauri needs a fixed port to connect the webview to the dev server
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // Avoid re-triggering Vite on Rust source changes
      ignored: ["**/src-tauri/**"],
    },
  },
});
