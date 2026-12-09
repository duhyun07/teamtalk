/**
 * 날짜 표현 해석 (코드). LLM은 원문 표현만 주고, 실제 날짜는 근거 메시지 시각 기준으로 여기서 계산한다.
 * 주의 시작은 월요일로 본다.
 */

export type DateResolution =
  | { kind: "date"; date: string } // YYYY-MM-DD
  | { kind: "ambiguous"; reason: string }
  | { kind: "unknown" };

const WEEKDAY_INDEX: Record<string, number> = { 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6, 일: 0 };

export function toYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function fromYmd(s: string): Date {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y!, m! - 1, d!);
}

function addDays(base: Date, n: number): Date {
  return new Date(base.getFullYear(), base.getMonth(), base.getDate() + n);
}

/** base 가 속한 주(월요일 시작)의 weekday(0=일..6=토) 날짜 */
function dayOfWeek(base: Date, weekday: number, weekOffset: number): Date {
  const mondayIdx = (base.getDay() + 6) % 7; // 월=0 ... 일=6
  const monday = addDays(base, -mondayIdx + weekOffset * 7);
  const target = (weekday + 6) % 7;
  return addDays(monday, target);
}

const AMBIGUOUS = /(쯤|즈음|정도|언젠가|나중에|조만간|빠른\s*시일|최대한\s*빨리|되는\s*대로|미루자|미룰까|연기)/;

export function resolveDateExpression(expr: string, base: Date): DateResolution {
  const raw = expr.trim();
  if (!raw) return { kind: "unknown" };
  const s = raw
    .replace(/\s+/g, " ")
    .replace(/(전까지|까지|안에|이내|중으로|중에|전에|마감)/g, "")
    .trim();
  const day0 = new Date(base.getFullYear(), base.getMonth(), base.getDate());

  // 명시적 날짜: 12월 11일, 12/11, 12.11
  const md = /(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<!\d)(\d{1,2})\s*[/.]\s*(\d{1,2})(?!\d)/.exec(s);
  if (md) {
    const month = Number(md[1] ?? md[3]);
    const day = Number(md[2] ?? md[4]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      let d = new Date(base.getFullYear(), month - 1, day);
      // 6개월 넘게 과거면 다음 해로 본다 (예: 12월에 "1월 5일")
      if (d.getTime() < addDays(day0, -183).getTime()) d = new Date(base.getFullYear() + 1, month - 1, day);
      if (AMBIGUOUS.test(raw)) return { kind: "ambiguous", reason: `"${raw}" 은(는) 날짜가 확정되지 않은 표현` };
      return { kind: "date", date: toYmd(d) };
    }
  }

  if (AMBIGUOUS.test(raw)) return { kind: "ambiguous", reason: `"${raw}" 은(는) 날짜가 확정되지 않은 표현` };

  // N일 후 / 뒤
  const after = /(\d{1,2})\s*일\s*(후|뒤)/.exec(s);
  if (after) return { kind: "date", date: toYmd(addDays(day0, Number(after[1]))) };

  // 요일 (이번 주 / 다음 주 / 다다음 주 / 단독)
  const wd = /(다다음\s*주|다음\s*주|담주|이번\s*주|이번주|금주|차주)?\s*([월화수목금토일])(?:요일|욜)/.exec(s);
  if (wd) {
    const weekday = WEEKDAY_INDEX[wd[2]!]!;
    const prefix = (wd[1] ?? "").replace(/\s/g, "");
    if (prefix === "다다음주") return { kind: "date", date: toYmd(dayOfWeek(day0, weekday, 2)) };
    if (prefix === "다음주" || prefix === "담주" || prefix === "차주")
      return { kind: "date", date: toYmd(dayOfWeek(day0, weekday, 1)) };
    if (prefix === "이번주" || prefix === "금주") return { kind: "date", date: toYmd(dayOfWeek(day0, weekday, 0)) };
    // 단독 요일: 오늘 포함 다음에 오는 그 요일
    const diff = (weekday - day0.getDay() + 7) % 7;
    return { kind: "date", date: toYmd(addDays(day0, diff)) };
  }

  // 일(日)만: "11일"
  const dOnly = /(?<!\d)(\d{1,2})\s*일(?!\s*(후|뒤|간|동안))/.exec(s);
  if (dOnly) {
    const day = Number(dOnly[1]);
    if (day >= 1 && day <= 31) {
      let d = new Date(base.getFullYear(), base.getMonth(), day);
      if (day < base.getDate()) d = new Date(base.getFullYear(), base.getMonth() + 1, day);
      return { kind: "date", date: toYmd(d) };
    }
  }

  if (/(내일\s*모레|내일모레|모레)/.test(s)) return { kind: "date", date: toYmd(addDays(day0, 2)) };
  if (/글피/.test(s)) return { kind: "date", date: toYmd(addDays(day0, 3)) };
  if (/(내일|낼)/.test(s)) return { kind: "date", date: toYmd(addDays(day0, 1)) };
  if (/(오늘|금일|오늘\s*밤|이따|자정)/.test(s)) return { kind: "date", date: toYmd(day0) };

  if (/(다음\s*주|담주|다음주|이번\s*주말|주말|이번\s*주|이번주|다음\s*달|이번\s*달)/.test(s)) {
    return { kind: "ambiguous", reason: `"${raw}" 은(는) 특정 날짜가 아님` };
  }
  return { kind: "unknown" };
}
