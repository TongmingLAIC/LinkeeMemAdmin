import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 生产环境由管理平台在 /console/ 下提供，接口在同源的 /api。
// 开发时 Vite 把 /api 转给本机的管理平台（默认 8780）。
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/console/" : "/",
  plugins: [react()],
  server: {
    proxy: {
      "/api": { target: process.env.LINKEE_ADMIN_URL ?? "http://127.0.0.1:8780", changeOrigin: true },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: { antd: ["antd"], react: ["react", "react-dom", "react-router-dom"] },
      },
    },
  },
}));
