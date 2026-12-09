/** 분석에서 제외할 시스템성 메시지 판별 (사용자 발화 형식이지만 내용이 첨부·삭제 등인 것 포함) */
const ATTACHMENT_TEXTS = new Set([
  "사진",
  "동영상",
  "이모티콘",
  "파일",
  "음성메시지",
  "삭제된 메시지입니다.",
  "메시지가 삭제되었습니다.",
  "샵검색",
]);

export function isAttachmentText(text: string): boolean {
  const t = text.trim();
  if (ATTACHMENT_TEXTS.has(t)) return true;
  if (/^사진 \d+장$/.test(t)) return true;
  if (/^파일: .+/.test(t)) return true;
  return false;
}

/** 발신자 없는 줄 중 입장/퇴장/초대 등 */
export const SYSTEM_LINE_PATTERNS: RegExp[] = [
  /님이 들어왔습니다\.?$/,
  /님이 나갔습니다\.?$/,
  /님을 초대했습니다\.?$/,
  /님을 내보냈습니다\.?$/,
  /님이 .+님을 초대하였습니다\.?$/,
  /채팅방 관리자가 메시지를 가렸습니다\.?$/,
];
