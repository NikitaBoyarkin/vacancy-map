/**
 * Мини-граф работодателя: что в нём обязано быть и чего в нём быть не может.
 *
 * Проверяется то, что иначе видно только глазами: детерминизм (граф не
 * «прыгает» между сборками), каждая вакансия — одна точка со ссылкой, каждая
 * роль — один сектор и один хаб, все узлы и подписи внутри кадра, и полный
 * круг для работодателя с единственной ролью.
 */
import { describe, expect, test } from "bun:test";
import { ROLES } from "../src/lib/aggregates";
import {
  buildCompanyGraph,
  roleInk,
  shortLabel,
  type CompanyGraphVacancy,
} from "../src/lib/company-graph";

const label = (role: string) => role;

const vacancy = (id: number, role: string, title = `Вакансия ${id}`): CompanyGraphVacancy => ({
  id,
  title,
  role,
  pay: "от 120 000 ₽",
});

const rows: CompanyGraphVacancy[] = [
  vacancy(1, "данные"),
  vacancy(2, "данные"),
  vacancy(3, "данные"),
  vacancy(4, "продуктовый"),
  vacancy(5, "продуктовый"),
  vacancy(6, "BI и веб"),
];

const graph = buildCompanyGraph({ company: "Ozon", vacancies: rows, roleName: label });

describe("buildCompanyGraph", () => {
  test("центр, по хабу на роль и по точке на вакансию", () => {
    expect(graph.nodes.filter((node) => node.kind === "company")).toHaveLength(1);
    expect(graph.nodes.filter((node) => node.kind === "role")).toHaveLength(3);
    expect(graph.nodes.filter((node) => node.kind === "vacancy")).toHaveLength(rows.length);
    expect(graph.count).toBe(rows.length);
    expect(graph.company).toBe("Ozon");
  });

  test("секторы идут по числу вакансий: большая роль — первая", () => {
    expect(graph.roles.map((role) => role.role)).toEqual(["данные", "продуктовый", "BI и веб"]);
    expect(graph.roles.map((role) => role.count)).toEqual([3, 2, 1]);
    expect(graph.sectors).toHaveLength(graph.roles.length);
  });

  test("цвет берётся из канонического ROLES, а не из порядка вакансий", () => {
    const data = graph.roles.find((role) => role.role === "данные");
    const product = graph.roles.find((role) => role.role === "продуктовый");
    expect(data?.roleIndex).toBe(ROLES.indexOf("данные"));
    expect(product?.roleIndex).toBe(ROLES.indexOf("продуктовый"));
    expect(roleInk(product?.roleIndex ?? -1)).toBe("var(--data-cool)");
    // Неизвестная роль — нейтральный цвет, а не дырка в палитре.
    expect(roleInk(99)).toBe("var(--text-muted)");
  });

  test("каждое ребро ведёт к существующему узлу, рёбер — вакансии плюс роли", () => {
    const keys = new Set(graph.nodes.map((node) => node.key));
    for (const link of graph.links) {
      expect(keys.has(link.from)).toBe(true);
      expect(keys.has(link.to)).toBe(true);
    }
    expect(graph.links).toHaveLength(rows.length + graph.roles.length);
  });

  test("лист — кликабельная вакансия своей роли, хаб — не вакансия", () => {
    const leaves = graph.nodes.filter((node) => node.kind === "vacancy");
    for (const leaf of leaves) {
      expect(leaf.vacancy).not.toBeNull();
      expect(leaf.role).not.toBeNull();
      expect(leaf.key).toBe(`v:${leaf.vacancy?.id}`);
      // Ребро идёт от хаба именно этой роли.
      const link = graph.links.find((item) => item.to === leaf.key);
      expect(link?.from).toBe(`role:${leaf.role}`);
    }
    for (const hub of graph.nodes.filter((node) => node.kind === "role")) {
      expect(hub.vacancy).toBeNull();
      expect(hub.label).not.toBeNull();
    }
  });

  test("раскладка детерминирована", () => {
    const again = buildCompanyGraph({ company: "Ozon", vacancies: rows, roleName: label });
    expect(again.nodes.map((node) => [node.key, node.x, node.y])).toEqual(
      graph.nodes.map((node) => [node.key, node.x, node.y]),
    );
    expect(again.width).toBe(graph.width);
    expect(again.height).toBe(graph.height);
  });

  test("все узлы и подписи внутри кадра", () => {
    for (const node of graph.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(graph.width);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(graph.height);
      expect(node.labelX).toBeGreaterThan(0);
      expect(node.labelX).toBeLessThan(graph.width);
      expect(node.labelY).toBeGreaterThan(0);
      expect(node.labelY).toBeLessThan(graph.height);
    }
    for (const hub of graph.nodes.filter((node) => node.kind === "role")) {
      // Подпись читается наружу: её текст не должен вылезти за кадр.
      const width = (hub.label ?? "").length * 6.5;
      if (hub.labelAnchor === "start") expect(hub.labelX + width).toBeLessThanOrEqual(graph.width);
      if (hub.labelAnchor === "end") expect(hub.labelX - width).toBeGreaterThanOrEqual(0);
    }
  });

  test("подпись листа стоит внутри луча, а не на кромке кадра", () => {
    const leaves = graph.nodes.filter((node) => node.kind === "vacancy");
    for (const leaf of leaves) {
      // Подпись короче заголовка и лежит ближе к центру, чем сама точка:
      // иначе она попадала в полосу подписи хаба на кромке.
      expect((leaf.label ?? "").length).toBeGreaterThan(0);
      expect((leaf.label ?? "").length).toBeLessThanOrEqual(24);
      const dot = Math.hypot(leaf.x - graph.cx, leaf.y - graph.cy);
      const label = Math.hypot(leaf.labelX - graph.cx, leaf.labelY - graph.cy);
      expect(label).toBeLessThan(dot);
    }
  });

  test("точки не слипаются: любая пара дальше диаметра точки", () => {
    const nodes = graph.nodes;
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        const distance = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
        expect(distance).toBeGreaterThan(11);
      }
    }
  });

  test("одна роль — полный круг, а не вырожденный сектор", () => {
    const one = buildCompanyGraph({
      company: "Никто",
      vacancies: [vacancy(1, "данные"), vacancy(2, "данные"), vacancy(3, "данные")],
      roleName: label,
    });
    expect(one.roles).toHaveLength(1);
    const sector = one.sectors[0].path;
    // Круг рисуется двумя полудугами: путь с совпавшими концами браузер не рисует.
    expect(sector.match(/A/g)?.length).toBe(2);
    expect(sector.startsWith("M ")).toBe(true);
  });

  test("много вакансий одной роли занимают несколько колец внутри кадра", () => {
    // Две роли: сектор — половина круга, и 25 точек в нём не влезают в одно
    // кольцо при шаге 13 px.
    const many = [
      ...Array.from({ length: 25 }, (_, index) => vacancy(index + 1, "данные")),
      ...Array.from({ length: 5 }, (_, index) => vacancy(100 + index, "продуктовый")),
    ];
    const big = buildCompanyGraph({ company: "Ozon", vacancies: many, roleName: label });
    const radii = new Set(
      big.nodes
        .filter((node) => node.kind === "vacancy" && node.role === "данные")
        .map((node) => Math.round(Math.hypot(node.x - big.cx, node.y - big.cy))),
    );
    expect(radii.size).toBeGreaterThan(1);
    for (const node of big.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(big.width);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(big.height);
    }
  });

  test("без вакансий остаётся центр, а не пустой кадр", () => {
    const empty = buildCompanyGraph({ company: "Ozon", vacancies: [], roleName: label });
    expect(empty.nodes).toHaveLength(1);
    expect(empty.count).toBe(0);
    expect(empty.width).toBeGreaterThan(0);
    expect(empty.height).toBeGreaterThan(0);
  });
});

describe("подписи", () => {
  test("имя работодателя обрезается по пределу", () => {
    const long = "Китайская строительная компания с длинным названием";
    expect(shortLabel(long, 22).length).toBeLessThanOrEqual(22);
    expect(shortLabel(long, 22).endsWith("…")).toBe(true);
    expect(shortLabel("Ozon", 22)).toBe("Ozon");
  });

  test("длинная подпись роли обрезается, а не выходит за сектор", () => {
    const long = buildCompanyGraph({
      company: "Ozon",
      vacancies: [vacancy(1, "данные")],
      roleName: () => "Аналитик продуктовой аналитики",
    });
    const hub = long.nodes.find((node) => node.kind === "role");
    expect(hub?.label?.length).toBeLessThanOrEqual(14);
    expect(hub?.label?.endsWith("…")).toBe(true);
  });
});
