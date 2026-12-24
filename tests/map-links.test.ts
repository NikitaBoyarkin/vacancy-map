/**
 * Слой «Связи» на карте: инварианты на реальном снимке и на фикстурах.
 *
 * Держим то, что глазами не проверить: рёбра приходят из одного индекса
 * `buildRelated` (взаимные, одна причина на пару), концы существуют в снимке
 * карты, раскладка детерминирована, а режимы не рисуют больше потолка линий.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  MAX_CITY_LINKS,
  MAX_VACANCY_LINKS,
  REASON_COLOR,
  REASON_WIDTH,
  buildLinkLayer,
  parseLinkPayload,
  type LinkCity,
  type LinkPayload,
  type LinkPoint,
} from "../src/lib/map-links";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../public/assets/${name}`, import.meta.url), "utf8"));

const snapshot = load("vacancies.json");
const payload = parseLinkPayload(load("related-links.json"))!;

const points: LinkPoint[] = snapshot.vacancies.map((row: (string | number | null)[]) => ({
  id: Number(row[0]),
  city: Number(row[2]),
  lng: Number(row[4]),
  lat: Number(row[3]),
}));
const cities: LinkCity[] = snapshot.cities.map((row: (string | number | null)[]) => ({
  name: String(row[0]),
  lat: Number(row[1]),
  lng: Number(row[2]),
}));
const byId = new Map(points.map((point) => [point.id, point]));
const visible = new Set(points.map((point) => point.id));
const project = (lng: number, lat: number) => [lng * 10, lat * 10] as const;

describe("related-links.json на реальном снимке", () => {
  test("формат разобран, причины совпадают со словарём related.ts", () => {
    expect(payload).not.toBeNull();
    expect(payload.reasons).toEqual(["company", "city-role", "role-experience", "role"]);
    expect(payload.edges.length).toBeGreaterThan(100);
    for (const reason of Object.keys(REASON_COLOR)) {
      expect(REASON_WIDTH[reason as keyof typeof REASON_WIDTH]).toBeGreaterThan(0);
    }
  });

  test("одно неориентированное ребро на пару, оба конца есть в снимке", () => {
    const keys = new Set<string>();
    for (const [a, b, index] of payload.edges) {
      expect(a).toBeLessThan(b);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(payload.reasons.length);
      expect(byId.has(a)).toBe(true);
      expect(byId.has(b)).toBe(true);
      const key = `${a}:${b}`;
      expect(keys.has(key)).toBe(false);
      keys.add(key);
    }
  });

  test("каждая вакансия связана (минимум степени из related.ts)", () => {
    const degree = new Map<number, number>();
    for (const [a, b] of payload.edges) {
      degree.set(a, (degree.get(a) ?? 0) + 1);
      degree.set(b, (degree.get(b) ?? 0) + 1);
    }
    const isolated = points.filter((point) => (degree.get(point.id) ?? 0) < 2);
    expect(isolated).toHaveLength(0);
  });

  test("битый или устаревший файл не ломает слой", () => {
    expect(parseLinkPayload(null)).toBeNull();
    expect(parseLinkPayload({ reasons: [], edges: [] })).toEqual({ reasons: [], edges: [] });
    expect(parseLinkPayload({ reasons: ["company"], edges: [[1, 2, 9]] })?.edges).toEqual([]);
  });
});

describe("buildLinkLayer", () => {
  const base = { payload, points, cities, visible, project, cityZoom: 3.4 };

  test("режим выбранной вакансии: только её рёбра и соседи", () => {
    const seed = points[0].id;
    const expected = payload.edges.filter(([a, b]) => a === seed || b === seed);
    const layer = buildLinkLayer({ ...base, selected: seed, zoom: 1 });
    expect(layer.mode).toBe("selected");
    expect(layer.edges).toHaveLength(expected.length);
    expect(layer.highlighted.has(seed)).toBe(true);
    for (const edge of layer.edges) {
      expect(edge.a === seed || edge.b === seed).toBe(true);
      const other = edge.a === seed ? edge.b : edge.a;
      expect(layer.highlighted.has(other)).toBe(true);
      expect(edge.count).toBe(1);
      expect(Number.isFinite(edge.x1 + edge.y1 + edge.x2 + edge.y2)).toBe(true);
    }
  });

  test("кадр страны: городские пучки, не больше потолка, уникальные ключи", () => {
    const layer = buildLinkLayer({ ...base, selected: null, zoom: 1 });
    expect(layer.mode).toBe("city");
    expect(layer.edges.length).toBeGreaterThan(0);
    expect(layer.edges.length).toBeLessThanOrEqual(MAX_CITY_LINKS);
    expect(new Set(layer.edges.map((edge) => edge.key)).size).toBe(layer.edges.length);
    for (const edge of layer.edges) {
      expect(edge.count).toBeGreaterThanOrEqual(1);
      expect(edge.a).not.toBe(edge.b);
      expect(Number.isFinite(edge.x1 + edge.y1 + edge.x2 + edge.y2)).toBe(true);
    }
  });

  test("городской кадр: отдельные рёбра с потолком и сильной причиной первой", () => {
    const layer = buildLinkLayer({ ...base, selected: null, zoom: 20 });
    expect(layer.mode).toBe("vacancy");
    expect(layer.edges.length).toBeLessThanOrEqual(MAX_VACANCY_LINKS);
    const rank = (r: string) => payload.reasons.indexOf(r);
    for (let i = 1; i < layer.edges.length; i += 1) {
      expect(rank(layer.edges[i - 1].reason)).toBeLessThanOrEqual(rank(layer.edges[i].reason));
    }
    for (const edge of layer.edges) {
      expect(Number.isFinite(edge.x1 + edge.y1 + edge.x2 + edge.y2)).toBe(true);
    }
  });

  test("фильтр сужает рёбра, детерминизм держится", () => {
    const few = new Set(points.slice(0, 40).map((point) => point.id));
    const layer = buildLinkLayer({ ...base, visible: few, zoom: 20 });
    for (const edge of layer.edges) {
      expect(few.has(edge.a)).toBe(true);
      expect(few.has(edge.b)).toBe(true);
    }
    const again = buildLinkLayer({ ...base, visible: few, zoom: 20 });
    expect(again.edges).toEqual(layer.edges);
  });

  test("пустые данные дают пустой слой, а не NaN", () => {
    const empty: LinkPayload = { reasons: [], edges: [] };
    const layer = buildLinkLayer({ ...base, payload: empty, zoom: 1 });
    expect(layer.edges).toEqual([]);
    expect(layer.total).toBe(0);
    expect(layer.highlighted.size).toBe(0);
  });
});
