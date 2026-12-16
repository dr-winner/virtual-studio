import { defineConfig } from "vite";

const port = Number(process.env.PORT) || 5173;

export default defineConfig({
  server: { host: "0.0.0.0", port, strictPort: false },
  preview: { host: "0.0.0.0", port: Number(process.env.PORT) || 4173 },
  build: { target: "es2022", sourcemap: true },
  optimizeDeps: {
    exclude: ["@mediapipe/tasks-vision"],
  },
});
