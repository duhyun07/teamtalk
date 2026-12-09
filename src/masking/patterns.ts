/** 정형 개인정보 정규식 */

export type PatternType = "phone" | "email" | "studentId" | "account";

export interface PatternMatch {
  type: PatternType;
  start: number;
  end: number;
  value: string;
}

const BANKS = [
  "카카오뱅크", "카뱅", "토스뱅크", "토스", "케이뱅크", "국민", "KB", "신한", "우리", "하나", "농협", "NH", "기업", "IBK",
  "새마을금고", "새마을", "우체국", "수협", "SC제일", "제일", "씨티", "부산", "대구", "경남", "광주", "전북", "제주", "신협",
];

const PHONE = /(?<![\d-])(?:01[016789](?:[-.\s]?\d{3,4})[-.\s]?\d{4}|0(?:2|[3-6]\d)-\d{3,4}-\d{4})(?![\d])/g;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const ACCOUNT = new RegExp(
  `(?:${BANKS.sort((a, b) => b.length - a.length).join("|")})(?:은행)?\\s*(?:계좌(?:번호)?)?\\s*[:：]?\\s*(\\d[\\d-]{7,20}\\d)`,
  "g",
);

export function findPatterns(text: string, studentIdDigits: [number, number] = [8, 10]): PatternMatch[] {
  const out: PatternMatch[] = [];
  for (const m of text.matchAll(PHONE)) {
    out.push({ type: "phone", start: m.index, end: m.index + m[0].length, value: m[0] });
  }
  for (const m of text.matchAll(EMAIL)) {
    out.push({ type: "email", start: m.index, end: m.index + m[0].length, value: m[0] });
  }
  for (const m of text.matchAll(ACCOUNT)) {
    const num = m[1]!;
    const start = m.index + m[0].lastIndexOf(num);
    out.push({ type: "account", start, end: start + num.length, value: num });
  }
  const [lo, hi] = studentIdDigits;
  const sid = new RegExp(`(?<![\\d-])\\d{${lo},${hi}}(?![\\d-])`, "g");
  for (const m of text.matchAll(sid)) {
    out.push({ type: "studentId", start: m.index, end: m.index + m[0].length, value: m[0] });
  }
  return out;
}
