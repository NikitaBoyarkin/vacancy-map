/**
 * Агрегаты страниц `/role/`, `/company/`, `/changes/`. Данные — литералы, не
 * чтение с диска: проверяется арифметика и fallback-цепочка, а не снимок.
 */
import { describe, expect, test } from "bun:test";
import {
  cellFor,
  cityIndex,
  companyIndex,
  groupBy,
  rubMids,
  salaryStats,
  slugify,
  uniqueSlugs,
  type Row,
} from "../src/lib/aggregates";

const row = (over: Partial<Row>): Row => ({
  id: 0,
  company: "Компания",
  city: "Москва",
  role: "данные",
  grade: null,
  experience: "1–3 года",
  workplace: "офис",
  salaryFrom: null,
  salaryTo: null,
  mid: null,
  currency: "RUR",
  gross: null,
  published: "2026-11-20",
  ...over,
});

describe("salaryStats", () => {
  test("меньше трёх значений — null", () => {
    expect(salaryStats([])).toBeNull();
    expect(salaryStats([100000])).toBeNull();
    expect(salaryStats([100000, 200000])).toBeNull();
  });

  test("ровно три значения — процентили с линейной интерполяцией", () => {
    expect(salaryStats([300000, 100000, 200000])).toEqual({
      n: 3,
      p25: 150000,
      median: 200000,
      p75: 250000,
    });
  });

  test("четыре значения — интерполяция между соседями", () => {
    expect(salaryStats([4, 1, 3, 2])).toEqual({ n: 4, p25: 1.75, median: 2.5, p75: 3.25 });
  });

  test("вход не мутируется", () => {
    const mids = [300000, 100000, 200000];
    salaryStats(mids);
    expect(mids).toEqual([300000, 100000, 200000]);
  });
});

describe("rubMids", () => {
  test("оставляет только RUR с непустым mid", () => {
    const rows = [
      row({ id: 1, mid: 100000, currency: "RUR" }),
      row({ id: 2, mid: null, currency: "RUR" }),
      row({ id: 3, mid: 5000, currency: "USD" }),
      row({ id: 4, mid: 400000, currency: null }),
      row({ id: 5, mid: 200000, currency: "RUR" }),
    ];
    expect(rubMids(rows)).toEqual([100000, 200000]);
  });
});

describe("cellFor — fallback-цепочка", () => {
  test("роль и опыт: выборка ступени >= 3 побеждает первой", () => {
    const rows = [
      row({ id: 1, role: "данные", experience: "3–6 лет", mid: 100000 }),
      row({ id: 2, role: "данные", experience: "3–6 лет", mid: 200000 }),
      row({ id: 3, role: "данные", experience: "3–6 лет", mid: 300000 }),
      row({ id: 4, role: "продуктовый", experience: "1–3 года", mid: 500000 }),
      row({ id: 5, role: "продуктовый", experience: "1–3 года", mid: 600000 }),
    ];
    expect(cellFor(rows, { role: "данные", experience: "3–6 лет" })).toEqual({
      n: 3,
      median: 200000,
      withSalary: 3,
      source: "роль и опыт",
    });
  });

  test("роль: ячейка мала, но роль целиком — нет", () => {
    const rows = [
      row({ id: 1, role: "данные", experience: "1–3 года", mid: 100000 }),
      row({ id: 2, role: "данные", experience: "1–3 года", mid: 200000 }),
      row({ id: 3, role: "данные", experience: "3–6 лет", mid: 300000 }),
      row({ id: 4, role: "данные", experience: "3–6 лет", mid: null }),
      row({ id: 5, role: "системный", experience: "3–6 лет", mid: 900000 }),
      row({ id: 6, role: "системный", experience: "3–6 лет", mid: null }),
    ];
    expect(cellFor(rows, { role: "данные", experience: "3–6 лет" })).toEqual({
      n: 4,
      median: 200000,
      withSalary: 3,
      source: "роль",
    });
  });

  test("опыт: роль мала, но опыт целиком — нет", () => {
    const rows = [
      row({ id: 1, role: "данные", experience: "1–3 года", mid: 100000 }),
      row({ id: 2, role: "данные", experience: "1–3 года", mid: 200000 }),
      row({ id: 3, role: "продуктовый", experience: "1–3 года", mid: 300000 }),
      row({ id: 4, role: "продуктовый", experience: "1–3 года", mid: 400000 }),
      row({ id: 5, role: "системный", experience: "1–3 года", mid: 500000 }),
      row({ id: 6, role: "системный", experience: "3–6 лет", mid: 600000 }),
      row({ id: 7, role: "системный", experience: "3–6 лет", mid: null }),
    ];
    expect(cellFor(rows, { role: "данные", experience: "1–3 года" })).toEqual({
      n: 5,
      median: 300000,
      withSalary: 5,
      source: "опыт",
    });
  });

  test("весь рынок: ни роль, ни опыт не набирают трёх", () => {
    const rows = [
      row({ id: 1, role: "данные", experience: "1–3 года", mid: 100000 }),
      row({ id: 2, role: "данные", experience: "1–3 года", mid: 200000 }),
      row({ id: 3, role: "продуктовый", experience: "3–6 лет", mid: 300000 }),
      row({ id: 4, role: "продуктовый", experience: "3–6 лет", mid: 400000 }),
      row({ id: 5, role: "системный", experience: "6+ лет", mid: 500000 }),
      row({ id: 6, role: "системный", experience: "6+ лет", mid: 600000 }),
    ];
    expect(cellFor(rows, { role: "данные", experience: "1–3 года" })).toEqual({
      n: 6,
      median: 350000,
      withSalary: 6,
      source: "весь рынок",
    });
  });

  test("все ступени меньше трёх — null", () => {
    const rows = [
      row({ id: 1, role: "данные", experience: "1–3 года", mid: 100000 }),
      row({ id: 2, role: "данные", experience: "1–3 года", mid: 200000 }),
    ];
    expect(cellFor(rows, { role: "данные", experience: "1–3 года" })).toBeNull();
  });

  test("без фильтров — сразу весь рынок", () => {
    const rows = [
      row({ id: 1, mid: 100000 }),
      row({ id: 2, mid: 200000 }),
      row({ id: 3, mid: 300000 }),
    ];
    expect(cellFor(rows)?.source).toBe("весь рынок");
    expect(cellFor(rows)?.n).toBe(3);
  });
});

describe("groupBy", () => {
  const rows: Row[] = [
    ...Array.from({ length: 7 }, (_, index) =>
      row({ id: index + 1, company: "Альфа", mid: 100000 + index * 10000 }),
    ),
    ...Array.from({ length: 5 }, (_, index) =>
      row({ id: 100 + index, company: "Бета", mid: 200000 + index * 10000 }),
    ),
    ...Array.from({ length: 4 }, (_, index) =>
      row({ id: 200 + index, company: "Гамма", mid: 300000 }),
    ),
  ];

  test("группы меньше пяти отбрасываются, порядок — по n", () => {
    const groups = groupBy(rows, (item) => item.company);
    expect(groups.map((group) => group.key)).toEqual(["Альфа", "Бета"]);
    expect(groups[0].n).toBe(7);
    expect(groups[0].rows.length).toBe(7);
    expect(groups[0].withSalary).toBe(7);
    expect(groups[0].median).toBe(130000);
    expect(groups.some((group) => group.key === "Гамма")).toBe(false);
  });

  test("n >= 5, но вилок меньше трёх — медианы нет, покрытие честное", () => {
    const sparse = Array.from({ length: 5 }, (_, index) =>
      row({ id: 300 + index, company: "Один", mid: index < 2 ? 100000 + index * 1000 : null }),
    );
    const [group] = groupBy(sparse, (item) => item.company);
    expect(group.n).toBe(5);
    expect(group.withSalary).toBe(2);
    expect(group.median).toBeNull();
  });
});

describe("slugify и uniqueSlugs", () => {
  test("кириллица транслитерируется, мусор схлопывается", () => {
    expect(slugify("Альфа-Банк")).toBe("alfa-bank");
    expect(slugify("  СБЕР  ")).toBe("sber");
    expect(slugify("Ozon")).toBe("ozon");
    expect(slugify("Т-Банк")).toBe("t-bank");
    expect(slugify("***")).toBe("company");
  });

  test("единственное написание сохраняет чистый слаг", () => {
    expect(uniqueSlugs(["Сбер", "Ozon"]).get("Сбер")).toBe("sber");
  });

  test("коллизия латиницы и кириллицы разводится хешем детерминированно", () => {
    const names = ["Сбер", "Sber", "Ozon"];
    const first = uniqueSlugs(names);
    const second = uniqueSlugs(names);
    expect(first.size).toBe(3);
    expect(first.get("Ozon")).toBe("ozon");
    expect(first.get("Сбер")).toMatch(/^sber-[0-9a-f]{4}$/);
    expect(first.get("Sber")).toMatch(/^sber-[0-9a-f]{4}$/);
    expect(first.get("Сбер")).not.toBe(first.get("Sber"));
    expect([...first]).toEqual([...second]);
  });
});

describe("companyIndex", () => {
  const rows: Row[] = [
    ...Array.from({ length: 4 }, (_, index) =>
      row({ id: index + 1, company: "Бета", mid: 200000 + index * 20000 }),
    ),
    ...Array.from({ length: 3 }, (_, index) =>
      row({ id: 100 + index, company: "Альфа", mid: 100000 + index * 50000 }),
    ),
    ...Array.from({ length: 2 }, (_, index) => row({ id: 200 + index, company: "Гамма" })),
  ];

  test("n >= 3, порядок по n, share — доля от всего массива", () => {
    const index = companyIndex(rows);
    expect(index.map((entry) => entry.company)).toEqual(["Бета", "Альфа"]);
    expect(index.map((entry) => entry.slug)).toEqual(["beta", "alfa"]);
    expect(index[0].n).toBe(4);
    expect(index[0].share).toBeCloseTo(4 / 9);
    expect(index[1].share).toBeCloseTo(3 / 9);
    expect(index[0].median).toBe(230000);
  });

  test("limit ограничивает топ", () => {
    expect(companyIndex(rows, 1).map((entry) => entry.company)).toEqual(["Бета"]);
  });

  test("слаги разных работодателей не сталкиваются", () => {
    const alike = [
      ...Array.from({ length: 3 }, (_, index) => row({ id: index, company: "Сбер" })),
      ...Array.from({ length: 3 }, (_, index) => row({ id: 10 + index, company: "Sber" })),
    ];
    const index = companyIndex(alike);
    expect(index).toHaveLength(2);
    expect(new Set(index.map((entry) => entry.slug)).size).toBe(2);
  });

  test("пустой вход — пустой индекс", () => {
    expect(companyIndex([])).toEqual([]);
  });
});

describe("cityIndex — города-хабы", () => {
  const rows: Row[] = [
    ...Array.from({ length: 4 }, (_, index) =>
      row({ id: index + 1, city: "Москва", mid: 200000 + index * 20000 }),
    ),
    ...Array.from({ length: 3 }, (_, index) => row({ id: 100 + index, city: "Казань" })),
    ...Array.from({ length: 2 }, (_, index) => row({ id: 200 + index, city: "Омск" })),
    row({ id: 300, city: "  ", mid: 100000 }),
  ];

  test("порог n >= 3, порядок по числу вакансий", () => {
    const index = cityIndex(rows);
    expect(index.map((entry) => entry.city)).toEqual(["Москва", "Казань"]);
    expect(index.map((entry) => entry.n)).toEqual([4, 3]);
    expect(index[0].median).toBe(230000);
  });

  test("город из двух вакансий не получает медиану-факт и не становится хабом", () => {
    expect(cityIndex(rows).some((entry) => entry.city === "Омск")).toBe(false);
  });

  test("пустой город не сравнивается с настоящим", () => {
    expect(cityIndex(rows, 1).some((entry) => entry.city === "Без города")).toBe(true);
  });

  test("слаги уникальны и стабильны", () => {
    const first = cityIndex(rows);
    const second = cityIndex(rows);
    expect(first.map((entry) => entry.slug)).toEqual(second.map((entry) => entry.slug));
    expect(new Set(first.map((entry) => entry.slug)).size).toBe(first.length);
  });
});
