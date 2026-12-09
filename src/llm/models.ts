/**
 * 모델 후보. 메인 번들에 WebLLM 전체가 들어가지 않도록 메타데이터를 정적으로 둔다.
 * 확인: @mlc-ai/web-llm 0.2.89 prebuiltAppConfig.model_list 의 값과 일치하는지
 *       src/llm/models.test.ts 가 검사한다 (패키지 업데이트 시 테스트가 깨지면 갱신).
 */
export interface ModelOption {
  id: string;
  label: string;
  vramMB: number;
  contextWindow: number;
}

export const MODEL_OPTIONS: ModelOption[] = [
  { id: "Qwen3-1.7B-q4f16_1-MLC", label: "Qwen3 1.7B (기본)", vramMB: 2036.66, contextWindow: 4096 },
  { id: "Qwen3-4B-q4f16_1-MLC", label: "Qwen3 4B (더 정확, 느림)", vramMB: 3431.59, contextWindow: 4096 },
  { id: "Qwen3-0.6B-q4f16_1-MLC", label: "Qwen3 0.6B (가벼움, 정확도 낮음)", vramMB: 1403.34, contextWindow: 4096 },
  { id: "Qwen3-1.7B-q4f32_1-MLC", label: "Qwen3 1.7B f32 (shader-f16 미지원 GPU용)", vramMB: 2635.44, contextWindow: 4096 },
];

export const DEFAULT_MODEL = "Qwen3-1.7B-q4f16_1-MLC";

export function availableModels(): (ModelOption & { label: string })[] {
  return MODEL_OPTIONS.map((m) => ({ ...m, label: `${m.label} · VRAM 약 ${(m.vramMB / 1024).toFixed(1)}GB` }));
}
