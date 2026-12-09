/**
 * Мини-граф выбранной вакансии: что в нём обязано быть и чего в нём быть
 * не может.
 *
 * Проверяется то, что иначе видно только глазами: детерминизм (граф не
 * «прыгает» между выборами), отсутствие дублей и самого себя, приоритет
 * «город+роль» над «компания», и честный `mid === null`.
 */
import { describe, expect, test } from "bun:test";
import { MINI_NEIGHBOURS, buildMiniGraph, pickNeighbours, shortLabel } from "../src/lib/mini-graph";

const seed = {
  id: 1,
  name: "Аналитик данных",
  company: "Ozon",
  role: 1,
  city: 0,
  mid: 150000,
};

const pool = [
  seed,
  { id: 2, name: "Аналитик продукта", company: "Ozon", role: 1, city: 0, mid: 140000 },
  { id: 3, name: "BI-аналитик", company: "Ozon", role: 2, city: 0, mid: null },
  { id: 4, name: "Дата-инженер", company: "Яндекс", role: 1, city: 1, mid: 200000 },
  { id: 5, name: "Аналитик", company: "VK", role: 3, city: 0, mid: 90000 },
  { id: 6, name: "Аналитик", company: "Ozon", role: 3, city: 2, mid: 80000 },
];

describe("pickNeighbours", () => {
  test("первым идёт тот же город и роль, компания — последней", () => {
    const picked = pickNeighbours(seed, pool, 4);
    expect(picked.map((row) => row.point.id)).toEqual([2, 4, 3, 6]);
    expect(picked.map((row) => row.reason)).toEqual(["city", "role", "company", "company"]);
  });

  test("сама вакансия не попадает в соседи и дублей нет", () => {
    const picked = pickNeighbours(seed, pool, 10);
    const ids = picked.map((row) => row.point.id);
    expect(ids).not.toContain(seed.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("лимит соблюдается", () => {
    expect(pickNeighbours(seed, pool, 2)).toHaveLength(2);
    expect(pickNeighbours(seed, [], 4)).toEqual([]);
  });
});

describe("buildMiniGraph", () => {
  const graph = buildMiniGraph({ seed, pool, roleName: "данные", cityName: "Москва" });

  test("центр, три хаба и соседи — не больше лимита", () => {
    const hubs = graph.nodes.filter((node) => node.kind !== "vacancy");
    expect(graph.nodes[0].key).toBe("center");
    expect(hubs.map((node) => node.kind)).toEqual(["role", "city", "company"]);
    expect(graph.neighbours).toBe(MINI_NEIGHBOURS);
    expect(graph.nodes).toHaveLength(1 + 3 + MINI_NEIGHBOURS);
  });

  test("каждое ребро ведёт к существующему узлу, рёбер ровно по одному на узел", () => {
    const keys = new Set(graph.nodes.map((node) => node.key));
    for (const link of graph.links) {
      expect(keys.has(link.from)).toBe(true);
      expect(keys.has(link.to)).toBe(true);
    }
    expect(graph.links).toHaveLength(graph.nodes.length - 1);
  });

  test("сосед — кликабельная вакансия, хаб — нет", () => {
    const siblings = graph.nodes.filter((node) => node.kind === "vacancy" && node.parent !== null);
    expect(siblings.length).toBe(MINI_NEIGHBOURS);
    for (const node of siblings) {
      expect(node.vacancy?.id).toBeDefined();
      expect(node.parent).toMatch(/^(city|role|company)$/);
    }
    const hub = graph.nodes.find((node) => node.key === "role");
    expect(hub?.vacancy).toBeNull();
  });

  test("раскладка детерминирована", () => {
    const again = buildMiniGraph({ seed, pool, roleName: "данные", cityName: "Москва" });
    expect(again.nodes.map((node) => [node.key, node.x, node.y])).toEqual(
      graph.nodes.map((node) => [node.key, node.x, node.y]),
    );
  });

  test("все узлы внутри кадра", () => {
    for (const node of graph.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(graph.width);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(graph.height);
    }
  });

  test("без соседей остаются только хабы и честный текст", () => {
    const lonely = buildMiniGraph({
      seed: { ...seed, company: "Никто", role: 9, city: 9 },
      pool: [seed],
      roleName: "другое",
      cityName: "Ижевск",
    });
    expect(lonely.neighbours).toBe(0);
    expect(lonely.nodes).toHaveLength(4);
    expect(lonely.summary).toContain("Соседей по этим связям в снимке нет");
  });

  test("пустая компания — не пустая подпись", () => {
    const blank = buildMiniGraph({
      seed: { ...seed, company: "   " },
      pool: [seed],
      roleName: "данные",
      cityName: "Москва",
    });
    expect(blank.nodes.find((node) => node.key === "company")?.label).toBe("без компании");
  });
});

describe("shortLabel", () => {
  test("длинное имя обрезается по пределу и получает многоточие", () => {
    const long = "Специалист по продуктовой аналитике и экспериментам";
    expect(shortLabel(long, 18).length).toBeLessThanOrEqual(18);
    expect(shortLabel(long, 18).endsWith("…")).toBe(true);
    expect(shortLabel("данные", 18)).toBe("данные");
  });
});
