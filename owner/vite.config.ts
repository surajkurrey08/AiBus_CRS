import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5177,
    strictPort: true,
    proxy: {
      "/api": process.env.VITE_API_TARGET || "http://127.0.0.1:4000",
      "/socket.io": { target: process.env.VITE_API_TARGET || "http://127.0.0.1:4000", ws: true },
    },
  },
});
