import type { Message } from "../parser/types";

/**
 * 토큰 수 추정. Qwen3 토크나이저(tokenizer.json)로 데모·실제 대화 프롬프트를 실제로 세어
 * 글자 종류별 계수를 최소제곱으로 맞춘 값 (전체 합 오차 약 0.2%, 줄 단위 오차 p95 약 34%).
 * 숫자는 한 자리씩 토큰이 되므로 계수가 크다. 안전하게 10% 여유를 더한다.
 */
export function estimateTokens(text: string): number {
  let h = 0, j = 0, d = 0, a = 0, sp = 0, o = 0;
  for (const ch of text) {
    if (ch >= "가" && ch <= "힣") h++;
    else if (ch >= "㄰" && ch <= "㆏") j++;
    else if (ch >= "0" && ch <= "9") d++;
    else if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z")) a++;
    else if (ch === " " || ch === "\n" || ch === "\t") sp++;
    else o++;
  }
  return Math.ceil((h * 0.61 + j * 1.15 + d * 1.38 + a * 0.4 + sp * 0.63 + o * 0.47) * 1.1);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** `[m0012 | 12/08 14:03 | [팀원A]] 내용` */
/** 한 메시지가 AI 입력에서 차지할 수 있는 최대 토큰(추정). 붙여 넣은 긴 문서는 앞부분만 넣는다. */
export const MAX_MESSAGE_TOKENS = 350;

export function capMessage(text: string, maxTokens = MAX_MESSAGE_TOKENS): { text: string; cut: boolean } {
  if (estimateTokens(text) <= maxTokens) return { text, cut: false };
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (estimateTokens(text.slice(0, mid)) <= maxTokens) lo = mid;
    else hi = mid - 1;
  }
  return { text: text.slice(0, lo) + " …(긴 메시지라 이하 생략)", cut: true };
}

export function formatLine(m: Message): string {
  const d = m.timestamp;
  const ts = `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // 데이터 블록 구분자를 대화 안에서 흉내 내지 못하게 무력화
  const body = capMessage(m.text).text.replace(/\n/g, " / ").replace(/<\/?\s*대화\s*>/g, "(대화)");
  return `[${m.id} | ${ts} | ${m.sender}] ${body}`;
}

export interface Chunk {
  index: number;
  messages: Message[];
  lines: string[];
  tokens: number;
}

/**
 * 업무 정보가 없는 순수 잡담 (웃음·감탄·감사·응원만 있는 메시지).
 * "응", "ㅇㅋ", "넵" 같은 짧은 대답은 수락 근거가 될 수 있으므로 걸러내지 않는다.
 */
const SMALL_TALK =
  /^(?:[ㅋㅎㅠㅜ]+|ㄷㄷ+|대박|굿굿?|최고|오+|와+|헐|고마워+|고맙습니다|감사합니다|감사해요|수고했어|수고하셨어요|수고 많으셨어요|고생했어|화이팅|파이팅|하이하이|안녕~?|안녕하세요)[\s!~.ㅋㅎ^]*$/;

export function isSmallTalk(text: string): boolean {
  return SMALL_TALK.test(text.trim());
}

/** 사용자 메시지만 시간 순서로 토큰 예산에 맞춰 분할 (순수 잡담은 제외) */
export function chunkMessages(messages: Message[], budget = 2000): Chunk[] {
  const user = messages.filter((m) => m.type === "user" && !isSmallTalk(m.text)).sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
  const chunks: Chunk[] = [];
  let cur: Chunk = { index: 0, messages: [], lines: [], tokens: 0 };
  for (const m of user) {
    const line = formatLine(m);
    const t = estimateTokens(line) + 1;
    if (cur.messages.length > 0 && cur.tokens + t > budget) {
      chunks.push(cur);
      cur = { index: chunks.length, messages: [], lines: [], tokens: 0 };
    }
    cur.messages.push(m);
    cur.lines.push(line);
    cur.tokens += t;
  }
  if (cur.messages.length > 0) chunks.push(cur);
  return chunks;
}
