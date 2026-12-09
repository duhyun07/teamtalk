import { describe, expect, it } from "vitest";
import type { LlmEvent } from "../llm/schema";
import { TaskReducer } from "./reducer";

// m0001 = 12/07(월) 10:00, 이후 한 시간씩
const base = new Date(2026, 11, 7, 10, 0).getTime();
const time = (id: string) => base + (Number(id.slice(1)) - 1) * 60 * 60 * 1000;
const run = (events: LlmEvent[]) => {
  const r = new TaskReducer(time);
  r.applyAll(events);
  return r.result();
};
const A = "[팀원A]";
const B = "[팀원B]";

describe("리듀서", () => {
  it("제안만 있으면 담당자 미정 + 제안자 기록", () => {
    const res = run([{ type: "task_proposed", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] }]);
    expect(res.tasks[0]).toMatchObject({ title: "PPT", status: "unassigned", proposedOwner: A });
    expect(res.issues.some((i) => i.kind === "no_owner")).toBe(true);
  });

  it("확정 → 미착수, 담당자 변경은 이력에 남는다", () => {
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT 제작", owner: A, evidence: ["m0001"] },
      { type: "owner_changed", taskRef: "T1", from: A, to: B, evidence: ["m0003"] },
    ]);
    expect(res.tasks[0]).toMatchObject({ owner: B, status: "not_started" });
    const h = res.history.filter((x) => x.field === "owner");
    expect(h.map((x) => [x.from, x.to])).toEqual([
      [undefined, A],
      [A, B],
    ]);
  });

  it("제목이 비슷하면 같은 업무로 합친다", () => {
    const res = run([
      { type: "task_assigned", taskRef: "보고서 작성", title: "보고서 작성", owner: A, evidence: ["m0001"] },
      { type: "status_changed", taskRef: "보고서", status: "done", evidence: ["m0002"] },
    ]);
    expect(res.tasks).toHaveLength(1);
    expect(res.tasks[0]!.status).toBe("done");
  });

  it("완료 후 재개", () => {
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] },
      { type: "status_changed", taskRef: "T1", status: "done", evidence: ["m0002"] },
      { type: "status_changed", taskRef: "T1", status: "reopened", evidence: ["m0003"] },
    ]);
    expect(res.tasks[0]).toMatchObject({ status: "in_progress", reopened: true });
  });

  it("마감일은 근거 메시지 날짜 기준으로 계산", () => {
    // m0025 = 12/08 10:00
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] },
      { type: "deadline_set", taskRef: "T1", dateExpression: "내일까지", evidence: ["m0025"] },
    ]);
    expect(res.tasks[0]!.deadline).toBe("2026-12-09");
  });

  it("모호한 마감은 날짜를 비우고 확인 필요", () => {
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] },
      { type: "deadline_set", taskRef: "T1", dateExpression: "금요일까지", evidence: ["m0002"] },
      { type: "deadline_set", taskRef: "T1", dateExpression: "다음 주로 미루자", evidence: ["m0040"] },
    ]);
    expect(res.tasks[0]!.deadline).toBeUndefined();
    expect(res.tasks[0]!.deadlineNeedsCheck).toBe(true);
    const dh = res.history.filter((h) => h.field === "deadline");
    expect(dh.map((h) => h.to)).toEqual(["2026-12-11", "확인 필요(다음 주로 미루자)"]);
  });

  it("짧은 시간 안에 다른 마감일 → 충돌", () => {
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] },
      { type: "deadline_set", taskRef: "T1", dateExpression: "금요일", evidence: ["m0002"] },
      { type: "deadline_set", taskRef: "T1", dateExpression: "목요일", evidence: ["m0003"] },
    ]);
    expect(res.issues.some((i) => i.kind === "deadline_conflict")).toBe(true);
  });

  it("질문 이후 담당자가 정해지면 미해결 질문에서 빠진다", () => {
    const res = run([
      { type: "open_question", question: "보고서는 누가 써?", evidence: ["m0001"] },
      { type: "task_assigned", taskRef: "보고서", title: "보고서", owner: B, evidence: ["m0005"] },
      { type: "open_question", question: "발표 자료 양식은?", evidence: ["m0006"] },
    ]);
    const qs = res.issues.filter((i) => i.kind === "open_question").map((i) => i.text);
    expect(qs).toEqual(["발표 자료 양식은?"]);
  });

  it("결정 취소", () => {
    const res = run([
      { type: "decision", summary: "오프라인 회의", kind: "confirmed", evidence: ["m0001"] },
      { type: "decision", summary: "이전 결정 취소", kind: "cancelled", evidence: ["m0002"] },
    ]);
    expect(res.decisions[0]!.kind).toBe("cancelled");
  });

  it("업무 취소", () => {
    const res = run([
      { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: A, evidence: ["m0001"] },
      { type: "task_cancelled", taskRef: "T1", evidence: ["m0002"] },
    ]);
    expect(res.tasks[0]!.cancelled).toBe(true);
  });
});
