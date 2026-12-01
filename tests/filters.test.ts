/**
 * Фильтры карты: вилка и её URL-круг. Тест держит три вещи, которые нельзя
 * увидеть без перезагрузки страницы: `?max=0` не теряется, мусор в `min`/`max`
 * не ломает диапазон, а кнопка `#reset` появляется от одного ползунка.
 */
import { describe, expect, test } from "bun:test";
import {
  SALARY_TOP,
  buildQueryString,
  compareBySalary,
  hasActiveFilters,
  parseFilterParams,
  salaryMatches,
} from "../src/lib/filters";

const base = {
  query: "",
  city: "",
  exp: new Set<number>(),
  roles: new Set<number>(),
  formats: new Set<string>(),
  salaryMin: 0,
  salaryMax: SALARY_TOP,
  salaryOnly: false,
  shortlistOnly: false,
  sort: "relevance",
};

describe("parseFilterParams — вилка из URL", () => {
  test("пустая строка даёт полный диапазон", () => {
    const parsed = parseFilterParams("");
    expect(parsed.salaryMin).toBe(0);
    expect(parsed.salaryMax).toBe(SALARY_TOP);
    expect(parsed.salaryOnly).toBe(false);
    expect(parsed.shortlistOnly).toBe(false);
  });

  test("min > max меняются местами, а не дают пустоту", () => {
    const parsed = parseFilterParams("?min=100000&max=50000");
    expect(parsed.salaryMin).toBe(50000);
    expect(parsed.salaryMax).toBe(100000);
  });

  test("?max=0 — валидная граница, а не отсутствие фильтра", () => {
    const parsed = parseFilterParams("?max=0");
    expect(parsed.salaryMax).toBe(0);
  });

  test("?max=0 выживает круг URL → состояние → URL", () => {
    const first = parseFilterParams("?max=0");
    const search = buildQueryString({ ...base, salaryMin: first.salaryMin, salaryMax: first.salaryMax });
    expect(search).toBe("max=0");
    expect(parseFilterParams(`?${search}`).salaryMax).toBe(0);
  });

  test("нечисловой min отбрасывается к 0", () => {
    expect(parseFilterParams("?min=abc").salaryMin).toBe(0);
    expect(parseFilterParams("?min=NaN").salaryMin).toBe(0);
  });

  test("пустой min равен отсутствию ключа", () => {
    expect(parseFilterParams("?min=").salaryMin).toBe(0);
  });

  test("отрицательный min приводится к 0", () => {
    expect(parseFilterParams("?min=-100").salaryMin).toBe(0);
  });

  test("значение за верхом домена клэмпится", () => {
    expect(parseFilterParams("?max=999999").salaryMax).toBe(SALARY_TOP);
  });

  test("только max — нижняя граница остаётся нулём", () => {
    const parsed = parseFilterParams("?max=120000");
    expect(parsed.salaryMin).toBe(0);
    expect(parsed.salaryMax).toBe(120000);
  });

  test("salaryOnly и shortlistOnly читаются из «1»", () => {
    const parsed = parseFilterParams("?salaryOnly=1&shortlistOnly=1");
    expect(parsed.salaryOnly).toBe(true);
    expect(parsed.shortlistOnly).toBe(true);
  });

  test("«0» и отсутствие ключа — это false", () => {
    expect(parseFilterParams("?salaryOnly=0").salaryOnly).toBe(false);
    expect(parseFilterParams("").shortlistOnly).toBe(false);
  });

  test("оба чекбокса выживают круг URL", () => {
    const search = buildQueryString({ ...base, salaryOnly: true, shortlistOnly: true });
    const parsed = parseFilterParams(`?${search}`);
    expect(parsed.salaryOnly).toBe(true);
    expect(parsed.shortlistOnly).toBe(true);
  });
});

describe("buildQueryString — чистка дефолтов", () => {
  test("дефолтное состояние даёт пустую строку", () => {
    expect(buildQueryString(base)).toBe("");
  });

  test("сдвинутый ползунок пишется в URL", () => {
    expect(buildQueryString({ ...base, salaryMin: 80000 })).toBe("min=80000");
    expect(buildQueryString({ ...base, salaryMax: 200000 })).toBe("max=200000");
  });

  test("чужие параметры сохраняются", () => {
    const search = buildQueryString(base, "?utm_source=tg");
    expect(search).toBe("utm_source=tg");
  });

  test("выключенный чекбокс удаляет старый ключ", () => {
    expect(buildQueryString(base, "?salaryOnly=1")).toBe("");
  });
});

describe("hasActiveFilters — кнопка #reset", () => {
  test("без фильтров кнопка скрыта", () => {
    expect(hasActiveFilters(base, "")).toBe(false);
  });

  test("один сдвинутый ползунок уже фильтр", () => {
    expect(hasActiveFilters({ ...base, salaryMin: 50000 }, "")).toBe(true);
    expect(hasActiveFilters({ ...base, salaryMax: 400000 }, "")).toBe(true);
  });

  test("чекбоксы и запрос включают кнопку", () => {
    expect(hasActiveFilters({ ...base, salaryOnly: true }, "")).toBe(true);
    expect(hasActiveFilters({ ...base, shortlistOnly: true }, "")).toBe(true);
    expect(hasActiveFilters(base, "аналитик")).toBe(true);
    expect(hasActiveFilters(base, "   ")).toBe(false);
  });

  test("непустой набор чипов включают кнопку", () => {
    expect(hasActiveFilters({ ...base, exp: new Set([1]) }, "")).toBe(true);
    expect(hasActiveFilters({ ...base, formats: ["удалённо"] }, "")).toBe(true);
  });
});

describe("salaryMatches — вакансия без вилки", () => {
  test("полный диапазон пропускает вакансию без вилки", () => {
    expect(salaryMatches(null, 0, SALARY_TOP)).toBe(true);
    expect(salaryMatches(undefined, 0, SALARY_TOP)).toBe(true);
  });

  test("сдвинутый min отсекает вакансию без вилки", () => {
    expect(salaryMatches(null, 1, SALARY_TOP)).toBe(false);
  });

  test("сдвинутый max отсекает вакансию без вилки", () => {
    expect(salaryMatches(null, 0, SALARY_TOP - 1)).toBe(false);
  });

  test("вилка внутри диапазона проходит, снаружи — нет", () => {
    expect(salaryMatches(120000, 100000, 150000)).toBe(true);
    expect(salaryMatches(90000, 100000, 150000)).toBe(false);
    expect(salaryMatches(160000, 100000, 150000)).toBe(false);
  });
});

describe("compareBySalary", () => {
  const rows = [
    { id: 1, mid: 200000 },
    { id: 2, mid: null },
    { id: 3, mid: 100000 },
    { id: 4, mid: 100000 },
    { id: 5, mid: 300000 },
  ];

  test("по убыванию: вакансии без вилки в конце", () => {
    const sorted = [...rows].sort(compareBySalary("desc"));
    expect(sorted.map((row) => row.id)).toEqual([5, 1, 3, 4, 2]);
  });

  test("по возрастанию: вакансии без вилки тоже в конце", () => {
    const sorted = [...rows].sort(compareBySalary("asc"));
    expect(sorted.map((row) => row.id)).toEqual([3, 4, 1, 5, 2]);
  });

  test("равные вилки — 0, исходный порядок сохраняется", () => {
    const cmp = compareBySalary("desc");
    expect(cmp({ mid: 100000 }, { mid: 100000 })).toBe(0);
    const sorted = [{ id: "a", mid: 100000 }, { id: "b", mid: 100000 }].sort(cmp);
    expect(sorted.map((row) => row.id)).toEqual(["a", "b"]);
  });

  test("две вакансии без вилки равны", () => {
    const cmp = compareBySalary("asc");
    expect(cmp({ mid: null }, { mid: undefined })).toBe(0);
  });
});
