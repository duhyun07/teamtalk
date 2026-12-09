import { pcParser } from "./pc";
import { ParseError, type FormatParser, type Message, type ParseResult } from "./types";

export * from "./types";

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const PARSERS: FormatParser[] = [pcParser];

export function parseKakaoTxt(content: string, byteSize?: number): ParseResult {
  const size = byteSize ?? new TextEncoder().encode(content).length;
  if (size > MAX_FILE_BYTES) {
    throw new ParseError("too_large", "파일이 너무 큽니다 (5MB 초과). 분석 기간을 줄여서 다시 내보내 주세요.");
  }
  const text = content.replace(/^﻿/, "");
  if (text.trim() === "") throw new ParseError("empty", "빈 파일입니다.");
  const lines = text.split(/\r?\n/);
  const parser = PARSERS.find((p) => p.detect(lines));
  if (!parser) {
    throw new ParseError(
      "unsupported",
      "지원하지 않는 파일 형식입니다. 현재는 카카오톡 PC 버전의 '대화 내보내기' TXT 파일만 지원합니다.",
    );
  }
  const { roomTitle, messages } = parser.parse(lines);
  if (messages.filter((m) => m.type === "user").length === 0) {
    throw new ParseError("no_messages", "대화 메시지를 찾지 못했습니다.");
  }
  const withIds: Message[] = messages.map((m, i) => ({ ...m, id: "m" + String(i + 1).padStart(4, "0") }));
  return { format: parser.name, roomTitle, messages: withIds, participants: participantsOf(withIds) };
}

export function participantsOf(messages: Message[]): string[] {
  const seen = new Set<string>();
  for (const m of messages) if (m.type === "user" && m.sender) seen.add(m.sender);
  return [...seen];
}

/** 분석 기간 필터 (양 끝 포함, 날짜 단위) */
export function filterByRange(messages: Message[], start?: Date, end?: Date): Message[] {
  const s = start ? new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime() : -Infinity;
  const e = end ? new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1).getTime() : Infinity;
  return messages.filter((m) => m.timestamp.getTime() >= s && m.timestamp.getTime() < e);
}
