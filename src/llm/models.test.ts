import { prebuiltAppConfig } from "@mlc-ai/web-llm";
import { describe, expect, it } from "vitest";
import { DEFAULT_MODEL, MODEL_OPTIONS } from "./models";

describe("모델 목록이 설치된 WebLLM 과 일치", () => {
  for (const m of MODEL_OPTIONS) {
    it(m.id, () => {
      const rec = prebuiltAppConfig.model_list.find((r) => r.model_id === m.id);
      expect(rec, `${m.id} 가 prebuiltAppConfig 에 없음`).toBeDefined();
      expect(rec!.vram_required_MB).toBe(m.vramMB);
      expect(rec!.overrides?.context_window_size).toBe(m.contextWindow);
    });
  }
  it("기본 모델은 Qwen3 1.7B", () => {
    expect(DEFAULT_MODEL).toMatch(/^Qwen3-1\.7B/);
  });
});
