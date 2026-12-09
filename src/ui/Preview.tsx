import { useMemo, useState, type ReactNode } from "react";
import type { Message } from "../parser";
import { MASK_TOKEN_RE, type Detection, type DetectionType, type MaskResult } from "../masking/mask";
import { Button, Card, DemoBadge, DETECTION_LABEL, DETECTION_STYLE, fmtDateTime } from "./common";

function highlightOriginal(text: string, dets: Detection[]): ReactNode[] {
  const sorted = [...dets].sort((a, b) => a.start - b.start);
  const out: ReactNode[] = [];
  let cur = 0;
  for (const d of sorted) {
    if (d.start < cur) continue;
    out.push(text.slice(cur, d.start));
    out.push(
      <mark
        key={d.id}
        className={`rounded px-0.5 ${d.status === "candidate" ? "border border-dashed border-violet-400 bg-violet-50 text-violet-800" : DETECTION_STYLE[d.type]}`}
        title={d.status === "candidate" ? "확인 필요: 다른 사람 이름 후보 (아직 가리지 않음)" : `${DETECTION_LABEL[d.type]} → ${d.replacement}`}
      >
        {text.slice(d.start, d.end)}
      </mark>,
    );
    cur = d.end;
  }
  out.push(text.slice(cur));
  return out;
}

function tokenType(tok: string): DetectionType {
  if (tok.startsWith("[팀원")) return "name";
  if (tok.startsWith("[인물")) return "other_name";
  if (tok.startsWith("[전화")) return "phone";
  if (tok.startsWith("[이메일")) return "email";
  if (tok.startsWith("[학번")) return "studentId";
  if (tok.startsWith("[계좌")) return "account";
  return "custom";
}

function highlightMasked(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let cur = 0;
  for (const m of text.matchAll(new RegExp(MASK_TOKEN_RE.source, "g"))) {
    out.push(text.slice(cur, m.index));
    out.push(
      <span key={m.index} className={`rounded px-0.5 font-semibold ${DETECTION_STYLE[tokenType(m[0])]}`}>
        {m[0]}
      </span>,
    );
    cur = m.index + m[0].length;
  }
  out.push(text.slice(cur));
  return out;
}

const PAGE = 200;

export function Preview({
  original,
  mask,
  extraNames,
  customWords,
  isDemo,
  gpuOk,
  onToggleCandidate,
  onAddWord,
  onRemoveWord,
  onApprove,
  onBack,
}: {
  original: Message[];
  mask: MaskResult;
  extraNames: string[];
  customWords: string[];
  isDemo: boolean;
  gpuOk: boolean;
  onToggleCandidate: (name: string) => void;
  onAddWord: (w: string) => void;
  onRemoveWord: (w: string) => void;
  onApprove: () => void;
  onBack: () => void;
}) {
  const [limit, setLimit] = useState(PAGE);
  const [word, setWord] = useState("");

  const byMsg = useMemo(() => {
    const m = new Map<string, Detection[]>();
    for (const d of mask.detections) {
      const arr = m.get(d.msgId) ?? [];
      arr.push(d);
      m.set(d.msgId, arr);
    }
    return m;
  }, [mask.detections]);

  const counts = useMemo(() => {
    const c = new Map<DetectionType, number>();
    for (const d of mask.detections) if (d.status === "masked") c.set(d.type, (c.get(d.type) ?? 0) + 1);
    return c;
  }, [mask.detections]);

  const candidates = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of mask.detections) if (d.status === "candidate") c.set(d.original, (c.get(d.original) ?? 0) + 1);
    return [...c.entries()];
  }, [mask.detections]);

  const maskedById = useMemo(() => new Map(mask.maskedMessages.map((m) => [m.id, m])), [mask.maskedMessages]);
  const userMsgs = original.filter((m) => m.type === "user");
  const senderCount = mask.pseudonyms.length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold">가명 처리 결과 & AI 전송 미리보기</h1>
          {isDemo && <DemoBadge />}
        </div>
        <Button variant="ghost" onClick={onBack}>
          이전
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <h2 className="font-bold">가린 항목</h2>
          <ul className="mt-3 flex flex-wrap gap-2 text-sm">
            <li className="rounded-lg bg-mint-50 px-3 py-1.5">
              발신자 {senderCount}명 → [팀원A]~
            </li>
            {[...counts.entries()].map(([t, n]) => (
              <li key={t} className={`rounded-lg px-3 py-1.5 ${DETECTION_STYLE[t]} no-underline`}>
                {DETECTION_LABEL[t]} {n}건
              </li>
            ))}
            {counts.size === 0 && <li className="text-navy-700">본문에서 가린 항목 없음</li>}
          </ul>
          <p className="mt-3 text-xs text-navy-700">
            규칙 기반 탐지이므로 놓치거나 잘못 가린 부분이 있을 수 있습니다. 오른쪽 "AI가 보게 될 내용"을 직접 확인해 주세요.
          </p>
        </Card>
        <Card>
          <h2 className="font-bold">사용자 지정 단어</h2>
          <form
            className="mt-2 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              const w = word.trim();
              if (w.length >= 2) {
                onAddWord(w);
                setWord("");
              }
            }}
          >
            <input
              value={word}
              onChange={(e) => setWord(e.target.value)}
              placeholder="예: 동아리 이름, 건물명"
              className="min-w-0 flex-1 rounded-lg border border-navy-100 px-3 py-1.5 text-sm"
              aria-label="가릴 단어"
            />
            <Button type="submit" variant="ghost">
              추가
            </Button>
          </form>
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {customWords.map((w) => (
              <li key={w}>
                <button
                  className="rounded-md bg-navy-100 px-2 py-0.5 text-xs"
                  onClick={() => onRemoveWord(w)}
                  title="눌러서 제거"
                >
                  {w} ✕
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {(candidates.length > 0 || extraNames.length > 0) && (
        <Card>
          <h2 className="font-bold">확인 필요: 다른 사람 이름 후보</h2>
          <p className="mt-1 text-sm text-navy-700">
            발신자가 아닌 사람 이름으로 보이는 단어입니다. 자동으로 가리지 않았습니다. 가리려면 눌러 주세요.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {extraNames.map((n) => (
              <button
                key={"x" + n}
                onClick={() => onToggleCandidate(n)}
                className="rounded-lg border border-violet-400 bg-violet-100 px-3 py-1 text-sm text-violet-900"
              >
                ✔ {n} (가림 · 눌러서 해제)
              </button>
            ))}
            {candidates.map(([n, c]) => (
              <button
                key={n}
                onClick={() => onToggleCandidate(n)}
                className="rounded-lg border border-dashed border-violet-400 bg-white px-3 py-1 text-sm text-violet-900"
              >
                {n} · {c}회 → 가리기
              </button>
            ))}
          </div>
        </Card>
      )}

      <Card className="p-0">
        <div className="grid grid-cols-2 border-b border-navy-100 text-sm font-bold">
          <div className="px-4 py-3">원문 (이 기기에만 있음)</div>
          <div className="border-l border-navy-100 bg-mint-50 px-4 py-3">AI가 보게 될 내용</div>
        </div>
        <div className="max-h-[60vh] overflow-y-auto text-sm">
          {userMsgs.slice(0, limit).map((m) => {
            const mm = maskedById.get(m.id);
            return (
              <div key={m.id} className="grid grid-cols-2 border-b border-navy-50">
                <div className="whitespace-pre-wrap px-4 py-2">
                  <span className="mr-2 text-xs text-navy-700">
                    {fmtDateTime(m.timestamp)} · {m.sender}
                  </span>
                  {highlightOriginal(m.text, byMsg.get(m.id) ?? [])}
                </div>
                <div className="whitespace-pre-wrap border-l border-navy-100 bg-mint-50/40 px-4 py-2">
                  <span className="mr-2 text-xs text-navy-700">
                    {m.id} · {mm?.sender}
                  </span>
                  {highlightMasked(mm?.text ?? "")}
                </div>
              </div>
            );
          })}
        </div>
        {userMsgs.length > limit && (
          <div className="p-3 text-center">
            <Button variant="ghost" onClick={() => setLimit((l) => l + PAGE)}>
              더 보기 ({userMsgs.length - limit}개 남음)
            </Button>
          </div>
        )}
      </Card>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-navy-700">
          오른쪽 내용만 이 브라우저 안의 AI 모델에 입력됩니다. 서버로 전송되는 대화 내용은 없습니다.
        </p>
        <Button variant="secondary" onClick={onApprove} disabled={!gpuOk}>
          이 내용으로 분석하기
        </Button>
      </Card>
      {!gpuOk && (
        <p className="text-right text-sm text-red-700">WebGPU를 사용할 수 없어 AI 분석을 실행할 수 없습니다. PC의 최신 Chrome/Edge를 사용해 주세요.</p>
      )}
    </div>
  );
}
