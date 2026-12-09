import { describe, expect, it } from "vitest";
import { buildJsonSchema, validateEvents } from "./schema";

const P = ["[팀원A]", "[팀원B]"];
const ids = ["m0001", "m0002"];

describe("LLM 출력 검증", () => {
  it("정상 이벤트 통과", () => {
    const raw = JSON.stringify({
      events: [{ type: "task_assigned", taskRef: "PPT", title: "PPT", owner: "[팀원A]", evidence: ["m0001"] }],
    });
    const r = validateEvents(raw, P, ids, 0);
    expect(r.ok).toBe(true);
    expect(r.events).toHaveLength(1);
  });
  it("없는 가명, 없는 메시지 ID는 버리고 기록", () => {
    const raw = JSON.stringify({
      events: [
        { type: "task_assigned", taskRef: "PPT", title: "PPT", owner: "[팀원Z]", evidence: ["m0001"] },
        { type: "status_changed", taskRef: "T1", status: "done", evidence: ["m9999"] },
        { type: "status_changed", taskRef: "T1", status: "done", evidence: ["m0002"] },
      ],
    });
    const r = validateEvents(raw, P, ids, 0);
    expect(r.events).toHaveLength(1);
    expect(r.issues).toHaveLength(2);
    expect(r.issues[1]!.reason).toMatch(/존재하지 않는 메시지/);
  });
  it("JSON 이 아니면 실패", () => {
    expect(validateEvents("죄송합니다", P, ids, 0).ok).toBe(false);
  });
  it("<think> 블록은 제거", () => {
    expect(validateEvents('<think>\n\n</think>\n\n{"events":[]}', P, ids, 0).ok).toBe(true);
  });
  it("압축 형식을 명세 이벤트로 변환", () => {
    const raw = JSON.stringify({
      events: [
        { t: "assign", task: "PPT 제작", who: "B", ev: ["m0001"] },
        { t: "status", task: "T1", s: "reopen", ev: ["m0002"] },
        { t: "owner", task: "T1", from: "B", who: "A", ev: ["m0002"] },
        { t: "decision", text: "회의 취소", k: "cancel", ev: ["m0001"] },
        { t: "propose", task: "발표", ev: ["m0001"] },
        { t: "assign", task: "보고서", who: "Z", ev: ["m0001"] },
      ],
    });
    const r = validateEvents(raw, P, ids, 0);
    expect(r.events).toEqual([
      { type: "task_assigned", taskRef: "PPT 제작", title: "PPT 제작", owner: "[팀원B]", evidence: ["m0001"] },
      { type: "status_changed", taskRef: "T1", status: "reopened", evidence: ["m0002"] },
      { type: "owner_changed", taskRef: "T1", from: "[팀원B]", to: "[팀원A]", evidence: ["m0002"] },
      { type: "decision", summary: "회의 취소", kind: "cancelled", evidence: ["m0001"] },
      { type: "task_proposed", taskRef: "발표", title: "발표", evidence: ["m0001"] },
    ]);
    expect(r.issues).toHaveLength(1); // 없는 사람 Z
  });
  it("JSON schema 문자열 생성", () => {
    const s = JSON.parse(buildJsonSchema(P, ids));
    expect(s.properties.events.items.anyOf).toHaveLength(8);
  });
});

import { isSmallTalk } from "./chunk";
describe("잡담 필터", () => {
  it.each(["ㅋㅋㅋ", "대박", "고마워!!", "수고 많으셨어요", "화이팅", "굿굿"])("%s 는 제외", (t) => expect(isSmallTalk(t)).toBe(true));
  it.each(["응", "ㅇㅋ", "넵", "ㅇㅋ 수요일까지 할게", "고마워 내가 할게", "PPT 완성했어"])("%s 는 유지", (t) =>
    expect(isSmallTalk(t)).toBe(false),
  );
});
