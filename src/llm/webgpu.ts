export interface GpuSupport {
  supported: boolean;
  reason?: string;
  shaderF16?: boolean;
  /** 어댑터 정보 (예: "nvidia · ampere") */
  adapterName?: string;
  /** 내장 GPU로 보이는지 (노트북에서 외장 GPU 대신 잡힌 경우 느릴 수 있음) */
  likelyIntegrated?: boolean;
}

interface AdapterLike {
  features: Set<string>;
  info?: { vendor?: string; architecture?: string; description?: string; device?: string };
}

/**
 * navigator.gpu 로 WebGPU 지원 여부 확인.
 * WebLLM 과 같은 powerPreference("high-performance")로 요청한다
 * (확인: @mlc-ai/web-llm 0.2.89 lib/index.js detectGPUDevice 기본값).
 */
export async function checkWebGPU(): Promise<GpuSupport> {
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter(o?: { powerPreference?: string }): Promise<AdapterLike | null> };
  };
  if (!nav.gpu) return { supported: false, reason: "이 브라우저는 WebGPU를 지원하지 않습니다." };
  try {
    const adapter = await nav.gpu.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return { supported: false, reason: "사용 가능한 GPU 어댑터를 찾지 못했습니다." };
    const info = adapter.info ?? {};
    const vendor = (info.vendor ?? "").toLowerCase();
    const name = [info.vendor, info.architecture, info.description].filter(Boolean).join(" · ");
    return {
      supported: true,
      shaderF16: adapter.features.has("shader-f16"),
      adapterName: name || undefined,
      likelyIntegrated: vendor === "intel" || /intel|uhd|iris/i.test(info.description ?? ""),
    };
  } catch (e) {
    return { supported: false, reason: "WebGPU 초기화 실패: " + String(e) };
  }
}
