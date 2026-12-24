/**
 * Раскладка слоя «Связи» на карте `/`: чистые функции без DOM и `astro:content`.
 *
 * Причины рёбер и их вес берутся из одного источника с блоком «Похожие» и
 * графом `/graph/` — `src/lib/related.ts`. Сюда приходит уже готовый список
 * неориентированных рёбер `related-links.json`, собранный тем же `buildRelated`.
 *
 * Три режима, чтобы 1971 ребро не превращались в паутину:
 *   - выбрана вакансия → показываем её связи и подсвечиваем соседей;
 *   - кадр страны → агрегируем рёбра по паре городов и причине;
 *   - городской кадр → показываем отдельные рёбра видимых вакансий, сначала
 *     самые сильные причины, с потолком на число линий.
 *
 * Детерминизм обязателен: один и тот же вход всегда даёт одни и те же координаты
 * и порядок, иначе слой «дёргается» при каждом перерисовывании кадра.
 */

import { REASON_WEIGHT, type RelatedReason } from "./related";

export type LinkReason = RelatedReason;
export type LinkTuple = readonly [number, number, number];

export interface LinkPayload {
  readonly reasons: readonly string[];
  readonly nodes?: number;
  readonly edges: readonly LinkTuple[];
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
};

/** Толщина ребра по силе причины: та же иерархия, что в `REASON_WEIGHT`. */
export const REASON_WIDTH: Record<LinkReason, number> = {
  company: 2.4,
  "city-role": 1.8,
  "role-experience": 1.4,
  role: 1,
};

export const MAX_CITY_LINKS = 48;
export const MAX_VACANCY_LINKS = 220;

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

export interface BuildLinkLayerInput {
  readonly payload: LinkPayload | null;
  readonly points: readonly LinkPoint[];
  readonly cities: readonly LinkCity[];
  readonly visible: ReadonlySet<number>;
  readonly selected: number | null;
  readonly zoom: number;
  readonly cityZoom: number;
  /** `(lng, lat) → [x, y]` в экранных координатах текущего кадра. */
  readonly project: (lng: number, lat: number) => readonly [number, number];
  readonly maxCityLinks?: number;
  readonly maxVacancyLinks?: number;
}

function reasonOf(reasons: readonly string[], index: number): LinkReason | null {
  const name = reasons[index];
  return name in REASON_WEIGHT ? (name as LinkReason) : null;
}

/** Рёбра, у которых оба конца есть в снимке и прошли текущие фильтры. */
function visibleEdges(input: BuildLinkLayerInput): {
  reason: LinkReason;
  a: number;
  b: number;
}[] {
  const { payload, points, visible } = input;
  if (!payload) return [];
  const byId = new Map(points.map((point) => [point.id, point]));
  const out: { reason: LinkReason; a: number; b: number }[] = [];
  for (const [a, b, index] of payload.edges) {
    const reason = reasonOf(payload.reasons, index);
    if (!reason || !visible.has(a) || !visible.has(b)) continue;
    if (!byId.has(a) || !byId.has(b)) continue;
    out.push({ a, b, reason });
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
      .sort((x, y) => {
        const order = (r: LinkReason) => REASON_WEIGHT[r];
        return order(y.reason) - order(x.reason) || x.a - y.a || x.b - y.b;
      });
    const highlighted = new Set<number>([selected]);
    const drawn: RenderLink[] = [];
    for (const edge of nearby) {
      const otherId = edge.a === selected ? edge.b : edge.a;
      const from = byId.get(selected)!;
      const to = byId.get(otherId);
      if (!to) continue;
      highlighted.add(otherId);
      const [x1, y1] = input.project(from.lng, from.lat);
      const [x2, y2] = input.project(to.lng, to.lat);
      drawn.push({
        key: `s:${Math.min(edge.a, edge.b)}:${Math.max(edge.a, edge.b)}`,
        a: edge.a,
        b: edge.b,
        reason: edge.reason,
        x1,
        y1,
        x2,
        y2,
        count: 1,
      });
    }
    return { mode: "selected", edges: drawn, highlighted, total };
  }

  // Режим 2: кадр страны — пучки по паре городов, чтобы между Москвой и
  // Петербургом была одна линия со счётчиком, а не сотня наложенных рёбер.
  if (input.zoom < input.cityZoom) {
    const cityOf = (id: number) => byId.get(id)?.city;
    const bundles = new Map<string, { a: number; b: number; reason: LinkReason; count: number }>();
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
          REASON_WEIGHT[y.reason] - REASON_WEIGHT[x.reason] ||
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
          {
            key: `c:${bundle.a}:${bundle.b}:${bundle.reason}`,
            a: bundle.a,
            b: bundle.b,
            reason: bundle.reason,
            x1,
            y1,
            x2,
            y2,
            count: bundle.count,
          },
        ];
      });
    return { mode: "city", edges: drawn, highlighted: new Set(), total };
  }

  // Режим 3: городской кадр — отдельные вакансии, сначала сильные причины.
  const limit = input.maxVacancyLinks ?? MAX_VACANCY_LINKS;
  const drawn: RenderLink[] = edges
    .sort((x, y) => {
      const order = (r: LinkReason) => REASON_WEIGHT[r];
      return (
        order(y.reason) - order(x.reason) ||
        Math.min(x.a, x.b) - Math.min(y.a, y.b) ||
        Math.max(x.a, x.b) - Math.max(y.a, y.b)
      );
    })
    .slice(0, limit)
    .flatMap((edge) => {
      const from = byId.get(edge.a)!;
      const to = byId.get(edge.b)!;
      const [x1, y1] = input.project(from.lng, from.lat);
      const [x2, y2] = input.project(to.lng, to.lat);
      return [
        {
          key: `v:${Math.min(edge.a, edge.b)}:${Math.max(edge.a, edge.b)}`,
          a: edge.a,
          b: edge.b,
          reason: edge.reason,
          x1,
          y1,
          x2,
          y2,
          count: 1,
        },
      ];
    });
  return { mode: "vacancy", edges: drawn, highlighted: new Set(), total };
}
