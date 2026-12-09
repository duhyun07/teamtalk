/// <reference lib="webworker" />
// WebLLM 엔진을 Web Worker 에서 실행해 UI 블로킹을 막는다.
// 확인: @mlc-ai/web-llm 0.2.89 lib/web_worker.d.ts — WebWorkerMLCEngineHandler.onmessage(event)
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
