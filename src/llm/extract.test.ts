import { describe, expect, it } from "vitest";
import type { Message } from "../parser/types";
import { capMessage, chunkMessages, estimateTokens } from "./chunk";
import { runExtraction, type ChatFn } from "./extract";
import { salvageEvents, validateEvents } from "./schema";

const P = ["[팀원A]", "[팀원B]"];
const msgs: Message[] = [
  { id: "m0001", timestamp: new Date(2026, 11, 7, 10), sender: "[팀원A]", text: "PPT는 내가 맡을게", type: "user" },
  { id: "m0002", timestamp: new Date(2026, 11, 7, 11), sender: "[팀원B]", text: "보고서는 내가 쓸게 금요일까지", type: "user" },
];

describe("잘린 응답 살리기", () => {
  it("완성된 이벤트만 꺼낸다", () => {
    const cut = '{"events":[{"t":"assign","task":"PPT","who":"A","ev":["m0001"]},{"t":"assign","task":"보고서","who":"B","ev":["m00';
    expect(salvageEvents(cut)).toEqual([{ t: "assign", task: "PPT", who: "A", ev: ["m0001"] }]);
  });
  it("문자열 안의 괄호는 무시", () => {
    const cut = '{"events":[{"t":"question","text":"{이거} 누가 해?","ev":["m0001"]},{"t":';
    expect(salvageEvents(cut)).toHaveLength(1);
  });
  it("validateEvents 는 partial 로 표시", () => {
    const r = validateEvents('{"events":[{"t":"assign","task":"PPT","who":"A","ev":["m0001"]},{', P, ["m0001"], 0);
    expect(r).toMatchObject({ ok: true, partial: true });
    expect(r.events).toHaveLength(1);
  });
  it("events 가 아예 없으면 실패", () => {
    expect(validateEvents("죄송", P, ["m0001"], 0).ok).toBe(false);
  });
});

describe("추출 파이프라인 재시도 정책", () => {
  it("시간 제한으로 잘렸어도 완성된 이벤트가 있으면 재시도하지 않는다", async () => {
    let calls = 0;
    const chat: ChatFn = async () => {
      calls++;
      return { text: '{"events":[{"t":"assign","task":"PPT 제작","who":"A","ev":["m0001"]},{"t":"ass', finishReason: "timeout" };
    };
    const out = await runExtraction({ maskedMessages: msgs, pseudonyms: P, chat });
    expect(calls).toBe(1);
    expect(out.result.tasks.map((t) => t.title)).toEqual(["PPT 제작"]);
    expect(out.validationIssues.some((v) => v.reason.includes("시간 제한 초과"))).toBe(true);
  });
  it("JSON 이 아니면 1번 재시도하고 이유를 알린다", async () => {
    const texts = ["모르겠어요", '{"events":[{"t":"assign","task":"보고서","who":"B","ev":["m0002"]}]}'];
    const reasons: string[] = [];
    const out = await runExtraction({
      maskedMessages: msgs,
      pseudonyms: P,
      chat: async () => ({ text: texts.shift()!, finishReason: "stop" }),
      onProgress: (p) => p.retryReason && reasons.push(p.retryReason),
    });
    expect(out.result.tasks[0]!.owner).toBe("[팀원B]");
    expect(reasons[0]).toBe("JSON 형식이 아님");
  });
});

describe("긴 메시지와 토큰 추정", () => {
  it("긴 메시지는 앞부분만 넣는다", () => {
    const long = "공지사항 정리입니다 ".repeat(200);
    const r = capMessage(long, 100);
    expect(r.cut).toBe(true);
    expect(estimateTokens(r.text)).toBeLessThan(120);
    expect(r.text.endsWith("…(긴 메시지라 이하 생략)")).toBe(true);
  });
  it("짧은 메시지는 그대로", () => {
    expect(capMessage("PPT는 내가 할게")).toEqual({ text: "PPT는 내가 할게", cut: false });
  });
  it("숫자는 한 자리씩 세므로 한글보다 비싸다", () => {
    expect(estimateTokens("0123456789")).toBeGreaterThan(estimateTokens("가나다라마바사아자차"));
  });
  it("긴 메시지 하나가 구간 하나를 독차지하지 않는다", () => {
    const many: Message[] = Array.from({ length: 6 }, (_, i) => ({
      id: "m" + String(i + 1).padStart(4, "0"),
      timestamp: new Date(2026, 11, 7, 10, i),
      sender: "[팀원A]",
      text: i === 2 ? "회의록 ".repeat(1500) : "PPT 진행 상황 공유",
      type: "user",
    }));
    expect(chunkMessages(many)).toHaveLength(1);
  });
});
