import type { Message } from "../parser/types";
import { buildNameDictionary, findNameCandidates, findNames } from "./names";
import { findPatterns, type PatternType } from "./patterns";

export type DetectionType = "name" | "phone" | "email" | "studentId" | "account" | "other_name" | "custom";

export interface Detection {
  id: string; // `${msgId}:${start}`
  msgId: string;
  type: DetectionType;
  original: string;
  replacement: string; // candidate 인 경우 가렸을 때의 기호 예상값이 아니라 ""
  start: number; // 원문 text 기준
  end: number;
  status: "masked" | "candidate";
}

export interface MaskOptions {
  /** 학번으로 볼 숫자 자릿수 범위 */
  studentIdDigits?: [number, number];
  /** 사용자가 가리기로 선택한 이름 후보 (발신자 아닌 사람) */
  extraNames?: string[];
  /** 사용자 지정 단어 */
  customWords?: string[];
}

export interface MaskResult {
  maskedMessages: Message[];
  /** 원문 → 가명. 같은 사람의 변형(이두희, 두희)은 같은 가명 */
  mapping: Map<string, string>;
  detections: Detection[];
  /** 가명 → 화면 표시용 대표 원문 */
  reverse: Map<string, string>;
  /** 이번 대화의 발신자 가명 목록 (LLM 스키마 enum 용) */
  pseudonyms: string[];
}

const TYPE_TOKEN: Record<PatternType, string> = {
  phone: "전화",
  email: "이메일",
  studentId: "학번",
  account: "계좌",
};

const TYPE_PRIORITY: Record<DetectionType, number> = {
  custom: 0,
  email: 1,
  account: 2,
  phone: 3,
  name: 4,
  other_name: 5,
  studentId: 6,
};

function letterLabel(i: number): string {
  // 0 → A, 25 → Z, 26 → AA
  let s = "";
  let n = i;
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

interface Span {
  start: number;
  end: number;
  type: DetectionType;
  original: string;
  key: string; // 같은 대상 묶음 키 (사람 이름은 대표 이름)
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** 겹치는 구간: 긴 것 우선, 같은 길이면 유형 우선순위, 그다음 앞쪽 */
function selectNonOverlapping(spans: Span[]): Span[] {
  const sorted = [...spans].sort(
    (a, b) => b.end - b.start - (a.end - a.start) || TYPE_PRIORITY[a.type] - TYPE_PRIORITY[b.type] || a.start - b.start,
  );
  const taken: Span[] = [];
  for (const s of sorted) {
    if (taken.some((t) => s.start < t.end && t.start < s.end)) continue;
    taken.push(s);
  }
  return taken.sort((a, b) => a.start - b.start);
}

export function maskMessages(messages: Message[], senders: string[], options: MaskOptions = {}): MaskResult {
  const mapping = new Map<string, string>();
  const reverse = new Map<string, string>();
  const tokenFor = new Map<string, string>(); // key → token
  const counters: Record<string, number> = {};

  const assign = (key: string, token: string, display: string) => {
    tokenFor.set(key, token);
    if (!reverse.has(token)) reverse.set(token, display);
  };

  // 1. 발신자 사전 (발신자 순서대로 팀원A, B, ...)
  senders.forEach((s, i) => assign("person:" + s, `[팀원${letterLabel(i)}]`, s));
  const pseudonyms = senders.map((s) => tokenFor.get("person:" + s)!);
  const dict = buildNameDictionary(senders);
  for (const e of dict) mapping.set(e.variant, tokenFor.get("person:" + e.person)!);

  // 추가 이름(사용자가 선택한 후보)
  const extraNames = [...new Set(options.extraNames ?? [])].filter((n) => n && !mapping.has(n));
  extraNames.forEach((n, i) => {
    assign("other:" + n, `[인물${i + 1}]`, n);
    mapping.set(n, `[인물${i + 1}]`);
  });
  const extraDict = buildNameDictionary(extraNames).map((e) => ({ ...e, strict: false }));

  const customWords = [...new Set(options.customWords ?? [])].filter((w) => w.trim().length > 0);
  customWords.forEach((w, i) => {
    assign("custom:" + w, `[지정${i + 1}]`, w);
    mapping.set(w, `[지정${i + 1}]`);
  });

  const tokenForPattern = (type: PatternType, value: string): string => {
    const norm = type === "phone" || type === "account" ? value.replace(/\D/g, "") : value.toLowerCase();
    const key = `${type}:${norm}`;
    let tok = tokenFor.get(key);
    if (!tok) {
      counters[type] = (counters[type] ?? 0) + 1;
      tok = `[${TYPE_TOKEN[type]}${counters[type]}]`;
      assign(key, tok, value);
    }
    mapping.set(value, tok);
    return tok;
  };

  const detections: Detection[] = [];
  const maskedMessages: Message[] = messages.map((msg) => {
    const maskedSender = msg.sender ? (tokenFor.get("person:" + msg.sender) ?? msg.sender) : msg.sender;
    if (msg.type !== "user") {
      return { ...msg, sender: maskedSender };
    }
    const text = msg.text;
    const spans: Span[] = [];

    for (const w of customWords) {
      for (const m of text.matchAll(new RegExp(escapeRe(w), "g"))) {
        spans.push({ start: m.index, end: m.index + w.length, type: "custom", original: w, key: "custom:" + w });
      }
    }
    for (const n of findNames(text, dict)) {
      spans.push({ start: n.start, end: n.end, type: "name", original: n.variant, key: "person:" + n.person });
    }
    for (const n of findNames(text, extraDict)) {
      spans.push({ start: n.start, end: n.end, type: "other_name", original: n.variant, key: "other:" + n.person });
    }
    for (const p of findPatterns(text, options.studentIdDigits)) {
      spans.push({ start: p.start, end: p.end, type: p.type, original: p.value, key: "pattern" });
    }

    const chosen = selectNonOverlapping(spans);
    let out = "";
    let cursor = 0;
    for (const s of chosen) {
      const token =
        s.key === "pattern" ? tokenForPattern(s.type as PatternType, s.original) : tokenFor.get(s.key)!;
      out += text.slice(cursor, s.start) + token;
      cursor = s.end;
      detections.push({
        id: `${msg.id}:${s.start}`,
        msgId: msg.id,
        type: s.type,
        original: s.original,
        replacement: token,
        start: s.start,
        end: s.end,
        status: "masked",
      });
    }
    out += text.slice(cursor);

    // 4. 이름 후보 (가리지 않음, 가린 구간과 겹치면 제외)
    for (const c of findNameCandidates(text)) {
      if (chosen.some((s) => c.start < s.end && s.start < c.end)) continue;
      if (mapping.has(c.name)) continue;
      detections.push({
        id: `${msg.id}:${c.start}`,
        msgId: msg.id,
        type: "other_name",
        original: c.name,
        replacement: "",
        start: c.start,
        end: c.end,
        status: "candidate",
      });
    }

    return { ...msg, sender: maskedSender, text: out };
  });

  return { maskedMessages, mapping, detections, reverse, pseudonyms };
}

const TOKEN_RE = /\[(?:팀원[A-Z]+|인물\d+|지정\d+|전화\d+|이메일\d+|학번\d+|계좌\d+)\]/g;

/** 가명 → 원문 복원. mapping(원문→가명)을 받아 각 가명의 첫 번째(대표) 원문으로 되돌린다. */
export function unmask(text: string, mapping: Map<string, string>): string {
  const rev = new Map<string, string>();
  for (const [orig, tok] of mapping) if (!rev.has(tok)) rev.set(tok, orig);
  return text.replace(TOKEN_RE, (t) => rev.get(t) ?? t);
}

export function unmaskWith(text: string, reverse: Map<string, string>): string {
  return text.replace(TOKEN_RE, (t) => reverse.get(t) ?? t);
}

export const MASK_TOKEN_RE = TOKEN_RE;
