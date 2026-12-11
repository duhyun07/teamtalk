import type { Message } from "../parser/types";
import { TaskReducer } from "../domain/reducer";
import type { AnalysisResult, Issue } from "../domain/types";
import { chunkMessages, type Chunk } from "./chunk";
import { buildUserPrompt, SYSTEM_PROMPT } from "./prompt";
import { buildJsonSchema, validateEvents, type LlmEvent, type ValidationIssue } from "./schema";

/** 모델 호출 함수. (system, user, jsonSchema, onDelta) → 원시 응답 텍스트 */
export type ChatFn = (
  system: string,
  user: string,
  jsonSchema: string,
  onDelta?: (generatedChunks: number) => void,
) => Promise<{ text: string; finishReason?: string; promptTokens?: number; completionTokens?: number }>;

export interface ExtractProgress {
  chunk: number; // 처리 완료한 청크 수
  total: number;
  events: number;
  phase: "running" | "retry" | "done";
  /** 현재 구간에서 생성한 스트림 조각 수 (대략 토큰 수) */
  generated?: number;
  /** 현재 구간 시작 후 경과 ms */
  chunkElapsedMs?: number;
  /** 재시도 중이면 그 이유 */
  retryReason?: string;
}

const LOG = (...a: unknown[]) => console.info("[팀톡]", ...a);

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
  const chunks = chunkMessages(opts.maskedMessages, opts.chunkBudget ?? 2000);
  const allEvents: (LlmEvent & { chunkIndex: number })[] = [];
  const validationIssues: ValidationIssue[] = [];

  LOG(`구간 ${chunks.length}개로 분할`, chunks.map((c) => `${c.messages.length}개/${c.tokens}tok(추정)`));
  for (const chunk of chunks) {
    if (opts.signal?.aborted) throw new DOMException("분석이 취소되었습니다.", "AbortError");
    const chunkStart = performance.now();
    let phase: ExtractProgress["phase"] = "running";
    let retryReason: string | undefined;
    const report = (generated?: number) =>
      opts.onProgress?.({
        chunk: chunk.index,
        total: chunks.length,
        events: allEvents.length,
        phase,
        generated,
        chunkElapsedMs: performance.now() - chunkStart,
        retryReason,
      });
    report(0);
    const events = await extractChunk(
      chunk,
      opts.pseudonyms,
      reducer,
      opts.chat,
      validationIssues,
      (reason) => {
        phase = "retry";
        retryReason = reason;
        report(0);
      },
      report,
    );
    LOG(`구간 ${chunk.index + 1}/${chunks.length} 완료: 이벤트 ${events.length}개, ${Math.round(performance.now() - chunkStart)}ms`);
    reducer.applyAll(events);
    allEvents.push(...events.map((e) => ({ ...e, chunkIndex: chunk.index })));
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
  const r = raw as { evidence?: unknown; ev?: unknown } | null;
  const ev = r?.evidence ?? r?.ev;
  return Array.isArray(ev) ? ev.filter((x): x is string => typeof x === "string" && /^m\d{4}$/.test(x)) : [];
}

async function extractChunk(
  chunk: Chunk,
  pseudonyms: string[],
  reducer: TaskReducer,
  chat: ChatFn,
  issuesOut: ValidationIssue[],
  onRetry: (reason: string) => void,
  onDelta: (n: number) => void,
): Promise<LlmEvent[]> {
  const ids = chunk.messages.map((m) => m.id);
  const schema = buildJsonSchema(); // 항상 동일 → WebLLM 이 문법 컴파일 결과 재사용
  const user = buildUserPrompt(chunk, pseudonyms, reducer.summary());
  let lastIssues: ValidationIssue[] = [];
  // 최대 1번 재시도
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) onRetry(lastIssues[0]?.reason ?? "다시 시도");
    let r: Awaited<ReturnType<ChatFn>>;
    try {
      r = await chat(SYSTEM_PROMPT, user, schema, onDelta);
    } catch (e) {
      console.error("[팀톡] 모델 호출 오류", e);
      lastIssues = [{ chunkIndex: chunk.index, reason: "모델 호출 오류: " + String(e), raw: null }];
      // 컨텍스트 초과 같은 오류는 재시도해도 같으므로 바로 중단
      if (/context|prompt.*(long|exceed)|exceed/i.test(String(e))) break;
      continue;
    }
    LOG(`구간 ${chunk.index + 1} 응답`, { finish: r.finishReason, prompt: r.promptTokens, completion: r.completionTokens });
    LOG(r.text.slice(0, 2000));
    const v = validateEvents(r.text, pseudonyms, ids, chunk.index);
    const cutReason =
      r.finishReason === "timeout" ? "시간 제한 초과" : r.finishReason === "length" ? "응답 길이 제한 도달" : null;
    if (v.ok && (!v.partial || v.events.length > 0)) {
      // 잘린 응답이라도 완성된 이벤트가 있으면 재시도하지 않고 그만큼만 사용 (시간 절약)
      issuesOut.push(...v.issues);
      if (v.partial || cutReason) {
        issuesOut.push({
          chunkIndex: chunk.index,
          reason: `${cutReason ?? "응답이 잘림"}: 완성된 이벤트 ${v.events.length}개만 사용 (뒤쪽 일부 누락 가능)`,
          raw: null,
        });
      }
      return v.events;
    }
    lastIssues = cutReason
      ? [{ chunkIndex: chunk.index, reason: `${cutReason}로 쓸 수 있는 결과 없음`, raw: r.text.slice(-300) }]
      : v.issues.length
        ? v.issues
        : [{ chunkIndex: chunk.index, reason: "JSON 형식 오류", raw: r.text.slice(0, 300) }];
  }
  issuesOut.push(...lastIssues);
  return [];
}

/** 한 구간 생성 시간 제한. 넘으면 생성을 중단하고 그때까지 완성된 이벤트만 사용 */
const CHUNK_TIMEOUT_MS = 180_000;

interface StreamChunk {
  choices: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

/** WebLLM 엔진으로 ChatFn 만들기 (스트리밍: 진행 상황 표시 + 시간 제한) */
export function webllmChat(engine: {
  chat: { completions: { create: (req: never) => Promise<unknown> } };
  interruptGenerate: () => void;
}): ChatFn {
  return async (system, user, jsonSchema, onDelta) => {
    const req = {
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      temperature: 0,
      max_tokens: 700,
      // 확인: chat_completion.d.ts ResponseFormat — schema 는 문자열, type 은 json_object 여야 함
      response_format: { type: "json_object", schema: jsonSchema },
      // 확인: chat_completion.d.ts extra_body.enable_thinking=false → 빈 <think></think> 를 미리 넣어 thinking 생략
      extra_body: { enable_thinking: false },
      stream: true,
      stream_options: { include_usage: true },
    };
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      engine.interruptGenerate();
    }, CHUNK_TIMEOUT_MS);
    try {
      const stream = (await engine.chat.completions.create(req as never)) as AsyncIterable<StreamChunk>;
      let text = "";
      let n = 0;
      let finishReason: string | undefined;
      let usage: StreamChunk["usage"];
      for await (const c of stream) {
        const ch = c.choices[0];
        if (ch?.delta?.content) {
          text += ch.delta.content;
          n++;
          if (n % 8 === 0) onDelta?.(n);
        }
        if (ch?.finish_reason) finishReason = ch.finish_reason;
        if (c.usage) usage = c.usage;
      }
      onDelta?.(n);
      return {
        text,
        finishReason: timedOut ? "timeout" : finishReason,
        promptTokens: usage?.prompt_tokens,
        completionTokens: usage?.completion_tokens,
      };
    } finally {
      clearTimeout(timer);
    }
  };
}
