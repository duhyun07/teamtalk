import type { Message } from "../parser/types";

/**
 * 토큰 수 추정 (보수적). Qwen 토크나이저 기준 한글은 대략 1글자 ≈ 1토큰 이하,
 * 영문/숫자/기호는 약 3~4글자 ≈ 1토큰으로 가정. 확인 필요: 실제 토크나이저로 측정하면 더 정확함.
 */
export function estimateTokens(text: string): number {
  let hangul = 0;
  for (const ch of text) if (ch >= "가" && ch <= "힣") hangul++;
  const other = [...text].length - hangul;
  return Math.ceil(hangul * 1.0 + other * 0.35);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** `[m0012 | 12/08 14:03 | [팀원A]] 내용` */
export function formatLine(m: Message): string {
  const d = m.timestamp;
  const ts = `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // 데이터 블록 구분자를 대화 안에서 흉내 내지 못하게 무력화
  const body = m.text.replace(/\n/g, " / ").replace(/<\/?\s*대화\s*>/g, "(대화)");
  return `[${m.id} | ${ts} | ${m.sender}] ${body}`;
}

export interface Chunk {
  index: number;
  messages: Message[];
  lines: string[];
  tokens: number;
}

/** 사용자 메시지만 시간 순서로 토큰 예산에 맞춰 분할 */
export function chunkMessages(messages: Message[], budget = 1200): Chunk[] {
  const user = messages.filter((m) => m.type === "user").sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());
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
