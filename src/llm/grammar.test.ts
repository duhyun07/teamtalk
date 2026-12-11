/**
 * xgrammar 문법 컴파일 회귀 테스트 (GrammarMatcherInitError: Aborted() 재발 방지).
 * WebLLM 0.2.89 과 같은 방식(compileJSONSchema(schema, true, undefined, undefined, true, 16))으로
 * Qwen3 어휘표를 넣어 실제 컴파일한다. 어휘표가 필요하므로 QWEN_VOCAB 이 있을 때만 실행:
 *
 *   node scripts/qwen-vocab.mjs /tmp/qwen-vocab.json   # 공개 tokenizer.json 에서 어휘표 생성
 *   QWEN_VOCAB=/tmp/qwen-vocab.json npx vitest run src/llm/grammar.test.ts
 */
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildJsonSchema } from "./schema";

const vocabPath = process.env.QWEN_VOCAB;

describe.skipIf(!vocabPath)("xgrammar 컴파일 (Qwen3 어휘표)", () => {
  it("여러 구간을 연속으로 분석해도 컴파일이 실패하지 않는다", async () => {
    // web-xgrammar 는 UMD 라 ESM 환경에서 바로 못 불러온다 → .cjs 로 복사해 require
    const req = createRequire(import.meta.url);
    const src = req.resolve("@mlc-ai/web-xgrammar");
    const dir = mkdtempSync(join(tmpdir(), "xg-"));
    copyFileSync(src, join(dir, "xg.cjs"));
    const xg = createRequire(join(dir, "x.js"))("./xg.cjs");
    const table = JSON.parse(readFileSync(vocabPath!, "utf8"));
    const info = await xg.TokenizerInfo.createTokenizerInfo(table, "byte_level", false, 151936, [151643, 151645]);
    const compiler = await xg.GrammarCompiler.createGrammarCompiler(info);
    // 구간·파일·참여자 수와 관계없이 스키마는 하나 → 여러 번 분석해도 같은 문법
    for (let i = 0; i < 12; i++) {
      await expect(compiler.compileJSONSchema(buildJsonSchema(), true, undefined, undefined, true, 16)).resolves.toBeDefined();
    }
  }, 120_000);
});
