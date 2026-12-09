import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { filterByRange, parseKakaoTxt, ParseError } from "./index";

const fx = (n: string) => readFileSync(join(__dirname, "..", "fixtures", n), "utf8");

describe("PC 형식 파서", () => {
  const r = parseKakaoTxt(fx("demo-basic.txt"));
  it("메시지와 참여자를 읽는다", () => {
    expect(r.roomTitle).toBe("사회조사방법론 팀플");
    expect(r.participants).toEqual(["표지안", "탁예준", "변하람", "육서진"]);
    expect(r.messages[0]!.type).toBe("system");
    expect(r.messages[1]).toMatchObject({ id: "m0002", sender: "표지안", text: "다들 안녕! 사회조사방법론 팀플 단톡방 만들었어" });
    expect(r.messages[1]!.timestamp).toEqual(new Date(2026, 11, 7, 14, 3));
  });
  it("여러 줄 메시지를 이어 붙인다", () => {
    const m = r.messages.find((x) => x.text.startsWith("2023년 기준"));
    expect(m?.text).toBe("2023년 기준 자료인데 괜찮을까요?\n더 최신 자료는 아직 안 나온 것 같아요");
  });
  it("사진·이모티콘·파일은 system 으로 표시한다", () => {
    for (const t of ["사진", "이모티콘", "사진 3장", "파일: 자료조사_정리.docx"]) {
      expect(r.messages.find((m) => m.text === t)?.type).toBe("system");
    }
  });
  it("오전 12시/오후 12시를 올바르게 계산한다", () => {
    const txt = "--------------- 2026년 12월 7일 월요일 ---------------\n[가] [오전 12:05] a\n[가] [오후 12:05] b\n";
    const p = parseKakaoTxt(txt);
    expect(p.messages.map((m) => m.timestamp.getHours())).toEqual([0, 12]);
  });
  it("기간 필터", () => {
    const f = filterByRange(r.messages, new Date(2026, 11, 9), new Date(2026, 11, 9));
    expect(f.length).toBeGreaterThan(0);
    expect(f.every((m) => m.timestamp.getDate() === 9)).toBe(true);
  });
});

describe("오류 처리", () => {
  it("빈 파일", () => {
    expect(() => parseKakaoTxt("  \n")).toThrow(ParseError);
  });
  it("지원하지 않는 형식", () => {
    expect(() => parseKakaoTxt("hello\nworld")).toThrowError(/지원하지 않는/);
  });
  it("5MB 초과", () => {
    expect(() => parseKakaoTxt("x", 6 * 1024 * 1024)).toThrowError(/5MB/);
  });
});
