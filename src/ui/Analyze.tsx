import { useEffect, useRef, useState } from "react";
import type { Message } from "../parser";
import { runExtraction, webllmChat, type ExtractOutput, type ExtractProgress } from "../llm/extract";
import { availableModels } from "../llm/models";
import { Button, Card, ProgressBar } from "./common";

type Phase = "loading" | "extracting" | "error";

export function Analyze({
  maskedMessages,
  pseudonyms,
  modelId,
  onModelChange,
  onDone,
  onCancel,
}: {
  maskedMessages: Message[];
  pseudonyms: string[];
  modelId: string;
  onModelChange: (id: string) => void;
  onDone: (out: ExtractOutput, modelId: string) => void;
  onCancel: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [loadProgress, setLoadProgress] = useState({ value: 0, text: "" });
  const [prog, setProg] = useState<ExtractProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const ac = new AbortController();
    abortRef.current = ac;
    let cancelled = false;
    (async () => {
      try {
        setPhase("loading");
        setError(null);
        // WebLLM 은 분석을 승인한 뒤에만 불러온다 (메인 번들 분리)
        const { loadEngine } = await import("../llm/engine");
        const engine = await loadEngine(modelId, (r) => {
          if (!cancelled) setLoadProgress({ value: r.progress, text: r.text });
        });
        if (cancelled) return;
        setPhase("extracting");
        const out = await runExtraction({
          maskedMessages,
          pseudonyms,
          chat: webllmChat(engine as never),
          onProgress: (p) => !cancelled && setProg(p),
          signal: ac.signal,
        });
        if (!cancelled) onDone(out, modelId);
      } catch (e) {
        if (cancelled) return;
        setPhase("error");
        const msg = String(e instanceof Error ? e.message : e);
        setError(
          /out of memory|device lost|OOM|allocate/i.test(msg)
            ? "GPU 메모리가 부족합니다. 더 작은 모델을 선택하거나 다른 탭을 닫고 다시 시도해 주세요. (" + msg + ")"
            : /fetch|network|Failed to fetch/i.test(msg)
              ? "모델 파일을 내려받지 못했습니다. 인터넷 연결을 확인해 주세요. 첫 실행에만 모델 다운로드가 필요합니다. (" + msg + ")"
              : "분석 중 오류가 발생했습니다: " + msg,
        );
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
    };
  }, [modelId, attempt]);

  const models = availableModels();

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">AI 분석</h1>
      <Card className="space-y-5">
        <div>
          <h2 className="text-sm font-bold">1. 기기 내 AI 모델 준비</h2>
          <p className="mb-2 text-xs text-navy-700">
            {models.find((m) => m.id === modelId)?.label ?? modelId} · 첫 실행은 모델 파일을 내려받아 시간이 걸립니다. 이후에는 브라우저 캐시를 사용합니다.
          </p>
          <ProgressBar
            value={phase === "loading" ? loadProgress.value : 1}
            label={phase === "loading" ? loadProgress.text || "준비 중…" : "준비 완료"}
          />
        </div>
        <div>
          <h2 className="text-sm font-bold">2. 업무 이벤트 추출</h2>
          <p className="mb-2 text-xs text-navy-700">대화를 구간으로 나눠 순서대로 분석합니다. 분석 중 대화 내용은 외부로 전송되지 않습니다.</p>
          <ProgressBar
            value={prog ? (prog.phase === "done" ? 1 : prog.chunk / Math.max(1, prog.total)) : 0}
            label={
              prog
                ? prog.phase === "done"
                  ? `${prog.total}개 구간 완료 · 이벤트 ${prog.events}개`
                  : `${prog.chunk + 1} / ${prog.total} 구간 분석 중 · 생성 ${prog.generated ?? 0}토큰 · ${Math.round((prog.chunkElapsedMs ?? 0) / 1000)}초 · 지금까지 이벤트 ${prog.events}개${prog.phase === "retry" ? ` · 재시도 중 (이유: ${prog.retryReason ?? "알 수 없음"})` : ""}`
                : phase === "extracting"
                  ? "첫 구간 준비 중…"
                  : "대기 중"
            }
          />
        </div>
        {error && (
          <div role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-sm">
            모델:{" "}
            <select
              className="rounded-lg border border-navy-100 px-2 py-1"
              value={modelId}
              onChange={(e) => onModelChange(e.target.value)}
              disabled={phase !== "error"}
            >
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2">
            {phase === "error" && <Button onClick={() => setAttempt((a) => a + 1)}>다시 시도</Button>}
            <Button
              variant="ghost"
              onClick={() => {
                abortRef.current?.abort();
                onCancel();
              }}
            >
              취소
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
