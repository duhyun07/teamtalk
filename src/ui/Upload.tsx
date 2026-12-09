import { useMemo, useRef, useState } from "react";
import { filterByRange, MAX_FILE_BYTES, ParseError, parseKakaoTxt, participantsOf, type ParseResult } from "../parser";
import { toYmd } from "../domain/dates";
import { Button, Card, DemoBadge } from "./common";

/** UTF-8 우선, 실패하면 EUC-KR 로 해석. 확인 필요: 카카오톡 PC 내보내기 기본 인코딩(현재 UTF-8 로 가정) */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("euc-kr").decode(buf);
  }
}

export function Upload({
  parsed,
  isDemo,
  onParsed,
  onNext,
  onBack,
}: {
  parsed: ParseResult | null;
  isDemo: boolean;
  onParsed: (r: ParseResult) => void;
  onNext: (start?: Date, end?: Date) => void;
  onBack: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const bounds = useMemo(() => {
    if (!parsed || parsed.messages.length === 0) return null;
    const first = parsed.messages[0]!.timestamp;
    const last = parsed.messages[parsed.messages.length - 1]!.timestamp;
    return { min: toYmd(first), max: toYmd(last) };
  }, [parsed]);
  const [start, setStart] = useState<string>("");
  const [end, setEnd] = useState<string>("");

  const startDate = start ? new Date(start + "T00:00:00") : undefined;
  const endDate = end ? new Date(end + "T00:00:00") : undefined;
  const filtered = useMemo(
    () => (parsed ? filterByRange(parsed.messages, startDate, endDate) : []),
    [parsed, start, end],
  );
  const userCount = filtered.filter((m) => m.type === "user").length;
  const people = participantsOf(filtered);

  async function handleFile(file: File) {
    setError(null);
    if (file.size > MAX_FILE_BYTES) {
      setError("파일이 너무 큽니다 (5MB 초과). 카카오톡에서 기간을 줄여 다시 내보내 주세요.");
      return;
    }
    if (!/\.txt$/i.test(file.name)) {
      setError("TXT 파일만 올릴 수 있습니다. 카카오톡 PC에서 '대화 내보내기 → 텍스트' 로 저장한 파일을 선택하세요.");
      return;
    }
    setBusy(true);
    try {
      const text = await readText(file);
      const r = parseKakaoTxt(text, file.size);
      setStart("");
      setEnd("");
      onParsed(r);
    } catch (e) {
      setError(e instanceof ParseError ? e.message : "파일을 읽는 중 오류가 발생했습니다: " + String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">대화 파일 올리기</h1>
        <Button variant="ghost" onClick={onBack}>
          처음으로
        </Button>
      </div>

      {!isDemo && (
        <Card>
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const f = e.dataTransfer.files[0];
              if (f) void handleFile(f);
            }}
            className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center ${
              dragging ? "border-mint-500 bg-mint-50" : "border-navy-100"
            }`}
          >
            <p className="font-semibold">카카오톡 대화 내보내기 TXT 파일을 끌어다 놓거나 선택하세요</p>
            <p className="mt-1 text-sm text-navy-700">현재 지원: 카카오톡 PC 버전 · 최대 5MB · 파일은 이 브라우저 밖으로 전송되지 않습니다</p>
            <input
              ref={inputRef}
              type="file"
              accept=".txt,text/plain"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                e.target.value = "";
              }}
            />
            <Button className="mt-4" onClick={() => inputRef.current?.click()} disabled={busy}>
              {busy ? "읽는 중…" : "파일 선택"}
            </Button>
          </div>
          {error && (
            <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}
        </Card>
      )}

      {parsed && bounds && (
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <h2 className="font-bold">파싱 결과</h2>
            {isDemo && <DemoBadge />}
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm md:grid-cols-4">
            <div>
              <dt className="text-navy-700">대화방</dt>
              <dd className="font-semibold">{parsed.roomTitle ?? "(알 수 없음)"}</dd>
            </div>
            <div>
              <dt className="text-navy-700">형식</dt>
              <dd className="font-semibold">{parsed.format}</dd>
            </div>
            <div>
              <dt className="text-navy-700">분석 대상 메시지</dt>
              <dd className="font-semibold">{userCount.toLocaleString()}개</dd>
            </div>
            <div>
              <dt className="text-navy-700">참여자</dt>
              <dd className="font-semibold">{people.length}명</dd>
            </div>
          </dl>
          <p className="text-xs text-navy-700">사진·이모티콘·입퇴장 같은 시스템 메시지는 분석에서 제외됩니다.</p>

          <div>
            <h3 className="text-sm font-semibold">분석 기간</h3>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
              <input
                type="date"
                className="rounded-lg border border-navy-100 px-3 py-1.5"
                min={bounds.min}
                max={bounds.max}
                value={start || bounds.min}
                onChange={(e) => setStart(e.target.value)}
                aria-label="시작일"
              />
              <span>~</span>
              <input
                type="date"
                className="rounded-lg border border-navy-100 px-3 py-1.5"
                min={bounds.min}
                max={bounds.max}
                value={end || bounds.max}
                onChange={(e) => setEnd(e.target.value)}
                aria-label="종료일"
              />
            </div>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => onNext(startDate, endDate)} disabled={userCount === 0}>
              다음: 가명 처리 확인
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
