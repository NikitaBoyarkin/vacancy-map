/**
 * Внешний ориентир Levels.fyi: соответствие имён и формат чисел.
 *
 * Два дефекта здесь не видны на странице и стоят дорого:
 *   - подстрочный матч приписывает «Газпрому нефти» зарплату «Газпрома», а
 *     «СберСтрахованию» — зарплату СБЕРа: чужая медиана читается как факт;
 *   - расхождение нормализации между сборщиком и страницей даёт молчаливый
 *     `null` вместо блока, и заметить это можно только глазами.
 */
import { describe, expect, test } from "bun:test";
import benchmarksFile from "../src/data/levels-fyi.json";
import {
  FAMILY_ORDER,
  benchmarkFor,
  benchmarkRows,
  formatComp,
  levelsLine,
  locationLabel,
  normalizeName,
} from "../src/lib/benchmark";
import type { BenchmarksFile } from "../src/lib/benchmark";

const file = benchmarksFile as unknown as BenchmarksFile;

describe("нормализация имён", () => {
  test("регистр, «ё», пунктуация и служебные формы срезаются", () => {
    expect(normalizeName("МАГНИТ, Розничная сеть")).toBe("магнит розничная сеть");
    expect(normalizeName("RWB (Wildberries & Russ)")).toBe("rwb wildberries russ");
    expect(normalizeName("ООО «Ромашка»")).toBe("ромашка");
    expect(normalizeName("  СБЕР ")).toBe("сбер");
  });

  test("алиасы в JSON уже нормализованы — иначе матч развалится молча", () => {
    for (const key of Object.keys(file.aliases)) {
      expect(normalizeName(key)).toBe(key);
    }
  });
});

describe("соответствие компании", () => {
  test("грязные имена hh находят свою запись", () => {
    expect(benchmarkFor(file, "СБЕР")?.name).toBe("Sber");
    expect(benchmarkFor(file, "МАГНИТ, Розничная сеть")?.name).toBe("Magnit");
    expect(benchmarkFor(file, "RWB (Wildberries & Russ)")?.name).toBe("Wildberries");
    expect(benchmarkFor(file, "Альфа-Банк")?.name).toBe("Альфа-Банк");
  });

  test("подстрока не склеивает разные юрлица", () => {
    expect(benchmarkFor(file, "Газпром нефть")).toBeNull();
    expect(benchmarkFor(file, "Страховая компания Сбербанк страхование")).toBeNull();
    expect(benchmarkFor(file, "СберСпасибо")).toBeNull();
    expect(benchmarkFor(file, "МТС Банк")).toBeNull();
    expect(benchmarkFor(file, "Х5 Tech")).toBeNull();
  });

  test("компания без соответствия — null, а не пустая запись", () => {
    expect(benchmarkFor(file, "Гриндата")).toBeNull();
    expect(benchmarkFor(file, "")).toBeNull();
  });
});

describe("строки таблицы", () => {
  test("порядок семейств фиксирован, пустые не попадают", () => {
    const bench = benchmarkFor(file, "Ozon");
    expect(bench).not.toBeNull();
    const rows = benchmarkRows(file, bench!);
    expect(rows.map((row) => row.key)).toEqual(["da", "ds", "pm", "ba"]);
    expect(rows[0].label).toBe("Аналитик данных");
    // У Alfa-Bank есть только аналитика данных: три остальные строки не рисуются.
    const alfa = benchmarkRows(file, benchmarkFor(file, "Альфа-Банк")!);
    expect(alfa.map((row) => row.key)).toEqual(["da"]);
  });

  test("порядок строк — из FAMILY_ORDER, а не из порядка ключей в файле", () => {
    const bench = benchmarkFor(file, "СБЕР")!;
    const keys = benchmarkRows(file, bench).map((row) => row.key);
    expect(keys).toEqual([...FAMILY_ORDER].filter((key) => key in bench.families));
  });
});

describe("формат чисел", () => {
  test("знак валюты после числа, разделитель — неразрывный пробел", () => {
    expect(formatComp(3_683_289, "RUB")).toBe("3\u00a0683\u00a0289\u00a0₽");
    expect(formatComp(83_375, "EUR")).toBe("83\u00a0375\u00a0€");
    expect(formatComp(80_081, "GBP")).toBe("80\u00a0081\u00a0£");
  });

  test("неизвестная валюта печатается кодом, а не выдуманным знаком", () => {
    expect(formatComp(1_000, "AMD")).toBe("1\u00a0000\u00a0AMD");
  });

  test("ступени перечисляются через среднюю точку", () => {
    const bench = benchmarkFor(file, "СБЕР")!;
    const da = bench.families.da!;
    expect(levelsLine(da)).toContain(" · ");
    expect(levelsLine(da).split(" · ").length).toBe(da.levels.length);
  });

  test("повтор ступени печатается диапазоном, а не двумя строками «18»", () => {
    // У Ozon два отчёта по грейду 18 с разными медианами — это единственный
    // случай дубля в дампе. Две строки «18: … · 18: …» читаются как опечатка.
    const ozon = benchmarkFor(file, "Ozon")!;
    const line = levelsLine(ozon.families.da!);
    const grades = line.split(" · ").map((chunk) => chunk.split(":")[0]);
    expect(new Set(grades).size).toBe(grades.length);
    expect(line).toContain("18: ");
    expect(line).toContain("–");
  });

  test("локация переводится, неизвестная остаётся как есть", () => {
    expect(locationLabel("Russia")).toBe("в России");
    expect(locationLabel("Germany")).toBe("в Германии");
    expect(locationLabel("Atlantis")).toBe("Atlantis");
    expect(locationLabel("")).toBe("");
  });
});
