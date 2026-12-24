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
  LINK_REASONS,
  MAX_CITY_LINKS,
  MAX_NEARBY_SHARE,
  MAX_VACANCY_DISTANCE_M,
  MAX_VACANCY_LINKS,
  REASON_COLOR,
  REASON_WIDTH,
  buildLinkLayer,
  haversineM,
  parseLinkPayload,
  parseSpatialPayload,
  type LinkCity,
  type LinkPayload,
  type LinkPoint,
} from "../src/lib/map-links";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../public/assets/${name}`, import.meta.url), "utf8"));

const snapshot = load("vacancies.json");
const payload = parseLinkPayload(load("related-links.json"))!;
const spatial = parseSpatialPayload(load("spatial-links.json"))!;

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

describe("пространственный граф City2Graph", () => {
  const base = { payload, spatial, points, cities, visible, project, cityZoom: 3.4 };
  const relatedPairs = new Set(payload.edges.map(([a, b]) => `${a}:${b}`));

  test("файл разобран, дистанции в пределах радиуса, ключи и цвета есть", () => {
    expect(spatial).not.toBeNull();
    expect(spatial.radius_m).toBe(1500);
    expect(spatial.edges.length).toBeGreaterThan(100);
    expect(LINK_REASONS.at(-1)).toBe("nearby");
    expect(REASON_COLOR.nearby).toBeTruthy();
    expect(REASON_WIDTH.nearby).toBeGreaterThan(0);
    for (const [a, b, meters] of spatial.edges) {
      expect(a).toBeLessThan(b);
      expect(meters).toBeGreaterThanOrEqual(20);
      expect(meters).toBeLessThanOrEqual(1500);
    }
    expect(parseSpatialPayload({ edges: [[2, 1, 100]] })?.edges).toEqual([]);
    expect(parseSpatialPayload({ radius_m: 100, edges: [[1, 2, 500]] })?.edges).toEqual([]);
    expect(parseSpatialPayload(null)).toBeNull();
  });

  test("городской кадр: nearby не дублирует пары из related.ts и несёт дистанцию", () => {
    const layer = buildLinkLayer({ ...base, selected: null, zoom: 20 });
    const keys = new Set<string>();
    let nearby = 0;
    for (const edge of layer.edges) {
      expect(keys.has(`${edge.a}:${edge.b}`)).toBe(false);
      keys.add(`${edge.a}:${edge.b}`);
      if (edge.reason === "nearby") {
        expect(relatedPairs.has(`${edge.a}:${edge.b}`)).toBe(false);
      }
      if (edge.distanceM !== undefined) {
        expect(edge.distanceM).toBeGreaterThanOrEqual(20);
        expect(edge.distanceM).toBeLessThanOrEqual(1500);
      }
      const from = byId.get(edge.a)!;
      const to = byId.get(edge.b)!;
      expect(haversineM(from.lng, from.lat, to.lng, to.lat)).toBeLessThanOrEqual(
        MAX_VACANCY_DISTANCE_M,
      );
      if (edge.reason === "nearby") nearby += 1;
    }
    expect(nearby).toBeGreaterThan(0);
    expect(nearby).toBeLessThanOrEqual(Math.floor(MAX_VACANCY_LINKS / MAX_NEARBY_SHARE));
    expect(layer.edges.some((e) => e.reason !== "nearby")).toBe(true);
    const again = buildLinkLayer({ ...base, selected: null, zoom: 20 });
    expect(again.edges).toEqual(layer.edges);
  });

  test("кадр выбирает линии в текущей рамке, а не только первые глобальные", () => {
    const project = (lng: number, lat: number) =>
      [(lng - 37.6) * 1000, (55.75 - lat) * 1000] as const;
    const window = { x0: 0, y0: 0, x1: 600, y1: 600 };
    const inWindow = (x: number, y: number) =>
      x >= window.x0 && x <= window.x1 && y >= window.y0 && y <= window.y1;
    const near = buildLinkLayer({
      ...base,
      selected: null,
      zoom: 3.5,
      project,
      viewport: window,
    });
    const deep = buildLinkLayer({
      ...base,
      selected: null,
      zoom: 120,
      project,
      viewport: window,
    });
    const inFrame = (layer: typeof near) =>
      layer.edges.filter((e) => inWindow(e.x1, e.y1) || inWindow(e.x2, e.y2)).length;
    expect(inFrame(near)).toBeGreaterThan(20);
    expect(inFrame(deep)).toBeGreaterThan(20);
    expect(near.edges).toEqual(
      buildLinkLayer({ ...base, selected: null, zoom: 3.5, project, viewport: window }).edges,
    );
  });

  test("выбранная вакансия и пучки страны получают дистанцию и дуги", () => {
    const nearbyEdge = spatial.edges.find(([a, b]) => !relatedPairs.has(`${a}:${b}`))!;
    const seed = nearbyEdge[0];
    const selected = buildLinkLayer({ ...base, selected: seed, zoom: 20 });
    expect(selected.mode).toBe("selected");
    expect(selected.highlighted.has(nearbyEdge[1])).toBe(true);
    expect(selected.edges.some((e) => e.reason === "nearby" && e.distanceM === nearbyEdge[2])).toBe(true);

    const country = buildLinkLayer({ ...base, selected: null, zoom: 1 });
    expect(country.mode).toBe("city");
    for (const edge of country.edges) {
      expect(edge.curve).not.toBe(0);
      expect(edge.distanceM!).toBeGreaterThan(0);
      expect(Number.isFinite(edge.x1 + edge.y1 + edge.x2 + edge.y2)).toBe(true);
    }
  });
});
