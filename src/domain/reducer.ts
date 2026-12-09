import type { LlmEvent } from "../llm/schema";
import { resolveDateExpression } from "./dates";
import type { AnalysisResult, Decision, HistoryEntry, Issue, Task } from "./types";

/** 리듀서가 받는 이벤트: LLM 이벤트 + 시각(근거 메시지 중 가장 이른 시각) */
export type TimedEvent = LlmEvent & { at: number };

const TITLE_SUFFIX = /(작성|제작|만들기|준비|하기|담당|업무|맡기)$/;

export function titleKey(title: string): string {
  return title.replace(/\s+/g, "").toLowerCase().replace(TITLE_SUFFIX, "");
}

function sameTitle(a: string, b: string): boolean {
  const ka = titleKey(a);
  const kb = titleKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  return short.length >= 3 && long.includes(short);
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * 이벤트 → 업무 상태 리듀서.
 * LLM 은 이벤트만 만들고, 최종 상태·이력·미해결 사항은 여기서 코드로 결정한다.
 */
export class TaskReducer {
  tasks: Task[] = [];
  history: HistoryEntry[] = [];
  decisions: Decision[] = [];
  questions: { question: string; evidence: string[]; at: number }[] = [];
  conflicts: Issue[] = [];
  private deadlineSetAt = new Map<string, number>();
  private ownerSetAt = new Map<string, number>();

  constructor(private readonly msgTime: (id: string) => number | undefined) {}

  private findTask(ref: string, title?: string): Task | undefined {
    const idm = /^T(\d+)\b/i.exec(ref.trim());
    if (idm) {
      const t = this.tasks.find((x) => x.id.toUpperCase() === `T${idm[1]}`);
      if (t) return t;
    }
    for (const cand of [ref, title]) {
      if (!cand) continue;
      const t = this.tasks.find((x) => sameTitle(x.title, cand));
      if (t) return t;
    }
    return undefined;
  }

  private create(title: string, at: number, evidence: string[]): Task {
    const t: Task = {
      id: `T${this.tasks.length + 1}`,
      title: title.trim(),
      status: "unassigned",
      explicitStatus: false,
      reopened: false,
      deadlineNeedsCheck: false,
      cancelled: false,
      evidence: [...evidence],
      createdAt: at,
      editedFields: [],
      confirmedByUser: false,
    };
    this.tasks.push(t);
    this.history.push({ at, taskId: t.id, field: "created", to: t.title, evidence });
    return t;
  }

  private getOrCreate(ref: string, title: string | undefined, at: number, evidence: string[]): Task {
    const found = this.findTask(ref, title);
    if (found) {
      for (const e of evidence) if (!found.evidence.includes(e)) found.evidence.push(e);
      return found;
    }
    const name = title ?? (/^T\d+$/i.test(ref.trim()) ? "이름 없는 업무" : ref);
    return this.create(name, at, evidence);
  }

  private setOwner(t: Task, owner: string, at: number, evidence: string[], note?: string) {
    if (t.owner === owner) return;
    this.history.push({ at, taskId: t.id, field: "owner", from: t.owner, to: owner, evidence, note });
    t.owner = owner;
    t.proposedOwner = undefined;
    this.ownerSetAt.set(t.id, at);
  }

  apply(ev: TimedEvent): void {
    const { at } = ev;
    switch (ev.type) {
      case "task_proposed": {
        const t = this.getOrCreate(ev.taskRef, ev.title, at, ev.evidence);
        if (!t.owner && ev.owner) {
          t.proposedOwner = ev.owner;
        }
        break;
      }
      case "task_assigned": {
        const t = this.getOrCreate(ev.taskRef, ev.title, at, ev.evidence);
        this.setOwner(t, ev.owner, at, ev.evidence);
        break;
      }
      case "owner_changed": {
        const t = this.getOrCreate(ev.taskRef, undefined, at, ev.evidence);
        this.setOwner(t, ev.to, at, ev.evidence, "담당자 변경");
        break;
      }
      case "status_changed": {
        const t = this.getOrCreate(ev.taskRef, undefined, at, ev.evidence);
        const prev = t.status;
        let next = t.status;
        let note: string | undefined;
        switch (ev.status) {
          case "not_started":
            next = "not_started";
            break;
          case "in_progress":
            next = "in_progress";
            break;
          case "done":
            next = "done";
            t.reopened = false;
            break;
          case "reopened":
            next = "in_progress";
            t.reopened = true;
            note = "재개 (완료 후 다시 수정)";
            break;
          case "needs_check":
            next = "needs_check";
            break;
        }
        t.explicitStatus = true;
        if (next !== prev || note) {
          this.history.push({ at, taskId: t.id, field: "status", from: prev, to: next, evidence: ev.evidence, note });
        }
        t.status = next;
        break;
      }
      case "deadline_set": {
        const t = this.getOrCreate(ev.taskRef, undefined, at, ev.evidence);
        const r = resolveDateExpression(ev.dateExpression, new Date(at));
        const prevLabel = t.deadline ?? (t.deadlineNeedsCheck ? `확인 필요(${t.deadlineExpression ?? ""})` : undefined);
        if (r.kind === "date") {
          if (t.deadline === r.date) {
            t.deadlineExpression = ev.dateExpression;
            break;
          }
          const lastAt = this.deadlineSetAt.get(t.id);
          if (t.deadline && lastAt !== undefined && at - lastAt < DAY) {
            this.conflicts.push({
              kind: "deadline_conflict",
              taskId: t.id,
              text: `마감일이 짧은 시간 안에 ${t.deadline} → ${r.date} 로 다르게 언급됨`,
              evidence: ev.evidence,
            });
          }
          t.deadline = r.date;
          t.deadlineNeedsCheck = false;
        } else {
          // 모호하거나 해석 불가: 날짜를 정하지 않고 확인 필요로 둔다
          t.deadlineNeedsCheck = true;
          t.deadline = undefined;
        }
        t.deadlineExpression = ev.dateExpression;
        this.deadlineSetAt.set(t.id, at);
        const nextLabel = t.deadline ?? `확인 필요(${ev.dateExpression})`;
        this.history.push({
          at,
          taskId: t.id,
          field: "deadline",
          from: prevLabel,
          to: nextLabel,
          evidence: ev.evidence,
          note: `원문 표현: "${ev.dateExpression}"`,
        });
        break;
      }
      case "task_cancelled": {
        const t = this.findTask(ev.taskRef);
        if (!t || t.cancelled) break;
        t.cancelled = true;
        this.history.push({ at, taskId: t.id, field: "cancelled", evidence: ev.evidence });
        break;
      }
      case "decision": {
        if (ev.kind === "cancelled") {
          // 가장 최근의 확정/제안 결정을 취소 처리
          const last = [...this.decisions].reverse().find((d) => d.kind !== "cancelled");
          if (last) last.kind = "cancelled";
        }
        this.decisions.push({ summary: ev.summary, kind: ev.kind, evidence: ev.evidence, at });
        break;
      }
      case "open_question": {
        this.questions.push({ question: ev.question, evidence: ev.evidence, at });
        break;
      }
    }
  }

  applyAll(events: LlmEvent[]): void {
    const timed = events
      .map((e, i) => ({ e, i, at: Math.min(...e.evidence.map((id) => this.msgTime(id) ?? Infinity)) }))
      .filter((x) => Number.isFinite(x.at))
      .sort((a, b) => a.at - b.at || a.i - b.i);
    for (const x of timed) this.apply({ ...x.e, at: x.at } as TimedEvent);
  }

  /** 상태 파생 (명시적 상태가 없으면 담당자 유무로 결정) */
  private derived(t: Task): Task {
    let status = t.status;
    if (!t.explicitStatus) status = t.owner ? "not_started" : "unassigned";
    return { ...t, status };
  }

  /** 다음 청크 프롬프트에 넣을 업무 요약 */
  summary(): { id: string; title: string; owner?: string; status: string }[] {
    return this.tasks
      .filter((t) => !t.cancelled)
      .map((t) => this.derived(t))
      .map((t) => ({ id: t.id, title: t.title, owner: t.owner, status: t.status }));
  }

  result(validationIssues: Issue[] = []): AnalysisResult {
    const tasks = this.tasks.map((t) => this.derived(t));
    const issues: Issue[] = [];
    for (const t of tasks) {
      if (t.cancelled) continue;
      if (!t.owner) {
        issues.push({
          kind: "no_owner",
          taskId: t.id,
          text: t.proposedOwner ? `"${t.title}" 담당자 미확정 (제안만 있음)` : `"${t.title}" 담당자가 정해지지 않음`,
          evidence: t.evidence,
        });
      }
      if (t.status === "needs_check") {
        issues.push({ kind: "needs_check", taskId: t.id, text: `"${t.title}" 상태 확인 필요`, evidence: t.evidence });
      }
      if (t.deadlineNeedsCheck) {
        issues.push({
          kind: "needs_check",
          taskId: t.id,
          text: `"${t.title}" 마감일이 모호함: "${t.deadlineExpression ?? ""}"`,
          evidence: t.evidence,
        });
      }
    }
    // 답 없는 질문: 질문 이후 관련 업무의 담당자가 정해졌으면 해결된 것으로 본다
    for (const q of this.questions) {
      const related = tasks.find((t) => titleKey(q.question).includes(titleKey(t.title)) && titleKey(t.title).length >= 2);
      const answered = related && related.owner && (this.ownerSetAt.get(related.id) ?? 0) > q.at;
      if (!answered) issues.push({ kind: "open_question", text: q.question, evidence: q.evidence, taskId: related?.id });
    }
    issues.push(...this.conflicts, ...validationIssues);
    return {
      tasks,
      history: [...this.history].sort((a, b) => a.at - b.at),
      decisions: this.decisions,
      issues,
    };
  }
}
