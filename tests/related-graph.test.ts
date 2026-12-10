/**
 * Мини-граф блока «Похожие»: что в нём обязано быть и чего в нём быть не может.
 *
 * Проверяется то, что иначе видно только глазами: граф показывает ровно тех
 * соседей, что пришли из `related.ts` (иначе граф и плитки разойдутся),
 * причина связи ведёт на свой хаб, раскладка детерминирована, а все узлы
 * остаются внутри кадра.
 */
import { describe, expect, test } from "bun:test";
import type { RelatedItem } from "../src/lib/related";
import {
  REASON_HUB,
  RELATED_HEIGHT,
  RELATED_WIDTH,
  buildRelatedGraph,
} from "../src/lib/related-graph";

const seed = { id: 1, name: "Аналитик данных", company: "Ozon" };

const related: RelatedItem[] = [
  { id: 11, title: "Продуктовый аналитик", company: "Ozon", city: "Москва", reason: "company" },
  { id: 12, title: "BI-аналитик", company: "VK", city: "Москва", reason: "city-role" },
  { id: 13, title: "Дата-аналитик", company: "Ozon", city: "Казань", reason: "role-experience" },
  { id: 14, title: "Аналитик продукта", company: "Яндекс", city: "Москва", reason: "role" },
];

const graph = buildRelatedGraph({
  seed,
  related,
  roleName: "данные",
  cityName: "Москва",
  lang: "ru",
});

describe("buildRelatedGraph", () => {
  test("центр, три хаба и ровно те соседи, что пришли из индекса", () => {
    const leaves = graph.nodes.filter((node) => node.peer !== null);
    expect(leaves.map((node) => node.peer?.id)).toEqual(related.map((item) => item.id));
    expect(graph.peers).toBe(related.length);
    expect(graph.nodes[0].key).toBe("center");
    expect(graph.nodes.filter((node) => node.kind !== "vacancy").map((node) => node.kind)).toEqual([
      "role",
      "city",
      "company",
    ]);
  });

  test("причина связи ведёт на свой хаб", () => {
    for (const peer of related) {
      const node = graph.nodes.find((candidate) => candidate.peer?.id === peer.id);
      expect(node?.hub).toBe(REASON_HUB[peer.reason]);
      const edge = graph.links.find((link) => link.to === node?.key);
      expect(edge?.from).toBe(REASON_HUB[peer.reason]);
    }
  });

  test("каждое ребро ведёт к существующему узлу, рёбер ровно по одному на узел", () => {
    const keys = new Set(graph.nodes.map((node) => node.key));
    for (const edge of graph.links) {
      expect(keys.has(edge.from)).toBe(true);
      expect(keys.has(edge.to)).toBe(true);
    }
    expect(graph.links).toHaveLength(graph.nodes.length - 1);
  });

  test("хабы подписаны, соседи — нет: их подписывают плитки", () => {
    expect(graph.nodes.find((node) => node.key === "role")?.label).toBe("роль: данные");
    expect(graph.nodes.find((node) => node.key === "city")?.label).toBe("город: Москва");
    expect(graph.nodes.find((node) => node.key === "company")?.label).toBe("компания: Ozon");
    for (const node of graph.nodes.filter((candidate) => candidate.peer !== null)) {
      expect(node.peer?.title).toBeTruthy();
    }
  });

  test("раскладка детерминирована", () => {
    const again = buildRelatedGraph({ seed, related, roleName: "данные", cityName: "Москва" });
    expect(again.nodes.map((node) => [node.key, node.x, node.y])).toEqual(
      graph.nodes.map((node) => [node.key, node.x, node.y]),
    );
  });

  test("все узлы внутри кадра", () => {
    expect(graph.width).toBe(RELATED_WIDTH);
    expect(graph.height).toBe(RELATED_HEIGHT);
    for (const node of graph.nodes) {
      expect(node.x).toBeGreaterThan(0);
      expect(node.x).toBeLessThan(graph.width);
      expect(node.y).toBeGreaterThan(0);
      expect(node.y).toBeLessThan(graph.height);
    }
  });

  test("каждый сосед стоит на своём луче и не повторяет соседа", () => {
    const leaves = graph.nodes.filter((node) => node.peer !== null);
    const seen = new Set<string>();
    for (const node of leaves) {
      const key = `${Math.round(node.x)}:${Math.round(node.y)}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
  });

  test("без соседей остаются хабы и честный текст", () => {
    const lonely = buildRelatedGraph({
      seed: { ...seed, company: "Никто" },
      related: [],
      roleName: "другое",
      cityName: "Ижевск",
    });
    expect(lonely.peers).toBe(0);
    expect(lonely.nodes).toHaveLength(4);
    expect(lonely.summary).toContain("Соседей по этим связям в снимке нет");
  });

  test("пустая компания — не пустая подпись", () => {
    const blank = buildRelatedGraph({
      seed: { ...seed, company: "   " },
      related,
      roleName: "данные",
      cityName: "Москва",
    });
    expect(blank.nodes.find((node) => node.key === "company")?.label).toBe("компания: не указана");
  });

  test("английская страница переводит описание графа", () => {
    const english = buildRelatedGraph({
      seed,
      related,
      roleName: "data",
      cityName: "Moscow",
      lang: "en",
    });
    expect(english.summary).toContain("Link graph");
    expect(english.nodes.find((node) => node.key === "role")?.label).toBe("role: data");
  });
});
