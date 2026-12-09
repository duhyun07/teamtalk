import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  worker: { format: "es" },
  // WebLLM 엔진·워커는 원래 수 MB (모델 런타임 포함). 분석 승인 후에만 지연 로드됨
  build: { chunkSizeWarningLimit: 7000 },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
