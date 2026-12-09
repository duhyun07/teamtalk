export type MessageType = "user" | "system";

export interface Message {
  id: string; // "m0001"
  timestamp: Date;
  sender: string; // 시스템 메시지는 ""
  text: string;
  type: MessageType;
}

export interface ParseResult {
  format: string;
  roomTitle?: string;
  messages: Message[];
  participants: string[];
}

/** 형식별 파서 모듈이 구현할 인터페이스. 안드로이드·iOS 형식도 같은 인터페이스로 추가. */
export interface FormatParser {
  name: string;
  /** 첫 줄들을 보고 이 형식인지 판단 */
  detect(lines: string[]): boolean;
  /** 원시 메시지 목록 (id 부여 전) */
  parse(lines: string[]): { roomTitle?: string; messages: Omit<Message, "id">[] };
}

export class ParseError extends Error {
  constructor(
    public code: "empty" | "too_large" | "unsupported" | "no_messages",
    message: string,
  ) {
    super(message);
  }
}
