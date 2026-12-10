/**
 * Группы фильтров графа: оси и значения внутри оси.
 *
 * Тест держит то, что иначе проверяется только кликами в браузере: снятая
 * галочка роли на графе вакансий обязана гасить и листья этой роли, а не один
 * хаб; фильтруемый узел принадлежит ровно одному значению; пустых осей нет.
 *
 * Вторая половина — язык: `key` значения остаётся ключом узла (`city:Москва`)
 * при любом языке, потому что по нему граф находит узел, а переводится только
 * подпись. Русская ветка `localizeGraph` обязана возвращать граф байт в байт —
 * иначе русская страница поменялась бы вместе с переводом.
 */
import { describe, expect, test } from "bun:test";
import { cityIndex, companyIndex, uniqueSlugs } from "../src/lib/aggregates";
import { buildGraphFilters, filterKeyOf, localizeGraph, nodeLabel } from "../src/lib/graph-filters";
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

describe("язык подписей", () => {
  test("ось переводится, ключи значений остаются ключами узлов", () => {
    const axes = buildGraphFilters(market(), "en");
    expect(axes.map((axis) => axis.label)).toEqual(["Roles", "Cities", "Companies"]);
    // Ключ — идентификатор узла, а не подпись: по нему граф ищет, что скрыть.
    const city = axes.find((axis) => axis.key === "city")!;
    expect(city.values.map((value) => value.key)).toContain("city:Москва");
    // Подпись — на языке страницы: экзоним города и роль из словаря данных.
    expect(city.values.find((value) => value.key === "city:Москва")!.label).toBe("Moscow");
    const role = buildGraphFilters(vacancies(), "en")[0].values;
    expect(role.map((value) => value.label)).toEqual(["Product", "Data", "BI & web", "Systems"]);
  });

  test("русская ветка localizeGraph возвращает граф байт в байт", () => {
    // Перевод не должен задевать русскую страницу: «Рынок аналитики»,
    // «Роли: 5» и «вакансий: 4» — те же литералы, что строит vacancy-graph.ts.
    expect(localizeGraph(market(), "ru")).toEqual(market());
    expect(localizeGraph(vacancies(), "ru")).toEqual(vacancies());
  });

  test("английская ветка переводит ярлыки хабов и текст подсказки", () => {
    const localized = localizeGraph(market(), "en");
    const root = localized.nodes.find((node) => node.kind === "root")!;
    expect(root.label).toBe("Analytics market");
    expect(root.meta).toBe("jobs: 7");

    const role = localized.nodes.find((node) => node.id === "role:данные")!;
    expect(role.label).toBe("Data");

    const city = localized.nodes.find((node) => node.id === "city:Москва")!;
    expect(city.label).toBe("Moscow");
    expect(city.meta).toBe("jobs: 4");

    // Город-хаб «Казань» — тоже экзоним, а не транслитерация.
    expect(localized.nodes.find((node) => node.label === "Kazan")).toBeDefined();

    // Компания — как написал работодатель, без перевода.
    expect(localized.nodes.some((node) => node.kind === "company" && node.label === "А")).toBe(true);
  });

  test("подсказка листа собирается страницей, а не компонентом", () => {
    // У компонента нет строк снимка: город-экзоним и деньги знает только
    // страница, поэтому формат листа приходит колбэком.
    const localized = localizeGraph(vacancies(), "en", (id) => `meta ${id}`);
    const leaf = localized.nodes.find((node) => node.kind === "vacancy")!;
    expect(leaf.meta).toBe(`meta ${Number(leaf.id.replace("vacancy:", ""))}`);
  });

  test("nodeLabel идемпотентна: повторный проход не портит подпись", () => {
    const once = localizeGraph(market(), "en");
    expect(localizeGraph(once, "en")).toEqual(once);
    const city = once.nodes.find((node) => node.kind === "city" && node.label === "Moscow")!;
    expect(nodeLabel("en", city)).toBe("Moscow");
  });

  test("заглушка «Без компании» — наша подпись, а не бренд", () => {
    // Пустое поле работодателя `companyIndex()` подписывает заглушкой, и
    // страница этой «компании» на английском называется так же.
    const hub = { id: "company:Без компании", label: "Без компании", kind: "company" as const, group: "company", url: "company/x/" };
    expect(nodeLabel("en", hub)).toBe("No company named");
    expect(nodeLabel("ru", hub)).toBe("Без компании");
    // Настоящее имя работодателя не трогаем даже косвенно.
    expect(nodeLabel("en", { ...hub, label: "Яндекс" })).toBe("Яндекс");
  });
});
