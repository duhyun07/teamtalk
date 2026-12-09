import type { Message } from "../parser/types";
import { TaskReducer } from "../domain/reducer";
import type { AnalysisResult, Issue } from "../domain/types";
import { chunkMessages, type Chunk } from "./chunk";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import { buildJsonSchema, validateEvents, type LlmEvent, type ValidationIssue } from "./schema";

/** 모델 호출 함수. (system, user, jsonSchema) → 원시 응답 텍스트 */
export type ChatFn = (system: string, user: string, jsonSchema: string) => Promise<{ text: string; finishReason?: string }>;

export interface ExtractProgress {
  chunk: number; // 처리 완료한 청크 수
  total: number;
  events: number;
  phase: "running" | "retry" | "done";
}

export interface ExtractOutput {
  result: AnalysisResult;
  events: (LlmEvent & { chunkIndex: number })[];
  validationIssues: ValidationIssue[];
  chunks: number;
  elapsedMs: number;
}

export async function runExtraction(opts: {
  maskedMessages: Message[];
  pseudonyms: string[];
  chat: ChatFn;
  chunkBudget?: number;
  onProgress?: (p: ExtractProgress) => void;
  signal?: AbortSignal;
}): Promise<ExtractOutput> {
  const started = performance.now();
  const timeOf = new Map(opts.maskedMessages.map((m) => [m.id, m.timestamp.getTime()]));
  const reducer = new TaskReducer((id) => timeOf.get(id));
  const chunks = chunkMessages(opts.maskedMessages, opts.chunkBudget ?? 1200);
  const allEvents: (LlmEvent & { chunkIndex: number })[] = [];
  const validationIssues: ValidationIssue[] = [];

  for (const chunk of chunks) {
    if (opts.signal?.aborted) throw new DOMException("분석이 취소되었습니다.", "AbortError");
    const events = await extractChunk(chunk, opts.pseudonyms, reducer, opts.chat, validationIssues, () =>
      opts.onProgress?.({ chunk: chunk.index, total: chunks.length, events: allEvents.length, phase: "retry" }),
    );
    reducer.applyAll(events);
    allEvents.push(...events.map((e) => ({ ...e, chunkIndex: chunk.index })));
    opts.onProgress?.({ chunk: chunk.index + 1, total: chunks.length, events: allEvents.length, phase: "running" });
  }

  const issues: Issue[] = validationIssues.map((v) => ({
    kind: "validation",
    text: `${v.chunkIndex + 1}번째 구간: ${v.reason}`,
    evidence: evidenceOf(v.raw),
  }));
  opts.onProgress?.({ chunk: chunks.length, total: chunks.length, events: allEvents.length, phase: "done" });
  return {
    result: reducer.result(issues),
    events: allEvents,
    validationIssues,
    chunks: chunks.length,
    elapsedMs: performance.now() - started,
  };
}

function evidenceOf(raw: unknown): string[] {
  const ev = (raw as { evidence?: unknown })?.evidence;
  return Array.isArray(ev) ? ev.filter((x): x is string => typeof x === "string" && /^m\d{4}$/.test(x)) : [];
}

async function extractChunk(
  chunk: Chunk,
  pseudonyms: string[],
  reducer: TaskReducer,
  chat: ChatFn,
  issuesOut: ValidationIssue[],
  onRetry: () => void,
): Promise<LlmEvent[]> {
  const ids = chunk.messages.map((m) => m.id);
  const schema = buildJsonSchema(pseudonyms, ids);
  const user = buildUserPrompt(chunk, pseudonyms, reducer.summary());
  let lastIssues: ValidationIssue[] = [];
  // 최대 1번 재시도
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) onRetry();
    let text: string;
    try {
      const r = await chat(SYSTEM_PROMPT, user, schema);
      text = r.text;
      if (r.finishReason === "length") {
        lastIssues = [{ chunkIndex: chunk.index, reason: "응답이 길이 제한으로 잘림", raw: text.slice(-300) }];
        continue;
      }
    } catch (e) {
      lastIssues = [{ chunkIndex: chunk.index, reason: "모델 호출 오류: " + String(e), raw: null }];
      continue;
    }
    const v = validateEvents(text, pseudonyms, ids, chunk.index);
    if (v.ok) {
      issuesOut.push(...v.issues);
      return v.events;
    }
    lastIssues = v.issues;
  }
  issuesOut.push(...lastIssues);
  return [];
}

/** WebLLM 엔진으로 ChatFn 만들기 */
export function webllmChat(engine: {
  chat: { completions: { create: (req: never) => Promise<unknown> } };
}): ChatFn {
  return async (system, user, jsonSchema) => {
    const req = {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0,
      max_tokens: 1000,
      // 확인: chat_completion.d.ts ResponseFormat — schema 는 문자열, type 은 json_object 여야 함
      response_format: { type: "json_object", schema: jsonSchema },
      // 확인: chat_completion.d.ts extra_body.enable_thinking=false → 빈 <think></think> 를 미리 넣어 thinking 생략
      extra_body: { enable_thinking: false },
      stream: false,
    };
    const res = (await engine.chat.completions.create(req as never)) as {
      choices: { message: { content: string | null }; finish_reason?: string }[];
    };
    const c = res.choices[0];
    return { text: c?.message.content ?? "", finishReason: c?.finish_reason };
  };
}
