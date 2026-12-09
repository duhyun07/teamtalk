import { describe, expect, it } from "vitest";
import type { Message } from "../parser/types";
import { maskMessages, unmask } from "./mask";
import { nameVariants } from "./names";

const t0 = new Date(2026, 11, 7, 14, 0);
function msgs(...texts: [string, string][]): Message[] {
  return texts.map(([sender, text], i) => ({
    id: "m" + String(i + 1).padStart(4, "0"),
    timestamp: t0,
    sender,
    text,
    type: "user",
  }));
}

describe("이름 변형", () => {
  it("성 + 이름에서 이름만 형태를 만든다", () => {
    expect(nameVariants("이두희")).toEqual(["이두희", "두희"]);
    expect(nameVariants("남궁서하")).toEqual(["남궁서하", "서하"]);
    expect(nameVariants("두희(컴공)")).toEqual(["두희"]);
  });
});

describe("호칭·조사가 붙은 이름", () => {
  const senders = ["이두희", "탁예준"];
  const cases: [string, string][] = [
    ["두희야 이거 봐", "[팀원A]야 이거 봐"],
    ["두희가 할게", "[팀원A]가 할게"],
    ["두희는 PPT", "[팀원A]는 PPT"],
    ["예준이가 자료조사", "[팀원B]이가 자료조사"],
    ["예준아 출처 적어", "[팀원B]아 출처 적어"],
    ["예준님한테 물어봐", "[팀원B]님한테 물어봐"],
    ["이두희 선배님 감사합니다", "[팀원A] 선배님 감사합니다"],
    ["두희선배님이 하신대", "[팀원A]선배님이 하신대"],
    ["예준씨랑 같이", "[팀원B]씨랑 같이"],
    ["두희, 예준 둘 다 와", "[팀원A], [팀원B] 둘 다 와"],
  ];
  for (const [input, expected] of cases) {
    it(input, () => {
      const r = maskMessages(msgs(["이두희", input]), senders);
      expect(r.maskedMessages[0]!.text).toBe(expected);
    });
  }

  it("발신자 필드도 가명으로 바뀐다", () => {
    const r = maskMessages(msgs(["탁예준", "안녕"]), senders);
    expect(r.maskedMessages[0]!.sender).toBe("[팀원B]");
  });
});

describe("오탐 방지", () => {
  it("이름이 더 긴 단어의 일부면 가리지 않는다", () => {
    const r = maskMessages(msgs(["이두희", "두희망적이다"]), ["이두희"]);
    expect(r.maskedMessages[0]!.text).toBe("두희망적이다");
  });
  it("일반 단어와 같은 이름은 호칭/호격이 있어야 가린다", () => {
    const senders = ["김하나"];
    const r = maskMessages(
      msgs(["김하나", "하나만 더 하자"], ["김하나", "하나가 좋아"], ["김하나", "하나야 고마워"], ["김하나", "김하나 왔어"]),
      senders,
    );
    expect(r.maskedMessages.map((m) => m.text)).toEqual([
      "하나만 더 하자",
      "하나가 좋아",
      "[팀원A]야 고마워",
      "[팀원A] 왔어",
    ]);
  });
});

describe("정형 정보", () => {
  it.each([
    ["번호 010-0000-1234 로 연락", "번호 [전화1] 로 연락"],
    ["번호 01000001234", "번호 [전화1]"],
    ["번호 010 0000 1234", "번호 [전화1]"],
    ["메일 demo.user@example.com 으로", "메일 [이메일1] 으로"],
    ["학번 20269999 입니다", "학번 [학번1] 입니다"],
    ["국민은행 000000-00-000000 로 입금", "국민은행 [계좌1] 로 입금"],
    ["카카오뱅크 3333-00-0000000", "카카오뱅크 [계좌1]"],
  ])("%s", (input, expected) => {
    const r = maskMessages(msgs(["이두희", input]), ["이두희"]);
    expect(r.maskedMessages[0]!.text).toBe(expected);
  });

  it("같은 번호는 형식이 달라도 같은 기호로 바뀐다", () => {
    const r = maskMessages(msgs(["이두희", "010-0000-1234"], ["이두희", "01000001234"], ["이두희", "010-0000-9999"]), [
      "이두희",
    ]);
    expect(r.maskedMessages.map((m) => m.text)).toEqual(["[전화1]", "[전화1]", "[전화2]"]);
  });

  it("학번 자릿수는 설정 가능하다", () => {
    const r = maskMessages(msgs(["이두희", "학번 2026999"]), ["이두희"], { studentIdDigits: [7, 7] });
    expect(r.maskedMessages[0]!.text).toBe("학번 [학번1]");
  });
});

describe("일관된 치환과 복원", () => {
  it("같은 사람은 대화 전체에서 항상 같은 기호", () => {
    const senders = ["이두희", "탁예준", "변하람"];
    const r = maskMessages(
      msgs(["이두희", "하람아"], ["탁예준", "하람이가 해"], ["변하람", "응 내가"], ["이두희", "변하람 화이팅"]),
      senders,
    );
    const texts = r.maskedMessages.map((m) => m.text);
    expect(texts).toEqual(["[팀원C]아", "[팀원C]이가 해", "응 내가", "[팀원C] 화이팅"]);
    expect(r.maskedMessages[2]!.sender).toBe("[팀원C]");
  });

  it("unmask 는 대표 이름으로 되돌린다", () => {
    const r = maskMessages(msgs(["이두희", "두희야 010-0000-1234"]), ["이두희"]);
    expect(unmask(r.maskedMessages[0]!.text, r.mapping)).toBe("이두희야 010-0000-1234");
  });
});

describe("이름 후보 / 사용자 지정", () => {
  it("발신자가 아닌 교수님 이름은 후보로만 표시하고 가리지 않는다", () => {
    const r = maskMessages(msgs(["이두희", "남궁윤 교수님이 말씀하셨어"]), ["이두희"]);
    expect(r.maskedMessages[0]!.text).toBe("남궁윤 교수님이 말씀하셨어");
    const c = r.detections.filter((d) => d.status === "candidate");
    expect(c.map((d) => d.original)).toEqual(["남궁윤"]);
  });
  it("후보를 선택하면 가린다", () => {
    const r = maskMessages(msgs(["이두희", "남궁윤 교수님이 말씀하셨어"]), ["이두희"], { extraNames: ["남궁윤"] });
    expect(r.maskedMessages[0]!.text).toBe("[인물1] 교수님이 말씀하셨어");
  });
  it("사용자 지정 단어는 일괄 치환된다", () => {
    const r = maskMessages(msgs(["이두희", "한빛관 302호"], ["이두희", "한빛관에서 보자"]), ["이두희"], {
      customWords: ["한빛관"],
    });
    expect(r.maskedMessages.map((m) => m.text)).toEqual(["[지정1] 302호", "[지정1]에서 보자"]);
  });
  it("이미 치환한 구간은 다시 치환하지 않는다 (긴 것 우선)", () => {
    const r = maskMessages(msgs(["이두희", "이두희"]), ["이두희"], { customWords: ["두희"] });
    expect(r.maskedMessages[0]!.text).toBe("[팀원A]");
  });
});
