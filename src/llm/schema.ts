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
 * WebLLM response_format 용 JSON schema (문자열로 넘김).
 * 확인: @mlc-ai/web-llm 0.2.89 lib/openai_api_protocols/chat_completion.d.ts
 *   ResponseFormat { type: "json_object", schema?: string }
 * 내부적으로 xgrammar 가 문법 제약을 건다. 너무 복잡한 스키마는 소형 모델에 불리하므로 단순하게 유지.
 */
export function buildJsonSchema(pseudonyms: string[], msgIds: string[], maxEvents = 12): string {
  const P = { type: "string", enum: pseudonyms };
  const E = { type: "array", items: { type: "string", enum: msgIds }, minItems: 1, maxItems: 4 };
  const S = (maxLength: number) => ({ type: "string", minLength: 1, maxLength });
  const obj = (type: string, props: Record<string, unknown>, required: string[]) => ({
    type: "object",
    properties: { type: { const: type }, ...props, evidence: E },
    required: ["type", ...required, "evidence"],
    additionalProperties: false,
  });
  const schema = {
    type: "object",
    properties: {
      events: {
        type: "array",
        maxItems: maxEvents,
        items: {
          anyOf: [
            obj("task_proposed", { taskRef: S(40), title: S(40), owner: P }, ["taskRef", "title"]),
            obj("task_assigned", { taskRef: S(40), title: S(40), owner: P }, ["taskRef", "title", "owner"]),
            obj("owner_changed", { taskRef: S(40), from: P, to: P }, ["taskRef", "to"]),
            obj("status_changed", { taskRef: S(40), status: { type: "string", enum: [...STATUS_VALUES] } }, [
              "taskRef",
              "status",
            ]),
            obj("deadline_set", { taskRef: S(40), dateExpression: S(30) }, ["taskRef", "dateExpression"]),
            obj("task_cancelled", { taskRef: S(40) }, ["taskRef"]),
            obj("decision", { summary: S(80), kind: { type: "string", enum: ["proposal", "confirmed", "cancelled"] } }, [
              "summary",
              "kind",
            ]),
            obj("open_question", { question: S(80) }, ["question"]),
          ],
        },
      },
    },
    required: ["events"],
    additionalProperties: false,
  };
  return JSON.stringify(schema);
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
): { ok: boolean; events: LlmEvent[]; issues: ValidationIssue[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripThinking(rawText));
  } catch {
    return { ok: false, events: [], issues: [{ chunkIndex, reason: "JSON 형식이 아님", raw: rawText.slice(0, 500) }] };
  }
  const arr = (parsed as { events?: unknown })?.events;
  if (!Array.isArray(arr)) {
    return { ok: false, events: [], issues: [{ chunkIndex, reason: "events 배열이 없음", raw: parsed }] };
  }
  const schema = buildEventSchema(pseudonyms, msgIds);
  const events: LlmEvent[] = [];
  const issues: ValidationIssue[] = [];
  for (const item of arr) {
    const r = schema.safeParse(item);
    if (r.success) {
      // 근거 중복 제거
      events.push({ ...r.data, evidence: [...new Set(r.data.evidence)] } as LlmEvent);
    } else {
      const ids = (item as { evidence?: unknown })?.evidence;
      const badId = Array.isArray(ids) && ids.some((id) => !msgIds.includes(String(id)));
      issues.push({
        chunkIndex,
        reason: badId ? "존재하지 않는 메시지 ID를 근거로 사용" : "스키마 불일치: " + r.error.issues[0]?.message,
        raw: item,
      });
    }
  }
  return { ok: true, events, issues };
}

/** 혹시 남아 있는 <think>...</think> 블록 제거 */
export function stripThinking(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}
