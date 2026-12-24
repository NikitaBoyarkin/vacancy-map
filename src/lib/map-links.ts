/**
 * Раскладка слоя «Связи» на карте `/`: чистые функции без DOM и `astro:content`.
 *
 * Причины рёбер и их вес берутся из одного источника с блоком «Похожие» и
 * графом `/graph/` — `src/lib/related.ts`. Сюда приходит уже готовый список
 * неориентированных рёбер `related-links.json`, собранный тем же `buildRelated`.
 * Пространственные рёбра («рядом ≤1,5 км») считает отдельно `data/spatial_links.py`
 * через City2Graph (`spatial-links.json`): это географическая близость, а не второй
 * алгоритм похожести. Дистанция из него приклеивается и к обычным рёбрам.
 *
 * Три режима, чтобы тысячи рёбер не превращались в паутину:
 *   - выбрана вакансия → показываем её связи и подсвечиваем соседей;
 *   - кадр страны → агрегируем рёбра по паре городов и причине;
 *   - городской кадр → показываем отдельные рёбра видимых вакансий, сначала
 *     самые сильные причины и ближайшие пары, с потолком на число линий.
 *
 * Детерминизм обязателен: один и тот же вход всегда даёт одни и те же координаты
 * и порядок, иначе слой «дёргается» при каждом перерисовывании кадра.
 */

import { REASON_WEIGHT, type RelatedReason } from "./related";

export type LinkReason = RelatedReason | "nearby";
export type LinkTuple = readonly [number, number, number];
export type SpatialTuple = readonly [number, number, number];

export interface LinkPayload {
  readonly reasons: readonly string[];
  readonly nodes?: number;
  readonly edges: readonly LinkTuple[];
}

/** Рёбра `(a, b, distance_m)` из City2Graph, локальная прямая в метрах. */
export interface SpatialPayload {
  readonly radius_m?: number;
  readonly edges: readonly SpatialTuple[];
}

export interface LinkPoint {
  readonly id: number;
  readonly city: number;
  readonly lng: number;
  readonly lat: number;
}

export interface LinkCity {
  readonly name: string;
  readonly lat: number;
  readonly lng: number;
}

export interface RenderLink {
  /** Стабильный ключ для keyed join в SVG. */
  readonly key: string;
  readonly a: number;
  readonly b: number;
  readonly reason: LinkReason;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  /** Доля перпендикулярного изгиба для дуг пучков; 0 — прямая линия. */
  readonly curve: number;
  /** Прямая дистанция между вакансиями в метрах, если известна. */
  readonly distanceM?: number;
  /** Число рёбер в пучке: только для городского агрегата. */
  readonly count: number;
}

export interface LinkLayer {
  readonly mode: "selected" | "city" | "vacancy";
  readonly edges: readonly RenderLink[];
  readonly highlighted: ReadonlySet<number>;
  /** Сколько рёбер всего прошло фильтр (до потолка отрисовки). */
  readonly total: number;
}

/** Единый словарь цветов на SVG и легенду, по темам `tokens.css`. */
export const REASON_COLOR: Record<LinkReason, string> = {
  company: "var(--data-warm)",
  "city-role": "var(--data-cool)",
  "role-experience": "var(--map-ramp-mid)",
  role: "var(--text-accent)",
  nearby: "var(--data-proximity)",
};

/** Толщина ребра по силе причины: та же иерархия, что в `REASON_WEIGHT`. */
export const REASON_WIDTH: Record<LinkReason, number> = {
  company: 2.4,
  "city-role": 1.8,
  "role-experience": 1.4,
  role: 1,
  nearby: 1.6,
};

/** Порядок причин в легенде и словарях: четыре из `related.ts` + география. */
export const LINK_REASONS: readonly LinkReason[] = [
  ...(Object.keys(REASON_WEIGHT) as RelatedReason[]),
  "nearby",
];

export const MAX_CITY_LINKS = 48;
export const MAX_VACANCY_LINKS = 220;
/** Доля «рядом» на городском кадре: остальные линии объясняют «Похожие». */
export const MAX_NEARBY_SHARE = 3;
/** Городской кадр не соединяет пары из разных концов страны прямой хордой. */
export const MAX_VACANCY_DISTANCE_M = 6000;

/** Разбор файла снимка: неверный формат или устаревшие причины не ломают карту. */
export function parseLinkPayload(raw: unknown): LinkPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.reasons) || !Array.isArray(obj.edges)) return null;
  const reasons = obj.reasons.filter((r): r is string => typeof r === "string");
  const edges: LinkTuple[] = [];
  for (const item of obj.edges) {
    if (!Array.isArray(item) || item.length !== 3) continue;
    const [a, b, index] = item;
    if (
      typeof a !== "number" ||
      typeof b !== "number" ||
      typeof index !== "number" ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= reasons.length
    ) {
      continue;
    }
    edges.push([a, b, index]);
  }
  return { reasons, edges };
}

/** Разбор пространственного графа: рёбра `(a, b, distance_m)` с проверкой границ. */
export function parseSpatialPayload(raw: unknown): SpatialPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.edges)) return null;
  const radius = typeof obj.radius_m === "number" ? obj.radius_m : Infinity;
  const edges: SpatialTuple[] = [];
  for (const item of obj.edges) {
    if (!Array.isArray(item) || item.length !== 3) continue;
    const [a, b, meters] = item;
    if (
      typeof a !== "number" ||
      typeof b !== "number" ||
      typeof meters !== "number" ||
      !Number.isInteger(a) ||
      !Number.isInteger(b) ||
      a >= b ||
      !Number.isFinite(meters) ||
      meters < 1 ||
      meters > radius
    ) {
      continue;
    }
    edges.push([a, b, meters]);
  }
  return { radius_m: radius, edges };
}

/** Прямая дистанция по координатам WGS84, метры (формула гаверсинуса). */
export function haversineM(aLng: number, aLat: number, bLng: number, bLat: number): number {
  const rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad;
  const dLng = (bLng - aLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface LinkViewport {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface BuildLinkLayerInput {
  readonly payload: LinkPayload | null;
  /** Пространственные рёбра из `spatial-links.json`; не обязательны. */
  readonly spatial?: SpatialPayload | null;
  readonly points: readonly LinkPoint[];
  readonly cities: readonly LinkCity[];
  readonly visible: ReadonlySet<number>;
  readonly selected: number | null;
  readonly zoom: number;
  readonly cityZoom: number;
  /** `(lng, lat) → [x, y]` в экранных координатах текущего кадра. */
  readonly project: (lng: number, lat: number) => readonly [number, number];
  /** Экранная рамка `[x0, y0, x1, y1]`: линии в кадре выбираются первыми. */
  readonly viewport?: LinkViewport | null;
  readonly maxCityLinks?: number;
  readonly maxVacancyLinks?: number;
  readonly maxVacancyDistanceM?: number;
}

interface Candidate {
  readonly a: number;
  readonly b: number;
  readonly reason: LinkReason;
  readonly distanceM?: number;
}

function reasonOf(reasons: readonly string[], index: number): LinkReason | null {
  const name = reasons[index];
  return name in REASON_WEIGHT ? (name as LinkReason) : null;
}

function rank(reason: LinkReason): number {
  return reason === "nearby" ? 4 : REASON_WEIGHT[reason];
}

/** Рёбра, у которых оба конца есть в снимке, прошли фильтры и не дублируют пару. */
function visibleEdges(input: BuildLinkLayerInput): Candidate[] {
  const { payload, spatial, points, visible } = input;
  if (!payload) return [];
  const byId = new Map(points.map((point) => [point.id, point]));
  const distanceByPair = new Map<string, number>();
  for (const [a, b, meters] of spatial?.edges ?? []) {
    if (byId.has(a) && byId.has(b)) distanceByPair.set(`${a}:${b}`, meters);
  }
  const out: Candidate[] = [];
  const seen = new Set<string>();
  for (const [a, b, index] of payload.edges) {
    const reason = reasonOf(payload.reasons, index);
    if (!reason || !visible.has(a) || !visible.has(b)) continue;
    if (!byId.has(a) || !byId.has(b)) continue;
    seen.add(`${a}:${b}`);
    out.push({ a, b, reason, distanceM: distanceByPair.get(`${a}:${b}`) });
  }
  for (const [a, b, meters] of spatial?.edges ?? []) {
    if (!visible.has(a) || !visible.has(b)) continue;
    const key = `${a}:${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ a, b, reason: "nearby", distanceM: meters });
  }
  return out;
}

/** Дуга пучка: изгиб пропорционален экранной длине, но не больше 40 px. */
function curveOf(x1: number, y1: number, x2: number, y2: number, a: number, b: number): number {
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len < 1) return 0;
  return (Math.min(40, len * 0.12) / len) * ((a + b) % 2 ? 1 : -1);
}

function renderEdge(
  edge: Candidate,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  prefix: string,
  count: number,
  curve = 0,
): RenderLink {
  return {
    key: `${prefix}:${edge.a}:${edge.b}:${edge.reason}`,
    a: edge.a,
    b: edge.b,
    reason: edge.reason,
    x1,
    y1,
    x2,
    y2,
    curve,
    distanceM: edge.distanceM,
    count,
  };
}

function compareCandidates(x: Candidate, y: Candidate): number {
  return (
    rank(y.reason) - rank(x.reason) ||
    (x.distanceM ?? Infinity) - (y.distanceM ?? Infinity) ||
    x.a - y.a ||
    x.b - y.b
  );
}

function segmentInView(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: LinkViewport | null | undefined,
  margin = 60,
): boolean {
  if (!box) return true;
  return (
    (x1 >= box.x0 - margin &&
      x1 <= box.x1 + margin &&
      y1 >= box.y0 - margin &&
      y1 <= box.y1 + margin) ||
    (x2 >= box.x0 - margin &&
      x2 <= box.x1 + margin &&
      y2 >= box.y0 - margin &&
      y2 <= box.y1 + margin) ||
    ((x1 + x2) / 2 >= box.x0 - margin &&
      (x1 + x2) / 2 <= box.x1 + margin &&
      (y1 + y2) / 2 >= box.y0 - margin &&
      (y1 + y2) / 2 <= box.y1 + margin)
  );
}

/** Round-robin по геоячейкам: при зуме ячейка мельче, линий в кадре больше. */
function spreadByCells(
  group: readonly Candidate[],
  cap: number,
  byId: Map<number, LinkPoint>,
  cellDeg: number,
): Candidate[] {
  const cells = new Map<string, Candidate[]>();
  for (const edge of group) {
    const from = byId.get(edge.a)!;
    const to = byId.get(edge.b)!;
    const key = `${Math.floor((from.lat + to.lat) / cellDeg)}:${Math.floor((from.lng + to.lng) / cellDeg)}`;
    const bucket = cells.get(key);
    if (bucket) bucket.push(edge);
    else cells.set(key, [edge]);
  }
  const queues = [...cells.values()];
  const out: Candidate[] = [];
  for (let i = 0; out.length < cap && queues.some((q) => i < q.length); i += 1) {
    for (const queue of queues) {
      if (out.length >= cap) break;
      if (i < queue.length) out.push(queue[i]);
    }
  }
  return out;
}

/**
 * Строит слой. Все координаты — результат `project`, поэтому при зуме и пане
 * рёбра едут вместе с марками одним кадром.
 */
export function buildLinkLayer(input: BuildLinkLayerInput): LinkLayer {
  const edges = visibleEdges(input);
  const byId = new Map(input.points.map((point) => [point.id, point]));
  const total = edges.length;

  // Режим 1: выбранная вакансия — её связи и соседи, остальные рёбра не рисуем
  // вовсе, чтобы объяснение было одним предложением, а не фоном из сотен линий.
  if (input.selected != null && byId.has(input.selected)) {
    const selected = input.selected;
    const nearby = edges
      .filter((edge) => edge.a === selected || edge.b === selected)
      .sort(compareCandidates);
    const highlighted = new Set<number>([selected]);
    const drawn: RenderLink[] = [];
    for (const edge of nearby) {
      const otherId = edge.a === selected ? edge.b : edge.a;
      const from = byId.get(selected)!;
      const to = byId.get(otherId);
      if (!to) continue;
      highlighted.add(otherId);
      drawn.push(
        renderEdge(
          edge,
          ...input.project(from.lng, from.lat),
          ...input.project(to.lng, to.lat),
          "s",
          1,
        ),
      );
    }
    return { mode: "selected", edges: drawn, highlighted, total };
  }

  // Режим 2: кадр страны — пучки по паре городов, чтобы между Москвой и
  // Петербургом была одна линия со счётчиком, а не сотня наложенных рёбер.
  if (input.zoom < input.cityZoom) {
    const cityOf = (id: number) => byId.get(id)?.city;
    const bundles = new Map<
      string,
      { a: number; b: number; reason: LinkReason; count: number }
    >();
    for (const edge of edges) {
      const ca = cityOf(edge.a);
      const cb = cityOf(edge.b);
      if (ca == null || cb == null || ca === cb) continue;
      const [lo, hi] = ca < cb ? [ca, cb] : [cb, ca];
      const key = `${lo}:${hi}:${edge.reason}`;
      const known = bundles.get(key);
      if (known) known.count += 1;
      else bundles.set(key, { a: lo, b: hi, reason: edge.reason, count: 1 });
    }
    const limit = input.maxCityLinks ?? MAX_CITY_LINKS;
    const drawn: RenderLink[] = [...bundles.values()]
      .sort(
        (x, y) =>
          y.count - x.count ||
          rank(y.reason) - rank(x.reason) ||
          x.a - y.a ||
          x.b - y.b,
      )
      .slice(0, limit)
      .flatMap((bundle) => {
        const from = input.cities[bundle.a];
        const to = input.cities[bundle.b];
        if (!from || !to) return [];
        const [x1, y1] = input.project(from.lng, from.lat);
        const [x2, y2] = input.project(to.lng, to.lat);
        return [
          renderEdge(
            { ...bundle, distanceM: haversineM(from.lng, from.lat, to.lng, to.lat) },
            x1,
            y1,
            x2,
            y2,
            "c",
            bundle.count,
            curveOf(x1, y1, x2, y2, bundle.a, bundle.b),
          ),
        ];
      });
    return { mode: "city", edges: drawn, highlighted: new Set(), total };
  }

  // Режим 3: городской кадр — отдельные вакансии. Отсекаем межрегиональные
  // хорды, сначала заполняем текущую экранную рамку, затем разводим линии по
  // геоячейкам: при приближении ячейка мельче, поэтому линии не исчезают.
  const limit = input.maxVacancyLinks ?? MAX_VACANCY_LINKS;
  const maxDistance = input.maxVacancyDistanceM ?? MAX_VACANCY_DISTANCE_M;
  const cellDeg = Math.max(
    0.002,
    Math.min(0.02, (0.02 * input.cityZoom) / Math.max(input.zoom, input.cityZoom)),
  );
  const inView = new Map<LinkReason, Candidate[]>();
  const offView = new Map<LinkReason, Candidate[]>();
  for (const edge of edges.sort(compareCandidates)) {
    const from = byId.get(edge.a)!;
    const to = byId.get(edge.b)!;
    if (haversineM(from.lng, from.lat, to.lng, to.lat) > maxDistance) continue;
    const [x1, y1] = input.project(from.lng, from.lat);
    const [x2, y2] = input.project(to.lng, to.lat);
    const target = segmentInView(x1, y1, x2, y2, input.viewport)
      ? inView
      : offView;
    const bucket = target.get(edge.reason);
    if (bucket) bucket.push(edge);
    else target.set(edge.reason, [edge]);
  }
  // Порядок причин остаётся монотонным (сильная причина раньше).
  const reasons = [...new Set([...inView.keys(), ...offView.keys()])];
  const nearbyCap = Math.floor(limit / MAX_NEARBY_SHARE);
  const spread: Candidate[] = [];
  for (const reason of reasons) {
    if (spread.length >= limit) break;
    const cap = reason === "nearby" ? nearbyCap : limit;
    const slots = Math.min(cap, limit - spread.length);
    const picked = spreadByCells(inView.get(reason) ?? [], slots, byId, cellDeg);
    if (picked.length < slots) {
      picked.push(
        ...spreadByCells(
          offView.get(reason) ?? [],
          slots - picked.length,
          byId,
          cellDeg,
        ),
      );
    }
    spread.push(...picked);
  }

  const drawn: RenderLink[] = spread.flatMap((edge) => {
    const from = byId.get(edge.a)!;
    const to = byId.get(edge.b)!;
    const [x1, y1] = input.project(from.lng, from.lat);
    const [x2, y2] = input.project(to.lng, to.lat);
    return [renderEdge(edge, x1, y1, x2, y2, "v", 1)];
  });
  return { mode: "vacancy", edges: drawn, highlighted: new Set(), total };
}
