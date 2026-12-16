import { defineConfig } from "vite";

const port = Number(process.env.PORT) || 5173;

// Threaded wasm needs a cross-origin-isolated page. Same-origin assets are unaffected.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  server: { host: "0.0.0.0", port, strictPort: false, headers: isolation },
  preview: { host: "0.0.0.0", port: Number(process.env.PORT) || 4173, headers: isolation },
  build: { target: "es2022", sourcemap: true },
  optimizeDeps: {
    exclude: ["@mediapipe/tasks-vision", "onnxruntime-web"],
  },
});
