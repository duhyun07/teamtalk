export interface GpuSupport {
  supported: boolean;
  reason?: string;
  shaderF16?: boolean;
}

/** navigator.gpu 로 WebGPU 지원 여부 확인 */
export async function checkWebGPU(): Promise<GpuSupport> {
  const nav = navigator as Navigator & { gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> } };
  if (!nav.gpu) return { supported: false, reason: "이 브라우저는 WebGPU를 지원하지 않습니다." };
  try {
    const adapter = await nav.gpu.requestAdapter();
    if (!adapter) return { supported: false, reason: "사용 가능한 GPU 어댑터를 찾지 못했습니다." };
    return { supported: true, shaderF16: adapter.features.has("shader-f16") };
  } catch (e) {
    return { supported: false, reason: "WebGPU 초기화 실패: " + String(e) };
  }
}
