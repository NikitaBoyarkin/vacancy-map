/**
 * Сравнение вакансий: перцентиль, когорты и CSV. Всё, что видно в модалке,
 * считается здесь — поэтому проверяется без DOM.
 */
import { describe, expect, test } from "bun:test";
import {
  MIN_COHORT,
  buildCohorts,
  cohortKey,
  compareTable,
  csvEscape,
  formatMoney,
  percentile,
  percentileTone,
  salarySpan,
  toCsv,
  type CompareRow,
} from "../src/lib/compare";

const row = (over: Partial<CompareRow>): CompareRow => ({
  id: 1,
  name: "Аналитик данных",
  company: "Ромашка",
  city: "Москва",
  role: "данные",
  experience: "1–3 года",
  workplace: "удалённо",
  from: 100000,
  to: 150000,
  mid: 125000,
  published: "2026-12-01",
  url: "https://hh.ru/vacancy/1",
  ...over,
});

// Intl ru-RU ставит неразрывные пробелы в числах — сравнение через них хрупкое.
const plain = (value: string) => value.replace(/ /g, " ").replace(/ /g, " ");

describe("percentile", () => {
  test("середина когорты — 50-й перцентиль", () => {
    expect(percentile(300, [100, 200, 300, 400, 500])).toBe(50);
  });

  test("ниже всей когорты — 0, выше — 100", () => {
    expect(percentile(50, [100, 200, 300, 400, 500])).toBe(0);
    expect(percentile(900, [100, 200, 300, 400, 500])).toBe(100);
  });

  test("когорта меньше порога даёт null", () => {
    const small = Array.from({ length: MIN_COHORT - 1 }, (_, i) => 100000 + i * 1000);
    expect(percentile(120000, small)).toBeNull();
  });

  test("нет вилки — нет перцентиля", () => {
    expect(percentile(null, [100, 200, 300, 400, 500])).toBeNull();
  });

  test("тон красит только края шкалы", () => {
    expect(percentileTone(80)).toBe("good");
    expect(percentileTone(20)).toBe("bad");
    expect(percentileTone(50)).toBe("neutral");
    expect(percentileTone(null)).toBe("neutral");
  });
});

describe("buildCohorts", () => {
  test("группирует по роли и опыту, сортирует и пропускает строки без вилки", () => {
    const cohorts = buildCohorts([
      row({ id: 1, mid: 300000 }),
      row({ id: 2, mid: 100000 }),
      row({ id: 3, mid: null }),
      row({ id: 4, role: "BI и веб", mid: 90000 }),
    ]);
    expect(cohorts.get(cohortKey("данные", "1–3 года"))).toEqual([100000, 300000]);
    expect(cohorts.get(cohortKey("BI и веб", "1–3 года"))).toEqual([90000]);
    expect(cohorts.size).toBe(2);
  });
});

describe("compareTable", () => {
  const cohorts = buildCohorts([
    ...Array.from({ length: 6 }, (_, i) => row({ id: 100 + i, mid: 100000 + i * 20000 })),
  ]);

  test("столбцов столько же, сколько вакансий, и порядок сохранён", () => {
    const table = compareTable([row({ id: 1 }), row({ id: 2 }), row({ id: 3 })], cohorts);
    for (const line of table) expect(line.cells).toHaveLength(3);
    expect(table.map((line) => line.label)).toContain("Перцентиль в роли и опыте");
  });

  test("перцентиль считается по когорте роли и опыта", () => {
    const table = compareTable([row({ mid: 140000 })], cohorts);
    const cell = table.find((line) => line.label === "Перцентиль в роли и опыте")!.cells[0];
    // Когорта: 100,120,140,160,180,200 — 140 даёт (2 + 0.5) / 6 ≈ 42.
    expect(cell.text).toBe("42-й");
    expect(cell.tone).toBe("neutral");
  });

  test("маленькая когорта пишет «мало данных» вместо процента", () => {
    const thin = buildCohorts([row({ mid: 100000 }), row({ id: 2, mid: 120000 })]);
    const table = compareTable([row({ mid: 110000 })], thin);
    const cell = table.find((line) => line.label === "Перцентиль в роли и опыте")!.cells[0];
    expect(cell.text).toBe("мало данных");
    expect(cell.tone).toBeUndefined();
  });

  test("вилка и деньги форматируются по-русски", () => {
    expect(plain(salarySpan(row({ from: 100000, to: 150000 })))).toBe("100 000 – 150 000 ₽");
    expect(plain(salarySpan(row({ from: null })))).toBe("до 150 000 ₽");
    expect(plain(salarySpan(row({ from: null, to: null, mid: 125000 })))).toBe("125 000 ₽");
    expect(formatMoney(null)).toBe("—");
  });

  test("ссылка на объявление отдаётся ячейкой href", () => {
    const table = compareTable([row({ url: "https://hh.ru/vacancy/7" })], cohorts);
    const cell = table.find((line) => line.label === "Объявление")!.cells[0];
    expect(cell.href).toBe("https://hh.ru/vacancy/7");
  });
});

describe("toCsv", () => {
  test("шапка — метрика и названия вакансий", () => {
    const rows = [row({ id: 1, name: "Аналитик" }), row({ id: 2, name: "Продуктовый аналитик" })];
    const csv = toCsv(rows, compareTable(rows, new Map()));
    const [header, first] = csv.split("\n");
    expect(header).toBe("Метрика,Аналитик,Продуктовый аналитик");
    expect(first.startsWith("Компания,")).toBe(true);
  });

  test("запятые и кавычки экранируются", () => {
    expect(csvEscape("АО «Ромашка», отдел")).toBe('"АО «Ромашка», отдел"');
    expect(csvEscape('ООО "Тест"')).toBe('"ООО ""Тест"""');
    expect(csvEscape("просто")).toBe("просто");
  });

  test("название с запятой не ломает столбцы", () => {
    const rows = [row({ name: "Аналитик, senior" })];
    const csv = toCsv(rows, compareTable(rows, new Map()));
    expect(csv.split("\n")[0]).toBe('Метрика,"Аналитик, senior"');
  });
});
