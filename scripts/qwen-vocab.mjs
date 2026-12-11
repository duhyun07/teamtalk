// 공개 Qwen3 tokenizer.json 을 내려받아 xgrammar 용 어휘표(JSON 배열)로 저장. 대화 데이터는 다루지 않는다.
// 사용: node scripts/qwen-vocab.mjs <출력 경로>
import { writeFileSync } from "node:fs";
const out = process.argv[2] ?? "qwen-vocab.json";
const url = "https://huggingface.co/mlc-ai/Qwen3-1.7B-q4f16_1-MLC/resolve/main/tokenizer.json";
const tj = await (await fetch(url)).json();
let n = 0;
for (const id of Object.values(tj.model.vocab)) n = Math.max(n, id + 1);
for (const a of tj.added_tokens) n = Math.max(n, a.id + 1);
const table = new Array(n).fill("");
for (const [tok, id] of Object.entries(tj.model.vocab)) table[id] = tok;
for (const a of tj.added_tokens) table[a.id] = a.content;
writeFileSync(out, JSON.stringify(table));
console.log(`어휘 ${n}개 → ${out}`);
