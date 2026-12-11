import { z } from "zod";

export const STATUS_VALUES = ["not_started", "in_progress", "done", "reopened", "needs_check"] as const;
export type EventStatus = (typeof STATUS_VALUES)[number];

export const EVENT_TYPES = [
  "task_proposed",
  "task_assigned",
  "owner_changed",
  "status_changed",
  "deadline_set",
  "task_cancelled",
  "decision",
  "open_question",
] as const;

/**
 * 이번 청크에서 허용되는 가명과 메시지 ID로 zod 스키마를 만든다.
 * owner/from/to 는 실제 가명만, evidence 는 이 청크의 메시지 ID만 허용.
 */
export function buildEventSchema(pseudonyms: string[], msgIds: string[]) {
  const P = z.enum(pseudonyms as [string, ...string[]]);
  const E = z.array(z.enum(msgIds as [string, ...string[]])).min(1);
  const ref = z.string().trim().min(1).max(60);
  const title = z.string().trim().min(1).max(60);
  return z.discriminatedUnion("type", [
    z.object({ type: z.literal("task_proposed"), taskRef: ref, title, owner: P.optional(), evidence: E }),
    z.object({ type: z.literal("task_assigned"), taskRef: ref, title, owner: P, evidence: E }),
    z.object({ type: z.literal("owner_changed"), taskRef: ref, from: P.optional(), to: P, evidence: E }),
    z.object({ type: z.literal("status_changed"), taskRef: ref, status: z.enum(STATUS_VALUES), evidence: E }),
    z.object({ type: z.literal("deadline_set"), taskRef: ref, dateExpression: z.string().trim().min(1).max(40), evidence: E }),
    z.object({ type: z.literal("task_cancelled"), taskRef: ref, evidence: E }),
    z.object({
      type: z.literal("decision"),
      summary: z.string().trim().min(1).max(120),
      kind: z.enum(["proposal", "confirmed", "cancelled"]),
      evidence: E,
    }),
    z.object({ type: z.literal("open_question"), question: z.string().trim().min(1).max(120), evidence: E }),
  ]);
}

export type LlmEvent = z.infer<ReturnType<typeof buildEventSchema>>;

/** 근거 메시지(시각 포함)가 붙은 검증 완료 이벤트 */
export type ValidatedEvent = LlmEvent & { chunkIndex: number; at: number /* 근거 첫 메시지 timestamp ms */ };

/**
 * 모델 출력용 "압축 형식" (속도 최적화).
 * 소형 모델은 출력 토큰 수가 곧 시간이므로, 키를 짧게 하고 사람은 글자(A, B…)로만 쓰게 한다.
 * 코드가 이를 LlmEvent(명세의 Event 타입)로 변환한 뒤 zod 로 검증한다.
 *
 *   {"t":"assign","task":"PPT 제작","who":"A","ev":["m0012"]}
 *
 * t: propose | assign | owner | status | deadline | cancel | decision | question
 */
export const WIRE_STATUS = { todo: "not_started", doing: "in_progress", done: "done", reopen: "reopened", check: "needs_check" } as const;
export const WIRE_KIND = { propose: "proposal", confirm: "confirmed", cancel: "cancelled" } as const;

/** "[팀원A]" → "A" */
export function letterOf(pseudonym: string): string {
  return /^\[팀원([A-Z]+)\]$/.exec(pseudonym)?.[1] ?? pseudonym;
}

/**
 * WebLLM response_format 용 JSON schema (문자열로 넘김).
 * 확인: @mlc-ai/web-llm 0.2.89 lib/openai_api_protocols/chat_completion.d.ts
 *   ResponseFormat { type: "json_object", schema?: string }
 * 내부적으로 xgrammar(@mlc-ai/web-xgrammar 0.1.27)가 문법을 컴파일한다.
 *
 * 주의 (GrammarMatcherInitError: Aborted() 재현·수정):
 *  - maxLength/minLength/maxItems 는 문법 규칙으로 펼쳐져 컴파일 1회에 wasm 메모리 약 700MB 를 쓰고,
 *    구간마다 스키마가 달라 매번 새로 컴파일되면 4번째 구간에서 메모리 한도를 넘어 Aborted() 가 났다.
 *  - 참여자 수가 다른 스키마도 서로 다른 문법이라, 앱을 끄지 않고 여러 파일을 분석하면 같은 문제가 났다.
 *  - 그래서 스키마를 완전히 고정했다: 길이·개수 제한 없음, 사람·메시지 ID 는 enum 대신 패턴,
 *    이벤트 종류별 anyOf 대신 평평한 객체 하나 (컴파일 메모리 약 570MB → 170MB, 1.2초 → 0.3초).
 *    → 앱 실행 중 한 번만 컴파일되고 WebLLM 이 재사용한다.
 *  - 종류별 필수 필드, 실제 참여자, 그 구간의 메시지 ID, 길이는 출력 후 zod(buildEventSchema)와 fromWire 로 강제한다.
 *  - 회귀 테스트: src/llm/grammar.test.ts (QWEN_VOCAB 필요)
 */
export function buildJsonSchema(): string {
  const who = { type: "string", pattern: "^[A-Z]{1,2}$" };
  const schema = {
    type: "object",
    properties: {
      events: {
        type: "array",
        items: {
          type: "object",
          properties: {
            t: { type: "string", enum: ["propose", "assign", "owner", "status", "deadline", "cancel", "decision", "question"] },
            task: { type: "string" },
            who,
            from: who,
            s: { type: "string", enum: Object.keys(WIRE_STATUS) },
            when: { type: "string" },
            text: { type: "string" },
            k: { type: "string", enum: Object.keys(WIRE_KIND) },
            ev: { type: "array", items: { type: "string", pattern: "^m[0-9]{4}$" } },
          },
          required: ["t", "ev"],
          additionalProperties: false,
        },
      },
    },
    required: ["events"],
    additionalProperties: false,
  };
  return JSON.stringify(schema);
}

/** 문법에서 길이 제한을 뺐으므로, 긴 문자열은 거부하지 않고 잘라서 쓴다 */
function clip(x: unknown, n: number): unknown {
  return typeof x === "string" ? x.trim().slice(0, n) : x;
}

/** 압축 형식 → 명세의 Event 형태. 모르는 형식은 그대로 두어 zod 검증에서 걸러지게 한다. */
export function fromWire(item: unknown, pseudonyms: string[]): unknown {
  if (!item || typeof item !== "object") return item;
  const w = item as Record<string, unknown>;
  const toP = (x: unknown) => {
    if (typeof x !== "string") return undefined;
    return pseudonyms.find((p) => letterOf(p) === x || p === x) ?? x;
  };
  const task = typeof w.task === "string" ? (clip(w.task, 40) as string) : undefined;
  const evidence = Array.isArray(w.ev) ? w.ev.slice(0, 4) : w.ev;
  switch (w.t) {
    case "propose":
      return { type: "task_proposed", taskRef: task, title: task, owner: toP(w.who), evidence };
    case "assign":
      return { type: "task_assigned", taskRef: task, title: task, owner: toP(w.who), evidence };
    case "owner":
      return { type: "owner_changed", taskRef: task, from: toP(w.from), to: toP(w.who), evidence };
    case "status":
      return { type: "status_changed", taskRef: task, status: WIRE_STATUS[w.s as keyof typeof WIRE_STATUS] ?? w.s, evidence };
    case "deadline":
      return { type: "deadline_set", taskRef: task, dateExpression: clip(w.when, 30), evidence };
    case "cancel":
      return { type: "task_cancelled", taskRef: task, evidence };
    case "decision":
      return { type: "decision", summary: clip(w.text, 80), kind: WIRE_KIND[w.k as keyof typeof WIRE_KIND] ?? w.k, evidence };
    case "question":
      return { type: "open_question", question: clip(w.text, 80), evidence };
    default:
      return item; // 이미 전체 형식이면 그대로
  }
}

export interface ValidationIssue {
  chunkIndex: number;
  reason: string;
  raw: unknown;
}

/**
 * LLM 원시 출력(JSON 문자열)을 검증한다.
 * - JSON 파싱 실패 → 전체 실패(재시도 대상)
 * - 개별 이벤트가 스키마 불통과 → 그 이벤트만 버리고 issues 에 기록
 */
export function validateEvents(
  rawText: string,
  pseudonyms: string[],
  msgIds: string[],
  chunkIndex: number,
): { ok: boolean; partial: boolean; events: LlmEvent[]; issues: ValidationIssue[] } {
  let parsed: unknown;
  let partial = false;
  const clean = stripThinking(rawText);
  try {
    parsed = JSON.parse(clean);
  } catch {
    // 길이 제한·시간 제한으로 잘린 응답: 끝까지 완성된 이벤트만 살린다
    const salvaged = salvageEvents(clean);
    if (salvaged === null) {
      return { ok: false, partial: false, events: [], issues: [{ chunkIndex, reason: "JSON 형식이 아님", raw: rawText.slice(0, 500) }] };
    }
    parsed = { events: salvaged };
    partial = true;
  }
  const arr = (parsed as { events?: unknown })?.events;
  if (!Array.isArray(arr)) {
    return { ok: false, partial: false, events: [], issues: [{ chunkIndex, reason: "events 배열이 없음", raw: parsed }] };
  }
  const schema = buildEventSchema(pseudonyms, msgIds);
  const events: LlmEvent[] = [];
  const issues: ValidationIssue[] = [];
  for (const wire of arr) {
    const item = fromWire(wire, pseudonyms);
    // undefined 필드 제거 (선택 필드가 비었을 때)
    const clean = item && typeof item === "object" ? Object.fromEntries(Object.entries(item).filter(([, v]) => v !== undefined)) : item;
    const r = schema.safeParse(clean);
    if (r.success) {
      // 근거 중복 제거
      events.push({ ...r.data, evidence: [...new Set(r.data.evidence)] } as LlmEvent);
    } else {
      const ids = (clean as { evidence?: unknown })?.evidence;
      const badId = Array.isArray(ids) && ids.some((id) => !msgIds.includes(String(id)));
      issues.push({
        chunkIndex,
        reason: badId ? "존재하지 않는 메시지 ID를 근거로 사용" : "스키마 불일치: " + r.error.issues[0]?.message,
        raw: wire,
      });
    }
  }
  return { ok: true, partial, events, issues };
}

/**
 * 잘린 JSON 에서 "events" 배열의 완성된 객체만 꺼낸다. 하나도 없으면 null.
 * 문자열 안의 괄호는 무시한다.
 */
export function salvageEvents(text: string): unknown[] | null {
  const m = /"events"\s*:\s*\[/.exec(text);
  if (!m) return null;
  const out: unknown[] = [];
  let depth = 0;
  let inStr = false;
  let esc = false;
  let objStart = -1;
  for (let i = m.index + m[0].length; i < text.length; i++) {
    const c = text[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") {
      if (depth === 0) objStart = i;
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0 && objStart >= 0) {
        try {
          out.push(JSON.parse(text.slice(objStart, i + 1)));
        } catch {
          /* 깨진 객체는 건너뜀 */
        }
        objStart = -1;
      }
    } else if (c === "]" && depth === 0) break;
  }
  return out;
}

/** 혹시 남아 있는 <think>...</think> 블록 제거 */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
