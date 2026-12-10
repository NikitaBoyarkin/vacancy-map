/**
 * Артефакты wasm-поиска собираются в два шага (`pkg/` для тестов, `pkg-web/`
 * для браузера). Падение между шагами оставляло тесты зелёными, а браузер — на
 * прошлом ядре: `pkg/` свежий, `pkg-web/` старый, и ни один тест этого не видит.
 * Отпечаток исходника в обоих каталогах закрывает эту дыру.
 *
 * Собрать заново: `bun run search:build`.
 */
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);

function stampOf(path: string): string {
  return createHash("sha256").update(readFileSync(new URL(path, root))).digest("hex");
}

function builtFrom(dir: string): string {
  try {
    return readFileSync(new URL(`${dir}/.built-from`, root), "utf8").trim();
  } catch {
    throw new Error(`${dir}/.built-from нет — соберите заново: bun run search:build`);
  }
}

describe("артефакты wasm-поиска", () => {
  const source = stampOf("rust/search-rs/src/port.rs");

  for (const dir of ["rust/search-rs/pkg", "rust/search-rs/pkg-web"]) {
    test(`${dir} собран из текущего port.rs`, () => {
      expect(builtFrom(dir)).toBe(source);
    });
  }

  test("обе сборки — от одного исходника", () => {
    expect(builtFrom("rust/search-rs/pkg")).toBe(builtFrom("rust/search-rs/pkg-web"));
  });
});
