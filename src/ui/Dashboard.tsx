import { useMemo, useState } from "react";
import type { Message } from "../parser";
import { unmaskWith } from "../masking/mask";
import { fromYmd, toYmd } from "../domain/dates";
import { ISSUE_LABEL, STATUS_LABEL, type AnalysisResult, type HistoryEntry, type Task, type TaskStatus } from "../domain/types";
import { Card, DemoBadge, fmtDateTime, fmtYmd, StatusBadge } from "./common";

type Tab = "people" | "history" | "issues" | "decisions";

export interface DashboardProps {
  result: AnalysisResult;
  messages: Map<string, Message>;
  reverse: Map<string, string>;
  pseudonyms: string[];
  isDemo: boolean;
  modelId: string;
  children?: React.ReactNode; // 하단 추가 영역 (내보내기 등)
  renderTaskEditor?: (task: Task) => React.ReactNode;
}

export function Dashboard({ result, messages, reverse, pseudonyms, isDemo, modelId, children, renderTaskEditor }: DashboardProps) {
  const [tab, setTab] = useState<Tab>("people");
  const [selected, setSelected] = useState<string | null>(null);
  const name = (p?: string) => (p ? unmaskWith(p, reverse) : "미정");
  const tasks = result.tasks.filter((t) => !t.cancelled);
  const cancelled = result.tasks.filter((t) => t.cancelled);

  const refDate = useMemo(() => {
    let max = 0;
    for (const m of messages.values()) max = Math.max(max, m.timestamp.getTime());
    return new Date(max || Date.now());
  }, [messages]);

  const counts = useMemo(() => {
    const c: Record<TaskStatus, number> = { unassigned: 0, not_started: 0, in_progress: 0, done: 0, needs_check: 0 };
    for (const t of tasks) c[t.status]++;
    return c;
  }, [tasks]);
  const progress = tasks.length ? counts.done / tasks.length : 0;

  const soon = useMemo(() => {
    const today = fromYmd(toYmd(refDate)).getTime();
    return tasks
      .filter((t) => t.deadline && t.status !== "done")
      .map((t) => ({ t, days: Math.round((fromYmd(t.deadline!).getTime() - today) / 86400000) }))
      .filter((x) => x.days <= 3)
      .sort((a, b) => a.days - b.days);
  }, [tasks, refDate]);

  const byPerson = useMemo(() => {
    const groups = new Map<string, Task[]>();
    for (const p of pseudonyms) groups.set(p, []);
    groups.set("", []);
    for (const t of tasks) {
      const key = t.owner ?? "";
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(t);
    }
    return [...groups.entries()];
  }, [tasks, pseudonyms]);

  const selectedTask = result.tasks.find((t) => t.id === selected) ?? null;
  const taskTitle = (id?: string) => {
    const t = result.tasks.find((x) => x.id === id);
    return t ? unmaskWith(t.title, reverse) : "";
  };
  const fmtVal = (h: HistoryEntry, v?: string) => {
    if (!v) return "없음";
    if (h.field === "owner") return name(v);
    if (h.field === "status") return STATUS_LABEL[v as TaskStatus] ?? v;
    if (h.field === "deadline" && /^\d{4}-\d{2}-\d{2}$/.test(v)) return fmtYmd(v);
    return unmaskWith(v, reverse);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold">업무 대시보드</h1>
        {isDemo && <DemoBadge />}
        <span className="text-xs text-navy-700">
          모델 {modelId} · 기준일 {fmtYmd(toYmd(refDate))} (대화 마지막 날)
        </span>
      </div>

      {/* 요약 숫자 */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        <Stat label="전체 업무" value={tasks.length} />
        <Stat label="완료" value={counts.done} />
        <Stat label="진행 중" value={counts.in_progress} />
        <Stat label="담당자 미정" value={counts.unassigned} />
        <Stat label="확인 필요" value={counts.needs_check} />
        <Card className="p-4">
          <p className="text-xs text-navy-700">진행률</p>
          <p className="text-2xl font-bold">{Math.round(progress * 100)}%</p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-navy-100">
            <div className="h-full bg-mint-500" style={{ width: `${progress * 100}%` }} />
          </div>
        </Card>
      </div>

      {soon.length > 0 && (
        <Card>
          <h2 className="font-bold">마감 임박 (3일 이내 · 지난 마감 포함)</h2>
          <ul className="mt-2 divide-y divide-navy-50">
            {soon.map(({ t, days }) => (
              <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <button className="text-left font-semibold hover:underline" onClick={() => setSelected(t.id)}>
                  {unmaskWith(t.title, reverse)} <span className="font-normal text-navy-700">· {name(t.owner)}</span>
                </button>
                <span className="flex items-center gap-2">
                  <StatusBadge status={t.status} />
                  <span className={days < 0 ? "font-bold text-red-700" : days === 0 ? "font-bold text-amber-800" : ""}>
                    {fmtYmd(t.deadline!)} {days < 0 ? `(${-days}일 지남)` : days === 0 ? "(오늘)" : `(D-${days})`}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div role="tablist" className="flex flex-wrap gap-1 border-b border-navy-100">
        {(
          [
            ["people", "사람별 업무"],
            ["history", `변경 이력 (${result.history.filter((h) => h.field !== "created").length})`],
            ["issues", `미해결 사항 (${result.issues.length})`],
            ["decisions", `결정 사항 (${result.decisions.length})`],
          ] as [Tab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            role="tab"
            aria-selected={tab === k}
            onClick={() => setTab(k)}
            className={`-mb-px rounded-t-lg border px-4 py-2 text-sm font-semibold ${
              tab === k ? "border-navy-100 border-b-white bg-white" : "border-transparent text-navy-700"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_380px]">
        <div className="min-w-0">
          {tab === "people" && (
            <div className="grid gap-4 md:grid-cols-2">
              {byPerson.map(([p, list]) =>
                p === "" && list.length === 0 ? null : (
                  <Card key={p || "none"}>
                    <h3 className="flex items-center justify-between font-bold">
                      <span>{p ? name(p) : "담당자 미정"}</span>
                      <span className="text-xs font-normal text-navy-700">
                        {list.filter((t) => t.status === "done").length}/{list.length} 완료
                      </span>
                    </h3>
                    {list.length === 0 ? (
                      <p className="mt-2 text-sm text-navy-700">맡은 업무가 확인되지 않았습니다.</p>
                    ) : (
                      <ul className="mt-2 space-y-2">
                        {list.map((t) => (
                          <li key={t.id}>
                            <button
                              onClick={() => setSelected(t.id)}
                              className={`w-full rounded-lg border px-3 py-2 text-left text-sm hover:border-mint-500 ${
                                selected === t.id ? "border-mint-500 bg-mint-50" : "border-navy-100"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold">{unmaskWith(t.title, reverse)}</span>
                                <StatusBadge status={t.status} />
                              </div>
                              <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-navy-700">
                                <span>
                                  마감:{" "}
                                  {t.deadline ? fmtYmd(t.deadline) : t.deadlineNeedsCheck ? `확인 필요 ("${t.deadlineExpression}")` : "없음"}
                                </span>
                                {t.proposedOwner && <span>제안: {name(t.proposedOwner)} (미확정)</span>}
                                {t.reopened && <span>재개됨</span>}
                                {t.editedFields.length > 0 && <span className="font-semibold text-navy-900">✎ 사람이 수정</span>}
                                {t.confirmedByUser && <span className="font-semibold text-mint-700">✔ 확정</span>}
                                <span>근거 {t.evidence.length}개</span>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Card>
                ),
              )}
              {cancelled.length > 0 && (
                <Card>
                  <h3 className="font-bold">취소된 업무</h3>
                  <ul className="mt-2 space-y-1 text-sm">
                    {cancelled.map((t) => (
                      <li key={t.id}>
                        <button className="line-through hover:underline" onClick={() => setSelected(t.id)}>
                          {unmaskWith(t.title, reverse)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )}

          {tab === "history" && (
            <Card>
              <ol className="relative space-y-4 border-l-2 border-navy-100 pl-5">
                {result.history
                  .filter((h) => h.field !== "created")
                  .map((h, i) => (
                    <li key={i} className="text-sm">
                      <span className="absolute -left-[7px] mt-1.5 h-3 w-3 rounded-full border-2 border-white bg-mint-500" />
                      <p className="text-xs text-navy-700">{fmtDateTime(h.at)}</p>
                      <p>
                        <button className="font-semibold hover:underline" onClick={() => setSelected(h.taskId)}>
                          {taskTitle(h.taskId)}
                        </button>{" "}
                        · {{ owner: "담당자", deadline: "마감일", status: "상태", cancelled: "취소", edited: "직접 수정", created: "생성" }[h.field]}
                        {h.field !== "cancelled" && (
                          <>
                            : {fmtVal(h, h.from)} → <strong>{fmtVal(h, h.to)}</strong>
                          </>
                        )}
                      </p>
                      {h.note && <p className="text-xs text-navy-700">{h.note}</p>}
                      <EvidenceInline ids={h.evidence} messages={messages} />
                    </li>
                  ))}
                {result.history.filter((h) => h.field !== "created").length === 0 && (
                  <p className="text-sm text-navy-700">담당자·마감일·상태 변경이 없습니다.</p>
                )}
              </ol>
            </Card>
          )}

          {tab === "issues" && (
            <Card>
              {result.issues.length === 0 ? (
                <p className="text-sm text-navy-700">미해결 사항이 없습니다.</p>
              ) : (
                <ul className="space-y-3">
                  {result.issues.map((iss, i) => (
                    <li key={i} className="rounded-lg border border-navy-100 p-3 text-sm">
                      <span className="mr-2 rounded bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-900">
                        {ISSUE_LABEL[iss.kind]}
                      </span>
                      {unmaskWith(iss.text, reverse)}
                      {iss.taskId && (
                        <button className="ml-2 text-xs text-mint-700 underline" onClick={() => setSelected(iss.taskId!)}>
                          업무 보기
                        </button>
                      )}
                      <EvidenceInline ids={iss.evidence} messages={messages} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}

          {tab === "decisions" && (
            <Card>
              {result.decisions.length === 0 ? (
                <p className="text-sm text-navy-700">추출된 결정 사항이 없습니다.</p>
              ) : (
                <ul className="space-y-3">
                  {result.decisions.map((d, i) => (
                    <li key={i} className="text-sm">
                      <span
                        className={`mr-2 rounded px-2 py-0.5 text-xs font-bold ${
                          d.kind === "confirmed"
                            ? "bg-mint-100 text-mint-700"
                            : d.kind === "cancelled"
                              ? "bg-gray-200 text-gray-700 line-through"
                              : "bg-sky-100 text-sky-900"
                        }`}
                      >
                        {{ confirmed: "확정", proposal: "제안", cancelled: "취소됨" }[d.kind]}
                      </span>
                      {unmaskWith(d.summary, reverse)} <span className="text-xs text-navy-700">{fmtDateTime(d.at)}</span>
                      <EvidenceInline ids={d.evidence} messages={messages} />
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        {/* 근거 메시지 패널 */}
        <aside className="lg:sticky lg:top-4 lg:self-start">
          <Card>
            {selectedTask ? (
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-bold">{unmaskWith(selectedTask.title, reverse)}</h2>
                  <button className="text-sm text-navy-700" onClick={() => setSelected(null)} aria-label="닫기">
                    ✕
                  </button>
                </div>
                <dl className="grid grid-cols-[70px_1fr] gap-y-1 text-sm">
                  <dt className="text-navy-700">담당자</dt>
                  <dd>
                    {name(selectedTask.owner)}
                    {selectedTask.proposedOwner && ` (제안: ${name(selectedTask.proposedOwner)})`}
                  </dd>
                  <dt className="text-navy-700">상태</dt>
                  <dd>
                    <StatusBadge status={selectedTask.status} />
                  </dd>
                  <dt className="text-navy-700">마감일</dt>
                  <dd>
                    {selectedTask.deadline
                      ? fmtYmd(selectedTask.deadline)
                      : selectedTask.deadlineNeedsCheck
                        ? "확인 필요"
                        : "없음"}
                    {selectedTask.deadlineExpression && (
                      <span className="text-xs text-navy-700"> · 원문 "{selectedTask.deadlineExpression}"</span>
                    )}
                  </dd>
                </dl>
                {renderTaskEditor?.(selectedTask)}
                <div>
                  <h3 className="text-sm font-bold">근거 메시지</h3>
                  <ul className="mt-2 max-h-[50vh] space-y-2 overflow-y-auto">
                    {[...selectedTask.evidence]
                      .sort()
                      .map((id) => messages.get(id))
                      .filter((m): m is Message => !!m)
                      .map((m) => (
                        <li key={m.id} className="rounded-lg bg-navy-50 px-3 py-2 text-sm">
                          <p className="text-xs text-navy-700">
                            {fmtDateTime(m.timestamp)} · <strong>{m.sender}</strong> · {m.id}
                          </p>
                          <p className="whitespace-pre-wrap">{m.text}</p>
                        </li>
                      ))}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="text-sm text-navy-700">업무를 누르면 AI가 근거로 든 원문 메시지(시각, 보낸 사람, 내용)를 보여줍니다.</p>
            )}
          </Card>
        </aside>
      </div>

      {children}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <Card className="p-4">
      <p className="text-xs text-navy-700">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
    </Card>
  );
}

function EvidenceInline({ ids, messages }: { ids: string[]; messages: Map<string, Message> }) {
  const ms = ids.map((id) => messages.get(id)).filter((m): m is Message => !!m);
  if (ms.length === 0) return null;
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-xs text-mint-700">근거 {ms.length}개</summary>
      <ul className="mt-1 space-y-1">
        {ms.map((m) => (
          <li key={m.id} className="rounded bg-navy-50 px-2 py-1 text-xs">
            {fmtDateTime(m.timestamp)} · <strong>{m.sender}</strong>: {m.text}
          </li>
        ))}
      </ul>
    </details>
  );
}

