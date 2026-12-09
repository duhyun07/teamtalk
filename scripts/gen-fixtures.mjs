// 가상 데모 대화 TXT와 정답 라벨을 한 소스에서 생성한다.
// 본문 속 개인정보는 {{유형:텍스트}} 로 표시하고, 생성 시 표시를 지우고 라벨에 기록한다.
// 사용: node scripts/gen-fixtures.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "..", "src", "fixtures");
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];
const MARK = /\{\{(\w+):([^}]+)\}\}/g;

function fmtTime(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  const ampm = h < 12 ? "오전" : "오후";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${ampm} ${h12}:${String(m).padStart(2, "0")}`;
}

function build(spec) {
  const lines = [`${spec.room} 님과 카카오톡 대화`, `저장한 날짜 : ${spec.savedAt}`, ""];
  const pii = [];
  const messages = [];
  let idx = 0;
  for (const day of spec.days) {
    const [y, mo, d] = day.date.split("-").map(Number);
    const wd = WEEKDAYS[new Date(y, mo - 1, d).getDay()];
    lines.push(`--------------- ${y}년 ${mo}월 ${d}일 ${wd}요일 ---------------`);
    for (const entry of day.msgs) {
      idx++;
      const id = "m" + String(idx).padStart(4, "0");
      if (typeof entry === "string") {
        lines.push(entry); // 시스템 줄
        messages.push({ id, system: true, text: entry });
        continue;
      }
      const [sender, time, rawText, meta] = entry;
      const text = rawText.replace(MARK, (_, type, t) => {
        pii.push({ msgId: id, type, text: t });
        return t;
      });
      lines.push(`[${sender}] [${fmtTime(time)}] ${text}`);
      messages.push({ id, sender, date: day.date, time, text, ...(meta ? { meta } : {}) });
    }
    lines.push("");
  }
  return { txt: lines.join("\n"), pii, messages };
}

const names = process.argv.slice(2);
const all = names.length ? names : ["demo-basic", "demo-hard", "demo-injection"];
for (const name of all) {
  let mod;
  try {
    mod = await import(`./fixture-data/${name}.mjs`);
  } catch (e) {
    if (e.code === "ERR_MODULE_NOT_FOUND") continue;
    throw e;
  }
  const spec = mod.default;
  const { txt, pii } = build(spec);
  writeFileSync(join(outDir, `${name}.txt`), txt, "utf8");
  const labels = {
    file: `${name}.txt`,
    note: "가상 인물·가상 연락처로 만든 데모 데이터. 정답 라벨은 사람이 작성한 기대값.",
    senders: spec.senders,
    pii,
    expectedTasks: spec.expectedTasks,
    ...(spec.extraLabels ?? {}),
  };
  writeFileSync(join(outDir, `${name}.labels.json`), JSON.stringify(labels, null, 2) + "\n", "utf8");
  console.log(`${name}: ${txt.split("\n").length} lines, ${pii.length} pii labels`);
}
