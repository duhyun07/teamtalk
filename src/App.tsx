import { useEffect, useMemo, useState } from "react";
import { filterByRange, parseKakaoTxt, participantsOf, type ParseResult } from "./parser";
import { maskMessages } from "./masking/mask";
import { checkWebGPU, type GpuSupport } from "./llm/webgpu";
import { DEFAULT_MODEL } from "./llm/models";
import type { ExtractOutput } from "./llm/extract";
import type { AnalysisResult } from "./domain/types";
import { DEMOS } from "./fixtures";
import { Start } from "./ui/Start";
import { Upload } from "./ui/Upload";
import { Preview } from "./ui/Preview";
import { Analyze } from "./ui/Analyze";
import { Dashboard } from "./ui/Dashboard";

type Step = "start" | "upload" | "preview" | "analyze" | "dashboard";

/**
 * 모든 상태는 React 메모리에만 있다. 원문·대응표는 localStorage/IndexedDB/쿠키에 저장하지 않는다.
 */
export default function App() {
  const [step, setStep] = useState<Step>("start");
  const [gpu, setGpu] = useState<GpuSupport | null>(null);
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [isDemo, setIsDemo] = useState(false);
  const [range, setRange] = useState<{ start?: Date; end?: Date }>({});
  const [extraNames, setExtraNames] = useState<string[]>([]);
  const [customWords, setCustomWords] = useState<string[]>([]);
  const [modelId, setModelId] = useState(DEFAULT_MODEL);
  const [extract, setExtract] = useState<ExtractOutput | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [usedModel, setUsedModel] = useState(DEFAULT_MODEL);

  useEffect(() => {
    void checkWebGPU().then(setGpu);
  }, []);

  const messages = useMemo(
    () => (parsed ? filterByRange(parsed.messages, range.start, range.end) : []),
    [parsed, range],
  );
  const senders = useMemo(() => participantsOf(messages), [messages]);
  const mask = useMemo(
    () => maskMessages(messages, senders, { extraNames, customWords }),
    [messages, senders, extraNames, customWords],
  );
  const messageMap = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);

  function resetAll() {
    setParsed(null);
    setIsDemo(false);
    setRange({});
    setExtraNames([]);
    setCustomWords([]);
    setExtract(null);
    setResult(null);
    setStep("start");
  }

  return (
    <div className="min-h-screen">
      <header className="border-b border-navy-100 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <button onClick={() => setStep("start")} className="flex items-center gap-2 font-bold text-navy-900">
            <span className="inline-block h-6 w-6 rounded-md bg-mint-500" aria-hidden />
            팀톡
          </button>
          <nav className="flex items-center gap-3 text-xs text-navy-700">
            <span>대화 원문은 이 기기 밖으로 나가지 않습니다</span>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-6 py-8">
        {step === "start" && (
          <Start
            gpu={gpu}
            onUpload={() => {
              resetAll();
              setStep("upload");
            }}
            onDemo={(id) => {
              resetAll();
              const d = DEMOS.find((x) => x.id === id)!;
              setParsed(parseKakaoTxt(d.content));
              setIsDemo(true);
              setStep("upload");
            }}
          />
        )}
        {step === "upload" && (
          <Upload
            parsed={parsed}
            isDemo={isDemo}
            onParsed={(r) => {
              setParsed(r);
              setExtraNames([]);
              setCustomWords([]);
            }}
            onNext={(start, end) => {
              setRange({ start, end });
              setStep("preview");
            }}
            onBack={resetAll}
          />
        )}
        {step === "preview" && (
          <Preview
            original={messages}
            mask={mask}
            extraNames={extraNames}
            customWords={customWords}
            isDemo={isDemo}
            gpuOk={!!gpu?.supported}
            onToggleCandidate={(n) =>
              setExtraNames((xs) => (xs.includes(n) ? xs.filter((x) => x !== n) : [...xs, n]))
            }
            onAddWord={(w) => setCustomWords((ws) => (ws.includes(w) ? ws : [...ws, w]))}
            onRemoveWord={(w) => setCustomWords((ws) => ws.filter((x) => x !== w))}
            onApprove={() => setStep("analyze")}
            onBack={() => setStep("upload")}
          />
        )}
        {step === "analyze" && (
          <Analyze
            maskedMessages={mask.maskedMessages}
            pseudonyms={mask.pseudonyms}
            modelId={modelId}
            onModelChange={setModelId}
            onDone={(out, used) => {
              setExtract(out);
              setResult(out.result);
              setUsedModel(used);
              setStep("dashboard");
            }}
            onCancel={() => setStep("preview")}
          />
        )}
        {step === "dashboard" && result && extract && (
          <Dashboard
            result={result}
            messages={messageMap}
            reverse={mask.reverse}
            pseudonyms={mask.pseudonyms}
            isDemo={isDemo}
            modelId={usedModel}
          />
        )}
      </main>
    </div>
  );
}
