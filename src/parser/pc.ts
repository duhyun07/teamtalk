import type { FormatParser, Message } from "./types";
import { isAttachmentText, SYSTEM_LINE_PATTERNS } from "./system";

/**
 * 카카오톡 PC(Windows) "대화 내보내기" 형식.
 * 기준 샘플: src/fixtures/format-pc-sample.txt
 *
 *   팀플방 님과 카카오톡 대화
 *   저장한 날짜 : 2026-12-09 21:30:12
 *
 *   --------------- 2026년 12월 7일 월요일 ---------------
 *   [이두희] [오후 2:03] 안녕하세요
 *   이어지는 줄(여러 줄 메시지)
 *   김민수님이 들어왔습니다.
 *
 * 확인 필요: 카카오톡 PC 버전에 따라 날짜 구분선의 대시 개수, 저장 날짜 줄 표기,
 * 시스템 메시지 문구가 다를 수 있음. 실제 내보내기 파일로 검증 필요.
 */
const DATE_LINE = /^-{3,}\s*(\d{4})년 (\d{1,2})월 (\d{1,2})일 \S+요일\s*-{3,}$/;
const MSG_LINE = /^\[(.+?)\] \[(오전|오후) (\d{1,2}):(\d{2})\] ?(.*)$/;
const HEADER_TITLE = /^(.+?) 님과 카카오톡 대화$/;
const SAVED_AT = /^저장한 날짜 ?: ?/;

function toDate(y: number, mo: number, d: number, ampm: string, h: number, mi: number): Date {
  let hour = h % 12;
  if (ampm === "오후") hour += 12;
  return new Date(y, mo - 1, d, hour, mi);
}

export const pcParser: FormatParser = {
  name: "카카오톡 PC",
  detect(lines) {
    const head = lines.slice(0, 50);
    const hasDate = head.some((l) => DATE_LINE.test(l.trim()));
    const hasMsg = lines.slice(0, 200).some((l) => MSG_LINE.test(l));
    return hasDate && hasMsg;
  },
  parse(lines) {
    let roomTitle: string | undefined;
    let cur: { y: number; m: number; d: number } | null = null;
    const out: Omit<Message, "id">[] = [];

    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i] ?? "";
      const line = raw.replace(/\r$/, "");
      if (i < 3) {
        const t = HEADER_TITLE.exec(line.trim());
        if (t) {
          roomTitle = t[1];
          continue;
        }
        if (SAVED_AT.test(line.trim())) continue;
      }
      const dm = DATE_LINE.exec(line.trim());
      if (dm) {
        cur = { y: Number(dm[1]), m: Number(dm[2]), d: Number(dm[3]) };
        continue;
      }
      const mm = MSG_LINE.exec(line);
      if (mm && cur) {
        const [, sender, ampm, h, mi, text] = mm;
        const ts = toDate(cur.y, cur.m, cur.d, ampm!, Number(h), Number(mi));
        const body = text ?? "";
        out.push({
          timestamp: ts,
          sender: sender!,
          text: body,
          type: isAttachmentText(body) ? "system" : "user",
        });
        continue;
      }
      if (cur && SYSTEM_LINE_PATTERNS.some((p) => p.test(line.trim()))) {
        const prev = out[out.length - 1];
        out.push({
          timestamp: prev ? prev.timestamp : new Date(cur.y, cur.m - 1, cur.d),
          sender: "",
          text: line.trim(),
          type: "system",
        });
        continue;
      }
      // 여러 줄 메시지: 직전 사용자 메시지에 이어 붙임
      const prev = out[out.length - 1];
      if (prev && prev.type === "user") {
        prev.text += "\n" + line;
      } else if (prev && line.trim() !== "") {
        // 시스템 메시지 뒤의 연속 줄은 시스템 메시지에 붙임
        prev.text += "\n" + line;
      }
    }
    // 끝의 빈 줄 정리
    for (const m of out) m.text = m.text.replace(/\n+$/, "");
    return { roomTitle, messages: out };
  },
};
