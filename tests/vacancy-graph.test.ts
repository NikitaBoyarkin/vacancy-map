/**
 * Граф `/graph/`: модель и раскладка без DOM и без чтения снимка.
 *
 * Тест держит то, что иначе видно только глазами в браузере: каждая вакансия
 * привязана к своей роли, в графе нет узла без адреса, нет висячих рёбер и
 * дублей, а раскладка детерминирована и не выходит за мир.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { cityIndex, companyIndex, uniqueSlugs } from "../src/lib/aggregates";
import { layoutAxis, layoutMarket, layoutRoleMarket, layoutVacancies } from "../src/lib/graph-layout";
import {
  ROLE_ORDER,
  buildAxisGraph,
  buildMarketGraph,
  buildRoleMarketGraph,
  buildVacancyGraph,
  featuredRoles,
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

function assertGraphHealth(nodes: { id: string; url: string; x?: number; y?: number }[], links: { source: string; target: string }[]) {
  const ids = new Set(nodes.map((node) => node.id));
  expect(ids.size).toBe(nodes.length);
  for (const node of nodes) {
    // Единственный узел без собственной страницы — корень: он ведёт на карту,
    // то есть на пустой url, который компонент превращает в `base`.
    if (node.id !== "root") expect(node.url.length).toBeGreaterThan(0);
  }
  const keys = new Set<string>();
  for (const link of links) {
    expect(ids.has(link.source)).toBe(true);
    expect(ids.has(link.target)).toBe(true);
    const key = [link.source, link.target].sort().join("\u0000");
    expect(keys.has(key)).toBe(false);
    keys.add(key);
  }
}

describe("buildMarketGraph", () => {
  const cities = cityIndex(rows, 1);
  const companies = companyIndex(rows, 10);
  const graph = buildMarketGraph({ rows, companies, cities, roleSlugs });

  test("корень, три оси и хабы без висячих рёбер", () => {
    expect(graph.nodes.filter((node) => node.kind === "root")).toHaveLength(1);
    expect(graph.nodes.filter((node) => node.kind === "type")).toHaveLength(3);
    assertGraphHealth(graph.nodes, graph.links);
  });

  test("каждая компания связана с ролью и городом, где у неё есть вакансии", () => {
    const has = (source: string, target: string) =>
      graph.links.some((link) => link.source === source && link.target === target);
    expect(has("company:А", "role:данные")).toBe(true);
    expect(has("company:А", "city:Москва")).toBe(true);
    expect(has("company:Б", "city:Казань")).toBe(true);
    expect(has("city:Казань", "role:BI и веб")).toBe(true);
  });

  test("хаб-узел без страницы не появляется: в графе только переданные хабы", () => {
    // companyIndex(…, 10) не отбрасывает никого из трёх компаний, но если бы
    // отбросил — ссылки на них не должно быть.
    const companyIds = new Set(companies.map((company) => `company:${company.company}`));
    for (const node of graph.nodes.filter((item) => item.kind === "company")) {
      expect(companyIds.has(node.id)).toBe(true);
    }
  });

  test("латеральные рёбра помечены signal, иерархия — core", () => {
    expect(graph.links.find((link) => link.source === "company:А")?.type).toBe("signal");
    expect(graph.links.find((link) => link.source === "root")?.type).toBe("core");
  });
});

describe("buildVacancyGraph", () => {
  const graph = buildVacancyGraph({ rows, roleSlugs });

  test("одна роль-хаб на каждую встреченную роль", () => {
    const roles = graph.nodes.filter((node) => node.kind === "role");
    expect(roles.map((node) => node.group).sort()).toEqual([...new Set(rows.map((r) => r.role))].sort());
  });

  test("у вакансии есть хаб роли и соседи-вакансии, а не одно ребро", () => {
    const vacancies = graph.nodes.filter((node) => node.kind === "vacancy");
    expect(vacancies).toHaveLength(rows.length);
    const rolePeers = (role: string) => rows.filter((item) => item.role === role).length - 1;
    for (const row of rows) {
      const node = graph.nodes.find((item) => item.id === `vacancy:${row.id}`);
      expect(node?.url).toBe(`vacancy/${row.id}/`);
      expect(node?.group).toBe(row.role);
      const own = graph.links.filter(
        (link) => link.source === `vacancy:${row.id}` || link.target === `vacancy:${row.id}`,
      );
      // Роль — иерархия, соседи — латеральные рёбра. Роль из одной вакансии
      // соседей не имеет, поэтому обещанный пол — min(два, сколько есть).
      const hub = own.filter((link) => link.type === "member");
      expect(hub).toHaveLength(1);
      expect(own.filter((link) => link.type === "signal")).toHaveLength(
        Math.min(2, rolePeers(row.role)),
      );
    }
    assertGraphHealth(graph.nodes, graph.links);
  });
});

describe("соседи вакансий в графе", () => {
  /** Пять вакансий одной роли — минимум, на котором пол из двух проверяем. */
  const cluster = Array.from({ length: 5 }, (_, i) =>
    row({
      id: 300 + i,
      role: "данные",
      company: `К${i}`,
      city: i % 2 ? "Москва" : "Казань",
      mid: 100000 + i * 10000,
    }),
  );
  const graph = buildVacancyGraph({ rows: cluster, roleSlugs });

  test("у каждой вакансии ровно два соседа, и связь взаимна", () => {
    const key = (link: { source: string; target: string }) =>
      [link.source, link.target].sort().join("\u0000");
    for (const item of cluster) {
      const own = graph.links.filter(
        (link) => link.source === `vacancy:${item.id}` || link.target === `vacancy:${item.id}`,
      );
      const siblings = own.filter((link) => link.type === "signal");
      expect(siblings).toHaveLength(2);
      for (const link of siblings) {
        const other = link.source === `vacancy:${item.id}` ? link.target : link.source;
        // Ребро одно и то же с обеих сторон: пара, а не две направленные
        // ссылки. Поэтому сосед видит эту связь в своём списке.
        const onOther = graph.links.filter(
          (item) => item.source === other || item.target === other,
        );
        expect(onOther.some((back) => key(back) === key(link))).toBe(true);
      }
    }
  });

  test("сосед — вакансия той же роли: сектор графа не пересекается хордой", () => {
    for (const link of graph.links.filter((item) => item.type === "signal")) {
      const roleOf = (id: string) => graph.nodes.find((node) => node.id === id)?.group;
      expect(roleOf(link.target)).toBe(roleOf(link.source));
    }
  });

  test("латеральные рёбра не дублируются и не висят на хабе", () => {
    const keys = new Set<string>();
    for (const link of graph.links.filter((item) => item.type === "signal")) {
      expect(link.source.startsWith("vacancy:")).toBe(true);
      expect(link.target.startsWith("vacancy:")).toBe(true);
      const key = [link.source, link.target].sort().join("\u0000");
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });
});

describe("layoutVacancies", () => {
  const graph = buildVacancyGraph({ rows, roleSlugs });
  const first = layoutVacancies(graph, { width: 900, height: 700 });
  const second = layoutVacancies(buildVacancyGraph({ rows, roleSlugs }), { width: 900, height: 700 });

  test("координаты конечны и не выходят за мир", () => {
    for (const node of first.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x!).toBeGreaterThanOrEqual(0);
      expect(node.x!).toBeLessThanOrEqual(900);
      expect(node.y!).toBeGreaterThanOrEqual(0);
      expect(node.y!).toBeLessThanOrEqual(700);
    }
  });

  test("раскладка детерминирована", () => {
    expect(first.nodes.map((node) => [node.id, node.x, node.y])).toEqual(
      second.nodes.map((node) => [node.id, node.x, node.y]),
    );
  });

  test("вакансии одной роли лежат в своём секторе относительно хаба", () => {
    const hub = first.nodes.find((node) => node.kind === "role" && node.group === "данные")!;
    const angleOf = (node: { x?: number; y?: number }) => Math.atan2((node.y ?? 0) - 350, (node.x ?? 0) - 450);
    const hubAngle = Math.atan2(hub.y! - 350, hub.x! - 450);
    for (const node of first.nodes.filter((item) => item.kind === "vacancy" && item.group === "данные")) {
      expect(Math.abs(angleOf(node) - hubAngle)).toBeLessThan(Math.PI / 2);
    }
  });
});

describe("layoutMarket", () => {
  const graph = buildMarketGraph({ rows, cities: cityIndex(rows, 1), companies: companyIndex(rows, 10), roleSlugs });
  const laid = layoutMarket(graph, { width: 1000, height: 800 });

  test("координаты в мире и детерминированы", () => {
    for (const node of laid.nodes) {
      expect(Number.isFinite(node.x)).toBe(true);
      expect(Number.isFinite(node.y)).toBe(true);
      expect(node.x!).toBeGreaterThanOrEqual(0);
      expect(node.x!).toBeLessThanOrEqual(1000);
      expect(node.y!).toBeGreaterThanOrEqual(0);
      expect(node.y!).toBeLessThanOrEqual(800);
    }
    const again = layoutMarket(
      buildMarketGraph({ rows, cities: cityIndex(rows, 1), companies: companyIndex(rows, 10), roleSlugs }),
      { width: 1000, height: 800 },
    );
    expect(laid.nodes.map((node) => [node.id, node.x, node.y])).toEqual(
      again.nodes.map((node) => [node.id, node.x, node.y]),
    );
  });
});

describe("реальный снимок", () => {
  const snapshot = JSON.parse(
    readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
  ) as {
    roles: string[];
    experience: string[];
    cities: [string, ...unknown[]][];
    vacancies: [number, string, number, number, number, string, ...unknown[]][];
  };
  const snapshotRows: VacancyRow[] = snapshot.vacancies.map((item) => ({
    id: item[0],
    title: item[1],
    company: (item[5] ?? "").trim(),
    city: snapshot.cities[item[2]][0],
    role: snapshot.roles[item[13] as number] as VacancyRow["role"],
    grade: null,
    experience: snapshot.experience[item[14] as number] as VacancyRow["experience"],
    workplace: "офис",
    salaryFrom: null,
    salaryTo: null,
    mid: (item[8] as number | null) ?? null,
    currency: "RUR",
    gross: null,
    published: "2026-11-20",
  }));
  const graph = buildVacancyGraph({ rows: snapshotRows, roleSlugs });

  test("у каждой вакансии минимум два соседа-вакансии и хаб роли", () => {
    for (const row of snapshotRows) {
      const own = graph.links.filter(
        (link) => link.source === `vacancy:${row.id}` || link.target === `vacancy:${row.id}`,
      );
      expect(own.filter((link) => link.type === "member")).toHaveLength(1);
      expect(own.filter((link) => link.type === "signal").length).toBeGreaterThanOrEqual(2);
    }
    assertGraphHealth(graph.nodes, graph.links);
  });

  test("сосед всегда из своей роли, ребро одно на пару и общее для обоих", () => {
    const roleOf = new Map(graph.nodes.map((node) => [node.id, node.group]));
    const keys = new Set<string>();
    for (const link of graph.links.filter((item) => item.type === "signal")) {
      expect(roleOf.get(link.source)).toBe(roleOf.get(link.target));
      const key = [link.source, link.target].sort().join("\u0000");
      expect(keys.has(key)).toBe(false);
      keys.add(key);
      // Одно ребро на пару: оно и есть взаимность графа. Второй линии с
      // обратными концами быть не должно — иначе дубль на картинке.
      const reversed = graph.links.filter(
        (item) => item.type === "signal" && item.source === link.target && item.target === link.source,
      );
      expect(reversed).toHaveLength(0);
    }
  });
});

describe("featuredRoles", () => {
  const many = (role: VacancyRow["role"], count: number, from: number) =>
    Array.from({ length: count }, (_, i) => row({ id: from + i, role }));

  test("вкладка — только у роли от порога, порядок сайтовый", () => {
    const sample = [
      ...many("данные", 120, 1000),
      ...many("BI и веб", 100, 2000),
      // 99 вакансий — ниже порога: продуктовый остаётся внутри осей.
      ...many("продуктовый", 99, 3000),
    ];
    expect(featuredRoles(sample)).toEqual(["данные", "BI и веб"]);
  });

  test("вкладок не больше, чем ролей, и нет дублей", () => {
    const featured = featuredRoles(rows);
    expect(new Set(featured).size).toBe(featured.length);
    expect(featured.length).toBeLessThanOrEqual(ROLE_ORDER.length);
  });
});

describe("buildRoleMarketGraph", () => {
  const cities = cityIndex(rows, 1);
  const companies = companyIndex(rows, 10);
  const graph = buildRoleMarketGraph({ rows, role: "данные", companies, cities, roleSlugs });

  test("в срезе только своя роль: хаб, её города и компании", () => {
    expect(graph.nodes.filter((node) => node.kind === "role").map((node) => node.id)).toEqual(["role:данные"]);
    expect(graph.nodes.filter((node) => node.kind === "city").map((node) => node.id)).toEqual(["city:Москва"]);
    expect(graph.nodes.filter((node) => node.kind === "company").map((node) => node.id)).toEqual(["company:А"]);
    assertGraphHealth(graph.nodes, graph.links);
  });

  test("счётчик хаба — вакансии роли, а не всего рынка", () => {
    expect(graph.nodes.find((node) => node.id === "role:данные")?.count).toBe(3);
    // В Москве четыре вакансии снимка, а роли «данные» — три.
    expect(graph.nodes.find((node) => node.id === "city:Москва")?.count).toBe(3);
    expect(graph.nodes.find((node) => node.id === "company:А")?.count).toBe(3);
  });

  test("компания связана с городом по вакансиям роли", () => {
    const edge = graph.links.find(
      (link) => link.source === "company:А" && link.target === "city:Москва",
    );
    expect(edge?.type).toBe("signal");
  });
});

describe("buildAxisGraph", () => {
  const cities = cityIndex(rows, 1);
  const companies = companyIndex(rows, 10);

  test("срез компаний: ось, компании, их роли и города", () => {
    const graph = buildAxisGraph({ rows, axis: "company", companies, cities, roleSlugs });
    expect(graph.nodes.find((node) => node.id === "type:company")).toBeDefined();
    expect(graph.nodes.filter((node) => node.kind === "company").map((node) => node.id).sort()).toEqual([
      "company:А",
      "company:Б",
    ]);
    expect(graph.nodes.filter((node) => node.kind === "role").map((node) => node.id).sort()).toEqual([
      "role:BI и веб",
      "role:данные",
      "role:продуктовый",
      "role:системный",
    ]);
    expect(graph.nodes.filter((node) => node.kind === "city").map((node) => node.id).sort()).toEqual([
      "city:Казань",
      "city:Москва",
    ]);
    expect(graph.links.some((link) => link.source === "company:А" && link.target === "role:данные")).toBe(true);
    expect(graph.links.some((link) => link.source === "company:Б" && link.target === "city:Казань")).toBe(true);
    assertGraphHealth(graph.nodes, graph.links);
  });

  test("срез городов: компании не узлы, латеральная связь — только роль", () => {
    const graph = buildAxisGraph({ rows, axis: "city", companies, cities, roleSlugs });
    expect(graph.nodes.filter((node) => node.kind === "company")).toHaveLength(0);
    expect(graph.nodes.filter((node) => node.kind === "city").map((node) => node.id).sort()).toEqual([
      "city:Казань",
      "city:Москва",
    ]);
    expect(graph.links.some((link) => link.source === "city:Казань" && link.target === "role:BI и веб")).toBe(true);
    expect(graph.links.some((link) => link.source === "city:Казань" && link.target === "role:системный")).toBe(true);
    for (const link of graph.links.filter((item) => item.type === "signal")) {
      expect(link.target.startsWith("role:")).toBe(true);
    }
    assertGraphHealth(graph.nodes, graph.links);
  });
});

describe("раскладки срезов", () => {
  const cities = cityIndex(rows, 1);
  const companies = companyIndex(rows, 10);

  test("срез роли: роль в центре, города ближе компаний, мир держится", () => {
    const graph = layoutRoleMarket(
      buildRoleMarketGraph({ rows, role: "данные", companies, cities, roleSlugs }),
      { width: 900, height: 700 },
    );
    const hub = graph.nodes.find((node) => node.kind === "role")!;
    const radius = (node: { x?: number; y?: number }) => Math.hypot((node.x ?? 0) - 450, (node.y ?? 0) - 350);
    expect(radius(hub)).toBeLessThan(1);
    const cityRadius = Math.max(...graph.nodes.filter((node) => node.kind === "city").map(radius));
    const companyRadius = Math.min(...graph.nodes.filter((node) => node.kind === "company").map(radius));
    expect(cityRadius).toBeLessThan(companyRadius);
    for (const node of graph.nodes) {
      expect(node.x!).toBeGreaterThanOrEqual(0);
      expect(node.x!).toBeLessThanOrEqual(900);
      expect(node.y!).toBeGreaterThanOrEqual(0);
      expect(node.y!).toBeLessThanOrEqual(700);
    }
  });

  test("срез оси: ось в центре, хабы внутренним кольцом, листья внешним", () => {
    const graph = layoutAxis(
      buildAxisGraph({ rows, axis: "company", companies, cities, roleSlugs }),
      { axis: "company", width: 1000, height: 700 },
    );
    const axis = graph.nodes.find((node) => node.kind === "type")!;
    const radius = (node: { x?: number; y?: number }) => Math.hypot((node.x ?? 0) - 500, (node.y ?? 0) - 350);
    expect(radius(axis)).toBeLessThan(1);
    const hubRadius = Math.max(...graph.nodes.filter((node) => node.kind === "company").map(radius));
    const leafRadius = Math.min(
      ...graph.nodes.filter((node) => node.kind === "role" && node.id !== "type:company").map(radius),
    );
    expect(hubRadius).toBeLessThan(leafRadius);
  });
});
