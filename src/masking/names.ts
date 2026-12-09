/** 이름 사전과 이름 매칭 규칙 (순수 알고리즘, 외부 AI 사용 없음) */

export const KOREAN_SURNAMES_2 = ["남궁", "황보", "제갈", "선우", "독고", "사공", "서문", "동방", "어금", "망절"];
export const KOREAN_SURNAMES_1 = (
  "김 이 박 최 정 강 조 윤 장 임 한 오 서 신 권 황 안 송 류 유 전 홍 고 문 양 손 배 백 허 남 심 노 하 곽 성 차 주 우 구 " +
  "민 진 지 엄 채 원 천 방 공 현 함 변 염 여 추 도 소 석 선 설 마 길 연 위 표 명 기 반 라 왕 금 옥 육 인 맹 제 모 탁 " +
  "국 어 은 편 용 예 경 봉 사 부 황 가 복 태 목 형 계 피 두 감 음 빈 동 온 호 범 좌 팽 승 간 상 시 갈 단 견 당"
).split(/\s+/);

/** 한국어 일반 단어와 겹치기 쉬운 이름. 이런 이름의 '이름만' 형태는 호칭/호격이 붙은 경우에만 가린다. */
export const COMMON_WORD_NAMES = new Set([
  "하나", "나라", "보람", "한결", "하늘", "슬기", "은혜", "사랑", "기쁨", "아름", "우리", "바다", "노을", "가람",
  "마루", "소망", "이슬", "다솜", "나래", "한별", "새롬", "초롱", "구름", "봄", "별", "솔", "결", "빛나", "다운", "다인",
]);

/** 이름 뒤에 붙는 호칭 (이름 부분만 가리고 이것들은 남김) */
const HONORIFICS = ["선배님", "선배", "후배", "님", "씨", "언니", "오빠", "누나", "형", "쌤"];
/** 호격 */
const VOCATIVES = ["아", "야"];
/** 조사 및 자주 붙는 어미 */
const PARTICLES = [
  "한테서", "에게서", "께서", "한테", "에게", "이랑", "하고", "처럼", "보다", "이나", "이야", "이에요", "예요", "이지",
  "이고", "이네", "이도", "이는", "이가", "이를", "이의", "랑", "이", "가", "은", "는", "을", "를", "께", "도", "의",
  "와", "과", "만", "나", "야", "네", "거", "꺼", "꺼야", "거야",
];

function escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function alt(list: string[]): string {
  return [...list].sort((a, b) => b.length - a.length).map(escape).join("|");
}

/** 이름 뒤 접미사: [이(애칭)] [호칭] [조사|호격] — 모두 선택 */
const SUFFIX = `(?:이)?(?:${alt(HONORIFICS)})?(?:${alt([...PARTICLES, ...VOCATIVES])})?`;
/** 흔한 단어형 이름에 요구하는 접미사: 호칭 또는 호격 또는 애칭 '이' 가 반드시 있어야 함 */
const STRICT_SUFFIX = `(?:(?:이)?(?:${alt(HONORIFICS)})(?:${alt([...PARTICLES, ...VOCATIVES])})?|(?:${alt(VOCATIVES)})|이(?:${alt(PARTICLES)})?)`;

const HANGUL = "[가-힣]";

export interface NameEntry {
  variant: string; // 매칭할 문자열 (예: "두희")
  person: string; // 대표 이름 (발신자 이름)
  strict: boolean; // 일반 단어와 겹쳐 호칭이 필요한지
}

/** 발신자 이름에서 변형을 만든다. "이두희" → ["이두희", "두희"] */
export function nameVariants(fullName: string): string[] {
  const base = fullName.replace(/\s*[([（].*?[)\]）]\s*/g, "").trim(); // "두희(컴공)" → "두희"
  const out = new Set<string>();
  if (base) out.add(base);
  const onlyHangul = /^[가-힣]+$/.test(base);
  if (onlyHangul && base.length === 3 && KOREAN_SURNAMES_1.includes(base[0]!)) {
    out.add(base.slice(1));
  } else if (onlyHangul && base.length === 4 && KOREAN_SURNAMES_2.includes(base.slice(0, 2))) {
    out.add(base.slice(2));
  }
  // 영문/기타 닉네임: 공백으로 나뉜 경우 첫 토큰도 등록하지 않음(오탐 위험) — 원문 그대로만
  return [...out];
}

export function buildNameDictionary(people: string[]): NameEntry[] {
  const entries: NameEntry[] = [];
  const seen = new Set<string>();
  for (const person of people) {
    for (const v of nameVariants(person)) {
      if (seen.has(v)) continue; // 다른 사람과 겹치는 변형은 먼저 등록된 사람 우선
      seen.add(v);
      const isShortForm = v !== person;
      entries.push({ variant: v, person, strict: (isShortForm && COMMON_WORD_NAMES.has(v)) || v.length < 2 });
    }
  }
  // 긴 변형 우선
  entries.sort((a, b) => b.variant.length - a.variant.length);
  return entries;
}

export interface NameMatch {
  start: number;
  end: number; // 이름 부분만
  variant: string;
  person: string;
}

export function findNames(text: string, dict: NameEntry[]): NameMatch[] {
  const out: NameMatch[] = [];
  for (const e of dict) {
    const isHangulName = /^[가-힣]+$/.test(e.variant);
    const re = isHangulName
      ? new RegExp(`(?<!${HANGUL})${escape(e.variant)}(?=${e.strict ? STRICT_SUFFIX : SUFFIX}(?!${HANGUL}))`, "g")
      : new RegExp(escape(e.variant), "g");
    for (const m of text.matchAll(re)) {
      out.push({ start: m.index, end: m.index + e.variant.length, variant: e.variant, person: e.person });
    }
  }
  return out;
}

/** 성씨로 시작하지만 이름이 아닌 흔한 단어 (후보 오탐 줄이기) */
const NOT_NAMES = new Set(["이번", "이제", "다들", "모두", "우리", "저희", "조교", "고객", "주인", "전체", "정말", "진짜", "한번", "오늘", "내일"]);

const CANDIDATE_TITLES = ["교수님", "선생님", "선배님", "선배", "님", "씨"];

/** 발신자가 아닌 사람 이름 후보: 성씨 + 1~2글자 + 호칭. 자동으로 가리지 않음. */
export function findNameCandidates(text: string): { start: number; end: number; name: string }[] {
  const surnames = alt([...KOREAN_SURNAMES_2, ...KOREAN_SURNAMES_1]);
  const re = new RegExp(
    `(?<!${HANGUL})((?:${surnames})${HANGUL}{1,2}) ?(?:${alt(CANDIDATE_TITLES)})(?:${alt(PARTICLES)})?(?!${HANGUL})`,
    "g",
  );
  const out: { start: number; end: number; name: string }[] = [];
  for (const m of text.matchAll(re)) {
    const name = m[1]!;
    if (/(선생|교수|선배)$/.test(name)) continue; // "김선생님" 같은 직함 자체
    if (NOT_NAMES.has(name)) continue;
    out.push({ start: m.index, end: m.index + name.length, name });
  }
  return out;
}
