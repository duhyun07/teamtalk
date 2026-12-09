import { CreateWebWorkerMLCEngine, deleteModelAllInfoInCache, hasModelInCache, prebuiltAppConfig } from "@mlc-ai/web-llm";
import type { InitProgressReport, WebWorkerMLCEngine } from "@mlc-ai/web-llm";

let worker: Worker | null = null;
let engine: WebWorkerMLCEngine | null = null;
let loadedModel: string | null = null;
let progressListener: ((r: InitProgressReport) => void) | null = null;
let pending: { modelId: string; promise: Promise<WebWorkerMLCEngine> } | null = null;

/**
 * 엔진 로드. 모델 파일은 브라우저 Cache API 에 저장되어 두 번째 실행부터 재사용된다
 * (WebLLM 기본 cacheBackend = "cache", lib/config.d.ts 참고).
 */
export async function loadEngine(modelId: string, onProgress: (r: InitProgressReport) => void): Promise<WebWorkerMLCEngine> {
  progressListener = onProgress;
  if (engine && loadedModel === modelId) return engine;
  if (pending && pending.modelId === modelId) return pending.promise;
  const promise = doLoad(modelId, (r) => progressListener?.(r)).finally(() => {
    pending = null;
  });
  pending = { modelId, promise };
  return promise;
}

async function doLoad(modelId: string, onProgress: (r: InitProgressReport) => void): Promise<WebWorkerMLCEngine> {
  if (engine) {
    await engine.unload();
    engine = null;
  }
  if (!worker) {
    worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  }
  engine = await CreateWebWorkerMLCEngine(worker, modelId, {
    appConfig: prebuiltAppConfig,
    initProgressCallback: onProgress,
  });
  loadedModel = modelId;
  return engine;
}

export function getEngine(): WebWorkerMLCEngine | null {
  return engine;
}

export async function isModelCached(modelId: string): Promise<boolean> {
  try {
    return await hasModelInCache(modelId, prebuiltAppConfig);
  } catch {
    return false;
  }
}

export async function deleteModelCache(modelId: string): Promise<void> {
  if (engine && loadedModel === modelId) {
    await engine.unload();
    engine = null;
    loadedModel = null;
  }
  await deleteModelAllInfoInCache(modelId, prebuiltAppConfig);
}

export function terminateEngine(): void {
  worker?.terminate();
  worker = null;
  engine = null;
  loadedModel = null;
}
