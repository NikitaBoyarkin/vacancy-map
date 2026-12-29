/**
 * Разрезы-вкладки `/vacancy/` как доски: свои оси, свои дефолты, поиск по
 * источнику.
 *
 * Гейт держит три вещи, которые иначе молча разъедутся:
 *
 * 1. Оси разреза — те, что у его строк есть: у «Без вилки» не может появиться
 *    денежная ось, у «Других источников» — роли, опыта и даты, у архива —
 *    свежести. Скрипт валидирует адрес по этим же спискам, поэтому ось в
 *    `?no-salary-g=` без пункта в select откатится к дефолту.
 * 2. Дефолт разреза — то, под что собрана серверная разметка: `source` у
 *    источников, `role` у остальных. Смена дефолта без пересборки колонок
 *    разошлась бы с HTML.
 * 3. Подписи осей-данных (компания, город, источник) приходят из снимка, а
 *    пустое значение — словами, а не пустой группой.
 */
import { describe, expect, test } from "bun:test";
import type { VacancyItem } from "../src/lib/vacancy-board";
import {
  describeVacancyGroup,
  sliceBoardTools,
  vacancyBoard,
  vacancySearchIndex,
  vacancyTableColumns,
} from "../src/lib/vacancy-board";
import { rank } from "../src/lib/search";

const SNAPSHOT = "2026-12-07";

const item = (over: Partial<VacancyItem> = {}): VacancyItem => ({
  id: 1,
  title: "Аналитик данных",
  company: "Яндекс",
  city: "Москва",
  role: "данные",
  experience: "1–3 года",
  workplace: "офис",
  grade: "middle",
  published: "2026-12-06",
  salaryFrom: 100_000,
  salaryTo: 150_000,
  mid: 125_000,
  currency: "RUR",
  ...over,
});

describe("sliceBoardTools", () => {
  test("«Без вилки» не предлагает денежных осей", () => {
    const tools = sliceBoardTools("no-salary", "ru");
    const groups = tools.groups.map((option) => option.value);
    const sorts = tools.sorts.map((option) => option.value);
    expect(groups).not.toContain("salary");
    expect(sorts).not.toContain("salary-desc");
    expect(sorts).not.toContain("salary-asc");
    // Оси, которые у среза есть, остаются: срез — не «доска без инструментов».
    expect(groups).toEqual(["role", "company", "experience", "workplace", "age"]);
    expect(tools.defaultGroup).toBe("role");
  });

  test("«Другие источники» группируются по источнику, компании, городу и формату", () => {
    const tools = sliceBoardTools("external", "ru");
    expect(tools.groups.map((option) => option.value)).toEqual([
      "company",
      "city",
      "workplace",
      "source",
    ]);
    expect(tools.sorts.map((option) => option.value)).toEqual(["title", "company"]);
    expect(tools.defaultGroup).toBe("source");
    expect(tools.defaultSort).toBe("title");
  });

  test("у архива нет оси свежести, у свежих есть все", () => {
    expect(sliceBoardTools("closed", "ru").groups.map((o) => o.value)).toEqual([
      "role",
      "company",
      "experience",
      "workplace",
      "salary",
    ]);
    expect(sliceBoardTools("fresh", "ru").groups).toHaveLength(6);
    expect(sliceBoardTools("fresh", "ru").sorts).toHaveLength(6);
  });

  test("подписи осей на двух языках, дефолты одни", () => {
    const ru = sliceBoardTools("external", "ru");
    const en = sliceBoardTools("external", "en");
    expect(ru.groups.map((o) => o.label)).toEqual([
      "По компании",
      "По городу",
      "По формату",
      "По источнику",
    ]);
    expect(en.groups.map((o) => o.label)).toEqual([
      "By company",
      "By city",
      "By format",
      "By source",
    ]);
    expect(en.defaultGroup).toBe(ru.defaultGroup);
    expect(en.defaultSort).toBe(ru.defaultSort);
  });
});

describe("describeVacancyGroup: оси разрезов", () => {
  test("компания — данные; пустая — словами, а не пустой группой", () => {
    const company = describeVacancyGroup("ru", item({ company: "Авито" }), "company", SNAPSHOT);
    expect(company.id).toBe("company-Авито");
    expect(company.label).toBe("Авито");
    const empty = describeVacancyGroup("ru", item({ company: "" }), "company", SNAPSHOT);
    expect(empty.id).toBe("company-none");
    expect(empty.label).toBe("компания не указана");
  });

  test("город переводится на английском, id — значение снимка", () => {
    const ru = describeVacancyGroup("ru", item({ city: "Санкт-Петербург" }), "city", SNAPSHOT);
    const en = describeVacancyGroup("en", item({ city: "Санкт-Петербург" }), "city", SNAPSHOT);
    expect(ru.id).toBe(en.id);
    expect(ru.label).toBe("Санкт-Петербург");
    expect(en.label).not.toBe(ru.label);
    const empty = describeVacancyGroup("en", item({ city: "" }), "city", SNAPSHOT);
    expect(empty.label).toBe("city not listed");
  });

  test("источник — подпись карточки, а не служебный ключ", () => {
    const group = describeVacancyGroup(
      "ru",
      item({ source: "career.avito.com" }),
      "source",
      SNAPSHOT,
    );
    expect(group.id).toBe("source-career.avito.com");
    expect(group.label).toBe("career.avito.com");
    expect(describeVacancyGroup("en", item({ source: "" }), "source", SNAPSHOT).label).toBe(
      "source not listed",
    );
  });

  test("доска упорядочивает оси-данные числом вакансий", () => {
    const items = [
      item({ id: 1, source: "career.avito.com" }),
      item({ id: 2, source: "career.habr.com" }),
      item({ id: 3, source: "career.habr.com" }),
    ];
    const groups = vacancyBoard(items, "source", "title", SNAPSHOT, "ru");
    expect(groups.map((group) => group.key)).toEqual([
      "source-career.habr.com",
      "source-career.avito.com",
    ]);
    expect(groups.map((group) => group.vacancies)).toEqual([2, 1]);
  });
});

describe("таблица и поиск разреза", () => {
  test("без дат колонка «Опубликована» не печатается вовсе", () => {
    const columns = vacancyTableColumns("ru", { withDate: false });
    expect(columns.map((column) => column.id)).toEqual(["title", "salary", "details"]);
    expect(vacancyTableColumns("ru").map((column) => column.id)).toContain("published");
  });

  test("источник ищется так же, как подпись карточки", () => {
    const entries = [
      item({ id: 1, title: "Продуктовый аналитик", source: "career.avito.com" }),
      item({ id: 2, title: "Дата-инженер", source: "career.habr.com" }),
    ];
    const found = rank(vacancySearchIndex(entries), "habr").items;
    expect(found.map((entry) => entry.id)).toEqual([2]);
  });
});
