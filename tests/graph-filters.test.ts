/**
 * Группы фильтров графа: оси и значения внутри оси.
 *
 * Тест держит то, что иначе проверяется только кликами в браузере: снятая
 * галочка роли на графе вакансий обязана гасить и листья этой роли, а не один
 * хаб; фильтруемый узел принадлежит ровно одному значению; пустых осей нет.
 */
import { describe, expect, test } from "bun:test";
import { cityIndex, companyIndex, uniqueSlugs } from "../src/lib/aggregates";
import { buildGraphFilters, filterKeyOf } from "../src/lib/graph-filters";
import {
  ROLE_ORDER,
  buildMarketGraph,
  buildVacancyGraph,
  type GraphData,
  type VacancyRow,
} from "../src/lib/vacancy-graph";

const row = (over: Partial<VacancyRow>): VacancyRow => ({
  title: "Аналитик",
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

const rows: VacancyRow[] = [
  row({ id: 1, role: "данные", company: "А", city: "Москва" }),
  row({ id: 2, role: "данные", company: "А", city: "Москва", mid: 200000 }),
  row({ id: 6, role: "данные", company: "А", city: "Москва", mid: 300000 }),
  row({ id: 3, role: "продуктовый", company: "Б", city: "Москва" }),
  row({ id: 4, role: "BI и веб", company: "Б", city: "Казань" }),
  row({ id: 7, role: "BI и веб", company: "Б", city: "Казань", mid: 150000 }),
  row({ id: 5, role: "системный", company: "В", city: "Казань" }),
];

const roleSlugs = uniqueSlugs(ROLE_ORDER);

function market(): GraphData {
  return buildMarketGraph({
    rows,
    companies: companyIndex(rows, 10),
    cities: cityIndex(rows, 1),
    roleSlugs,
  });
}

function vacancies(): GraphData {
  return buildVacancyGraph({ rows, roleSlugs });
}

/** Все узлы, у которых есть ключ фильтра, — ожидаемое покрытие. */
function filterable(graph: GraphData): string[] {
  return graph.nodes.filter((node) => filterKeyOf(node) !== "").map((node) => node.id).sort();
}

function coveredIds(filters: ReturnType<typeof buildGraphFilters>): string[] {
  return filters.flatMap((axis) => axis.values.flatMap((value) => value.ids)).sort();
}

describe("buildGraphFilters", () => {
  test("порядок осей фиксирован: роли, города, компании", () => {
    expect(buildGraphFilters(market()).map((axis) => axis.key)).toEqual(["role", "city", "company"]);
  });

  test("ось без узлов не рендерится: у графа вакансий только роли", () => {
    expect(buildGraphFilters(vacancies()).map((axis) => axis.key)).toEqual(["role"]);
  });

  test("каждый фильтруемый узел покрыт ровно одним значением", () => {
    for (const graph of [market(), vacancies()]) {
      const covered = coveredIds(buildGraphFilters(graph));
      // Ни одного дубля: иначе снятая галочка гасила бы узел соседней оси.
      expect(new Set(covered).size).toBe(covered.length);
      expect(covered).toEqual(filterable(graph));
    }
  });

  test("значение роли на графе вакансий покрывает роль и все её листья", () => {
    const axis = buildGraphFilters(vacancies()).find((item) => item.key === "role")!;
    const value = axis.values.find((item) => item.key === "role:данные")!;
    const dataLeaves = rows.filter((item) => item.role === "данные").map((item) => `vacancy:${item.id}`);
    // Хаб и листья — а не один хаб: иначе фильтр гасил бы точку из 267.
    expect(value.ids.sort()).toEqual(["role:данные", ...dataLeaves].sort());
    expect(value.count).toBe(dataLeaves.length);
  });

  test("число рядом со значением — вакансии хаба, а не узлы оси", () => {
    const axis = buildGraphFilters(market()).find((item) => item.key === "city")!;
    const moscow = axis.values.find((item) => item.key === "city:Москва")!;
    expect(moscow.count).toBe(4);
    // Значение города покрывает только сам хаб: города на рынке не группируют узлы.
    expect(moscow.ids).toEqual(["city:Москва"]);
  });

  test("корень и узлы-оси не попадают в фильтр", () => {
    const values = buildGraphFilters(market()).flatMap((axis) => axis.values);
    const keys = new Set(values.map((value) => value.key));
    expect(keys.has("root")).toBe(false);
    expect(keys.has("type:role")).toBe(false);
  });

  test("результат детерминирован: повторная сборка даёт те же значения", () => {
    expect(buildGraphFilters(market())).toEqual(buildGraphFilters(market()));
    expect(buildGraphFilters(vacancies())).toEqual(buildGraphFilters(vacancies()));
  });
});

describe("filterKeyOf", () => {
  test("хаб фильтруется собой, лист — своей ролью, служебный узел — никем", () => {
    expect(filterKeyOf({ id: "city:Москва", label: "Москва", kind: "city", group: "city", url: "city/moskva/" })).toBe(
      "city:Москва",
    );
    expect(
      filterKeyOf({ id: "vacancy:7", label: "Аналитик", kind: "vacancy", group: "данные", url: "vacancy/7/" }),
    ).toBe("role:данные");
    expect(filterKeyOf({ id: "root", label: "Рынок", kind: "root", group: "root", url: "" })).toBe("");
    expect(filterKeyOf({ id: "type:role", label: "Роли", kind: "type", group: "type", url: "role/" })).toBe("");
  });
});
