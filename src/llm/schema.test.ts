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
  it("JSON schema 문자열 생성", () => {
    const s = JSON.parse(buildJsonSchema(P, ids));
    expect(s.properties.events.items.anyOf).toHaveLength(8);
  });
});
