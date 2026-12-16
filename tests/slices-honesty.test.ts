/**
 * Честность подписей в диалоге «Срезы рынка».
 *
 * EDA 13.12: «6+ лет — 450 000 ₽» — 16 из 22 вилок одной компании и медиана
 * на потолке; «BI и веб — 121 475 ₽» — 14 из 44 вилок другой, без неё медиана
 * 149 725 ₽. Подпись столбика обязана нести эти оговорки, даже если читатель
 * не дошёл до примечания под графиком.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "bun:test";
import { mapClient } from "../src/i18n/dict/mapClient";
import { fmtMoney } from "../src/i18n/format";
import { binder } from "../src/i18n/t";
import { caveatFor, sliceNotes, sliceValue } from "../src/lib/slices";

const dynamics = JSON.parse(
  readFileSync(new URL("../public/assets/dynamics.json", import.meta.url), "utf8"),
);
const flat = (text: string) => text.replace(/\u00a0/g, " ");
const tRu = binder("ru", mapClient);
const tEn = binder("en", mapClient);
const moneyRu = (value: number) => flat(fmtMoney("ru", value));

const senior = caveatFor(dynamics.sliceCaveats.exp, "6+ лет")!;
const bi = caveatFor(dynamics.sliceCaveats.role, "BI и веб")!;

describe("sliceValue", () => {
  test("медиана-потолок читается как «от» и несёт число вилок", () => {
    const value = flat(sliceValue(450000, senior.forks, senior, moneyRu, tRu));
    expect(value).toContain("от 450 000 ₽");
    expect(value).toContain("вилок: 22");
    expect(value).toContain("72.7% у одного работодателя");
  });

  test("концентрация роли помечается рядом с суммой", () => {
    const value = flat(sliceValue(121475, bi.forks, bi, moneyRu, tRu));
    expect(value).toContain("121 475 ₽");
    expect(value).toContain("вилок: 44");
    expect(value).toContain("31.8% у одного работодателя");
    expect(value.startsWith("от")).toBe(false);
  });

  test("без оговорки остаётся сумма с числом вилок, но без предупреждения", () => {
    const value = flat(sliceValue(135600, 117, undefined, moneyRu, tRu));
    expect(value).toBe("135 600 ₽ <small>вилок: 117</small>");
    expect(value).not.toContain("bar-warn");
    expect(flat(sliceValue(null, 0, undefined, moneyRu, tRu))).toBe("нет вилок");
  });

  test("английская подпись использует те же ключи", () => {
    const moneyEn = (value: number) => flat(fmtMoney("en", value));
    const value = flat(sliceValue(450000, senior.forks, senior, moneyEn, tEn));
    expect(value).toContain("from ₽450,000");
    expect(value).toContain("22 ranges");
    expect(value).toContain("72.7% from one employer");
  });
});

describe("sliceNotes", () => {
  test("роль: имя работодателя и медиана без него", () => {
    const notes = sliceNotes(dynamics.sliceCaveats.role, "role", moneyRu, tRu);
    expect(notes.filter((note) => note.warn)).toHaveLength(1);
    const text = flat(notes[0].text);
    expect(text).toContain("BI и веб");
    expect(text).toContain("Манжерок");
    expect(text).toContain("149 725 ₽");
    expect(notes.at(-1)!.warn).toBe(false);
  });

  test("опыт: потолок отдельной строкой, тихие срезы не тревожат", () => {
    const notes = sliceNotes(dynamics.sliceCaveats.exp, "exp", moneyRu, tRu);
    expect(notes.filter((note) => note.warn)).toHaveLength(1);
    const text = flat(notes[0].text);
    expect(text).toContain("6+ лет");
    expect(text).toContain("от 450 000 ₽");
  });

  test("пустые оговорки всё равно дают базовую оговорку о выборке", () => {
    const notes = sliceNotes([], "role", moneyRu, tRu);
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain("не весь рынок");
  });
});
