import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  server: {
    watch: {
      ignored: [
        "**/benchmarks/**",
        "**/.cache/**",
        "**/.venv/**",
        "**/vendor/**",
        "**/public/vendor/**",
        "**/public/models/**",
        "**/public/fonts/**",
        "**/test-results/**",
        "**/fixtures/generated/**",
      ],
    },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/benchmarks/private/**",
        "**/benchmarks/results/private/**",
        "**/.cache/**",
        "**/.venv/**",
        "**/vendor/**",
      ],
    },
  },
  optimizeDeps: {
    noDiscovery: true,
    include: [
      "react",
      "react-dom/client",
      "lucide-react",
      "@radix-ui/react-slot",
      "class-variance-authority",
      "clsx",
      "tailwind-merge",
      "@noble/hashes/sha256",
      "pdfjs-dist",
      "tesseract.js",
      "onnxruntime-web/wasm",
      "@techstark/opencv-js",
      "clipper-lib",
      "diff",
      "dexie",
      "pdf-lib",
      "@pdf-lib/fontkit",
      "exceljs",
    ],
  },
  test: { include: ["src/**/*.test.ts"], environment: "node" },
  build: { chunkSizeWarningLimit: 1200 },
});
