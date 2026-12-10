/**
 * Порядок списка и разрезы групп. Единственная часть фичи, которую нельзя
 * увидеть без кликов: сортировка молча меняет то, что пользователь читает
 * первым, а группировка — на что он вообще смотрит.
 */
import { describe, expect, test } from "bun:test";
import { buildQueryString, parseFilterParams } from "../src/lib/filters";
import {
  compareTableCells,
  formatDay,
  groupPoints,
  GROUPS,
  groups,
  isGroupKey,
  isSortKey,
  medianSalary,
  SORTS,
  sortPoints,
  sorts,
} from "../src/lib/sort";

type P = {
  id: number;
  name: string;
  city: number;
  company: string | null;
  mid: number | null;
  role: number;
  exp: number;
  workplace: string;
  published: string;
};

const point = (over: Partial<P>): P => ({
  id: 0,
  name: "Вакансия",
  city: 0,
  company: null,
  mid: null,
  role: 0,
  exp: 0,
  workplace: "офис",
  published: "2026-11-20",
  ...over,
});

const cities = ["Москва", "Санкт-Петербург", "Казань"];
const roles = ["продуктовый", "данные", "BI и веб"];
const experience = ["без опыта", "1–3 года", "3–6 лет"];
const ctx = {
  cityName: (index: number) => cities[index] ?? "",
  roles,
  experience,
  saved: new Set<number>([2]),
};

const rows: P[] = [
  point({ id: 1, name: "Бета", city: 1, company: "Яндекс", mid: 200000, role: 1, exp: 1, published: "2026-11-20" }),
  point({ id: 2, name: "Альфа", city: 0, company: "Ozon", mid: 300000, role: 0, exp: 0, published: "2026-11-28" }),
  point({ id: 3, name: "Гамма", city: 0, company: "VK", mid: null, role: 0, exp: -1, published: "2026-11-24" }),
  point({ id: 4, name: "Дельта", city: 2, company: null, mid: 100000, role: 2, exp: 2, published: "2026-11-24" }),
];

const ids = (list: { id: number }[]) => list.map((row) => row.id);

describe("сортировки", () => {
  test("«по совпадению» не переставляет и не мутирует вход", () => {
    const out = sortPoints(rows, "relevance", ctx);
    expect(ids(out)).toEqual([1, 2, 3, 4]);
    expect(out).not.toBe(rows);
  });

  test("свежие и старые — зеркальные", () => {
    expect(ids(sortPoints(rows, "fresh", ctx))).toEqual([2, 3, 4, 1]);
    expect(ids(sortPoints(rows, "oldest", ctx))).toEqual([1, 3, 4, 2]);
  });

  test("вилка: прочерки в конце в обе стороны", () => {
    expect(ids(sortPoints(rows, "salary-desc", ctx))).toEqual([2, 1, 4, 3]);
    expect(ids(sortPoints(rows, "salary-asc", ctx))).toEqual([4, 1, 2, 3]);
  });

  test("название, компания, город — по алфавиту, пустое значение в конце компании", () => {
    expect(ids(sortPoints(rows, "title", ctx))).toEqual([2, 1, 3, 4]);
    // в ru-локали кириллица идёт раньше латиницы, пустая компания — в конце
    expect(ids(sortPoints(rows, "company", ctx))).toEqual([1, 2, 3, 4]);
    expect(ids(sortPoints(rows, "city", ctx))).toEqual([4, 2, 3, 1]);
  });

  test("опыт по возрастанию, без значения — в конце", () => {
    expect(ids(sortPoints(rows, "exp-asc", ctx))).toEqual([2, 1, 4, 3]);
    expect(ids(sortPoints(rows, "exp-desc", ctx))).toEqual([4, 1, 2, 3]);
  });

  test("отложенные сверху", () => {
    expect(ids(sortPoints(rows, "saved-first", ctx))[0]).toBe(2);
  });
});

describe("медиана и группировки", () => {
  test("медиана игнорирует прочерки и не считается по двум", () => {
    expect(medianSalary([{ mid: 100 }, { mid: null }, { mid: 300 }])).toBeNull();
    expect(medianSalary([{ mid: 100 }, { mid: 200 }, { mid: 300 }])).toBe(200);
    expect(medianSalary([{ mid: null }])).toBeNull();
  });

  test("медиана не смешивает валюты", () => {
    expect(medianSalary([{ mid: 100, cur: "RUR" }, { mid: 900, cur: "EUR" }, { mid: 200, cur: "RUR" }])).toBeNull();
  });

  test("группы по роли — каноническим порядком, с медианой", () => {
    const groups = groupPoints(rows, "role", ctx);
    expect(groups.map((group) => group.label)).toEqual(["продуктовый", "данные", "BI и веб"]);
    expect(groups[0].items.length).toBe(2);
    // В группе одна вилка (у второй вакансии прочерк) — медиана не считается:
    // тот же порог трёх, что и на страницах. Случай «три и больше» — выше.
    expect(groups[0].median).toBeNull();
  });

  test("группы по городу — от больших к малым", () => {
    const groups = groupPoints(rows, "city", ctx);
    expect(groups.map((group) => group.label)).toEqual(["Москва", "Казань", "Санкт-Петербург"]);
  });

  test("группы по дате — от свежих, пустая дата в конце", () => {
    const withEmpty = [...rows, point({ id: 5, name: "Эпсилон", published: "" })];
    const groups = groupPoints(withEmpty, "day", ctx);
    expect(groups[0].label).toBe("28 ноября 2026");
    expect(groups[groups.length - 1].label).toBe("Без даты");
  });

  test("без группировки — одна группа без заголовка", () => {
    const groups = groupPoints(rows, "none", ctx);
    expect(groups.length).toBe(1);
    expect(groups[0].label).toBe("");
    expect(groups[0].items.length).toBe(rows.length);
  });

  test("форматирование даты", () => {
    expect(formatDay("2026-11-28")).toBe("28 ноября 2026");
    expect(formatDay("")).toBe("Без даты");
  });
});

describe("сортировка ячеек таблицы /eda/", () => {
  test("числа по возрастанию, пустая ячейка в конце в обе стороны", () => {
    const cells = ["10", "", "210000", "5"];
    const asc = [...cells].sort((a, b) => compareTableCells(a, b, "number", 1));
    const desc = [...cells].sort((a, b) => compareTableCells(a, b, "number", -1));
    expect(asc).toEqual(["5", "10", "210000", ""]);
    expect(desc).toEqual(["210000", "10", "5", ""]);
  });

  test("текст по алфавиту в обе стороны", () => {
    const cells = ["Яндекс", "Альфа-Банк", "ВК"];
    expect([...cells].sort((a, b) => compareTableCells(a, b, "text", 1))).toEqual([
      "Альфа-Банк",
      "ВК",
      "Яндекс",
    ]);
    expect([...cells].sort((a, b) => compareTableCells(a, b, "text", -1))).toEqual([
      "Яндекс",
      "ВК",
      "Альфа-Банк",
    ]);
  });
});

describe("подписи сортировок и группировок", () => {
  const sortValues = SORTS.map((row) => row.value);
  const groupValues = GROUPS.map((row) => row.value);

  test("значения — контракт URL, одинаковые на обоих языках", () => {
    expect(sorts("en").map((row) => row.value)).toEqual(sortValues);
    expect(groups("en").map((row) => row.value)).toEqual(groupValues);
  });

  test("русские подписи не изменились", () => {
    expect(sorts("ru").map((row) => row.label)).toEqual([
      "По совпадению",
      "Свежие",
      "Старые",
      "Вилка: больше",
      "Вилка: меньше",
      "Название: А→Я",
      "Компания: А→Я",
      "Город: А→Я",
      "Опыт: меньше",
      "Опыт: больше",
      "Отложенные сверху",
    ]);
    expect(groups("ru").map((row) => row.label)).toEqual([
      "Без группировки",
      "По роли",
      "По опыту",
      "По городу",
      "По формату",
      "По компании",
      "По дате публикации",
    ]);
  });

  test("английские подписи переведены, а не оставлены кириллицей", () => {
    for (const row of [...sorts("en"), ...groups("en")]) {
      expect(row.label.trim()).not.toBe("");
      // Кириллица в английском `<option>` — забытый ключ или подстрочник.
      expect(row.label).not.toMatch(/[А-Яа-яЁё]/);
    }
    expect(sorts("en")[0].label).toBe("Best match");
    expect(groups("en")[0].label).toBe("No grouping");
  });

  test("SORTS и GROUPS — те же подписи, что sorts(\"ru\") и groups(\"ru\")", () => {
    // Экспорт держит компилируемым `map.ts`, который ещё не передаёт язык.
    expect(SORTS).toEqual(sorts("ru"));
    expect(GROUPS).toEqual(groups("ru"));
  });

  test("ключи из подписей проходят проверку значений", () => {
    expect(sortValues.every((value) => isSortKey(value))).toBe(true);
    expect(groupValues.every((value) => isGroupKey(value))).toBe(true);
  });
});

describe("URL и валидация ключей", () => {
  test("group переживает round-trip через URL", () => {
    const parsed = parseFilterParams("?g=city&sort=fresh");
    expect(parsed.group).toBe("city");
    const search = buildQueryString(parsed);
    expect(search).toContain("g=city");
    expect(search).toContain("sort=fresh");
  });

  test("дефолтная группировка не засоряет URL", () => {
    expect(buildQueryString(parseFilterParams(""))).not.toContain("g=");
  });

  test("мусорные ключи отсекаются", () => {
    expect(isSortKey("fresh")).toBe(true);
    expect(isSortKey("bogus")).toBe(false);
    expect(isGroupKey("city")).toBe(true);
    expect(isGroupKey("bogus")).toBe(false);
  });
});
