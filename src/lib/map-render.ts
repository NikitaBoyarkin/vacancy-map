/**
 * Математика карты без DOM: проекция, радиус города, шкала вилки,
 * гексагональная сетка и раскладка подписей.
 *
 * Вынесено из `src/scripts/map.ts` (там `document` и живой кадр). Эталон
 * поведения — стенд `design-plans/d3-map/`, он отработал свой цикл и удалён.
 * Ни `document`, ни `window` здесь нет — поэтому всё проверяется bun-тестом,
 * а не глазами на странице.
 *
 * Четыре правила дороже остальных:
 *   - проекция — та же формула, что `toWorld` в `src/scripts/map.ts:156-171`.
 *     Разойдясь, пузыри встают рядом с городами, а не на них, и подписи
 *     указывают в пустоту;
 *   - радиус упирается в предел, а факт «на самом деле больше» помечается
 *     отдельно (`isOverflow`): Москва не должна закрывать полстраны;
 *   - `null` в медиане — не «дёшево». `salaryColor(null)` возвращает пустую
 *     строку, и это единственный законный ответ «красить нечем»;
 *   - подпись не пересекает чужое кольцо и другую подпись. Единственное
 *     исключение — первая (самая крупная) подпись: она ставится принудительно,
 *     потому что без неё карта не отвечает на свой главный вопрос;
 *   - марки вакансий не касаются друг друга ни на каком масштабе. Точка
 *     съезжает не дальше `MARKER_SHIFT_WIDE`, иначе вливается в ближайший
 *     кружок с числом: на городском кадре Москвы 487 вакансий давали 14 761
 *     касание, потому что кластеризация выключалась на глубоком зуме.
 *
 * d3 здесь не импортируется намеренно: проекция — семь строк арифметики,
 * гексагон — двадцать, а `d3.geoMercator`/`d3-hexbin` дали бы ту же геометрию
 * с риском разойтись с `toWorld` (у d3 по умолчанию свой клип на антимеридиан,
 * из-за которого ветка `wrapLon` перестала бы работать). B1 берёт
 * `d3-selection`/`d3-zoom` для join и жестов, а не для математики.
 */

import { mapClient } from "../i18n/dict/mapClient";
import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { cityLabel } from "../i18n/vocabulary";

/** Точка в экранных координатах кадра: `[x, y]` в CSS-пикселях. */
export type Point = readonly [x: number, y: number];

/** Окно фокуса из `map-meta.json`: то, что попадает в стартовый кадр. */
export interface MapFocus {
  readonly lonMin: number;
  readonly lonMax: number;
  readonly latMin: number;
  readonly latMax: number;
}

/**
 * `public/assets/map-meta.json`. `latMin`/`latMax` в проекции не участвуют:
 * вертикаль задают `mercTop`/`mercBottom` (значения Меркатора на этих
 * широтах), так что карта и подложка `basemap.svg` считаются одним кодом.
 */
export interface MapMeta {
  readonly width: number;
  readonly height: number;
  readonly lonMin: number;
  readonly lonMax: number;
  readonly latMin: number;
  readonly latMax: number;
  readonly mercTop: number;
  readonly mercBottom: number;
  /** `false` — долгота уже в −180…180, сдвиг +360 не нужен (текущий снимок). */
  readonly wrapLon?: boolean;
  readonly focus?: MapFocus;
}

/** Размер кадра: `W`/`H` из `getBoundingClientRect` контейнера карты. */
export interface FrameSize {
  readonly w: number;
  readonly h: number;
}

/**
 * Город в том виде, в каком он лежит в `cities` из `vacancies.json`:
 * `[название, широта, долгота, вакансий, медиана, вилок]`.
 */
export type CityRow = readonly [
  name: string,
  lat: number,
  lng: number,
  count: number,
  median: number | null,
  withSalary: number,
];

/** Проекция кадра: мир (единицы подложки) и экран (пиксели кадра) — одна формула. */
export interface MapFrame {
  /** Масштаб мир → кадр. Для подложки: `translate(tx, ty) scale(k)`. */
  readonly k: number;
  /** Сдвиг мира в кадре по X, CSS-пиксели. */
  readonly tx: number;
  /** Сдвиг мира в кадре по Y, CSS-пиксели. */
  readonly ty: number;
  /** Ширина мира из меты (единицы подложки). */
  readonly worldWidth: number;
  /** Высота мира из меты (единицы подложки). */
  readonly worldHeight: number;
  /** Мировые координаты без масштаба кадра — ровно `toWorld` из `map.ts`. */
  world(lon: number, lat: number): Point;
  /** Экранные координаты кадра: `world(…) * k + (tx, ty)`. */
  project(lon: number, lat: number): Point;
  /** Радиус города — та же функция `radius`, для удобства вызывающего. */
  radius(n: number): number;
}

/** Ячейка гексагональной сетки: центр решётки и число точек. */
export interface HexBin {
  readonly x: number;
  readonly y: number;
  readonly n: number;
}

/** Город на экране — вход раскладки подписей (минимум, без `CityRow`). */
export interface LabelCity {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly count: number;
  /** Медиана вилки; `null`/отсутствие — «нет медианы», подпись без числа. */
  readonly median?: number | null;
}

/** Слой, для которого раскладываются подписи: у него свой текст и свой радиус. */
export type LabelMode = "density" | "salary";

/** Куда ставить подпись относительно кружка. */
export type LabelAnchor = "start" | "middle" | "end";

/** Прямоугольник подписи в координатах кадра. */
export interface LabelBox {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

/** Результат раскладки: куда встала подпись и чем она накрыта. */
export interface PlacedLabel {
  readonly name: string;
  readonly text: string;
  /** Точка привязки текста (не центр кружка). */
  readonly x: number;
  readonly y: number;
  readonly anchor: LabelAnchor;
  /** 600 у первой (самой крупной) подписи, 500 у остальных. */
  readonly weight: 500 | 600;
  /** Радиус кружка, от которого отсчитан зазор. */
  readonly ring: number;
  /** `true` — подпись поставлена поверх колец: только у первой и только если иначе никак. */
  readonly forced: boolean;
  readonly box: LabelBox;
}

/** Вход раскладки подписей. `measure` — ширина текста (в DOM её даёт `measureText`). */
export interface LabelOptions {
  readonly width: number;
  readonly height: number;
  readonly limit?: number;
  readonly mode?: LabelMode;
  readonly measure?: (text: string) => number;
  /** Язык подписи: «тыс.» / «k» и имя города. По умолчанию русский. */
  readonly lang?: Lang;
}

/** Ниже этого радиуса кружка город считается точкой, а не кружком. */
export const RADIUS_MIN = 4;
/** Предел радиуса: дальше кружок перекрывает полстраны и врёт о величине. */
export const RADIUS_CAP = 26;
/** Первое число вакансий, при котором радиус упирается в предел. */
export const RADIUS_OVERFLOW_FROM = 105;
/** Радиус кружка в слое вилки: там меряют деньгами, а не числом вакансий. */
export const SALARY_DOT_RADIUS = 7;
/** Домен шкалы вилки: низ, середина, верх. Середина — 0.55 домена. */
export const SALARY_DOMAIN: readonly [number, number, number] = [80_000, 212_000, 320_000];
/** Цвета домена: бирюза → зелёный → янтарь (середина — не второй оттенок бирюзы). */
export const SALARY_COLORS: readonly [string, string, string] = ["#4ecdc4", "#a8d94f", "#ffb84d"];
/** Сторона гексагональной ячейки в CSS-пикселях (широкий кадр). */
export const HEX_SIDE = 28;
/** Сторона ячейки на узком кадре: 24 px. */
export const HEX_SIDE_NARROW = 24;
/** Ширина, ниже которой кадр считается узким (совпадает с медиазапросом карты). */
export const NARROW_WIDTH = 860;
/** Сколько городов подписано на широком кадре. */
export const LABEL_LIMIT_WIDE = 12;
/** Сколько городов подписано на узком кадре. */
export const LABEL_LIMIT_NARROW = 6;
/** Число вакансий, с которого подпись получает счётчик: `Москва · 468`. */
export const LABEL_COUNT_ANNOTATE = 12;
/** Зазор между кольцом города и подписью, CSS-пиксели. */
export const LABEL_GAP = 12;
/** Поле кадра, внутри которого подпись обязана остаться, CSS-пиксели. */
export const LABEL_INSET = 6;

/* ---------- марки вакансий ---------- */

/** Радиус одиночной марки вакансии, CSS-пиксели. */
export const MARKER_RADIUS = 4.4;
/** Кружок-кластер: основание, рост с числом и предел (иначе он закроет полстраны). */
export const MARKER_CLUSTER_MIN = 9;
export const MARKER_CLUSTER_GAIN = 1.9;
export const MARKER_CLUSTER_MAX = 22;
/** Просвет между марками: шире обводки, чтобы соседние кружки читались раздельно. */
export const MARKER_GAP = 4;
/** Дальше этого марка не съезжает со своей координаты, CSS-пиксели. */
export const MARKER_SHIFT_MAX = 8;
/** Второй эшелон: если своё место занято, марка отходит до этого предела. */
export const MARKER_SHIFT_WIDE = 12;
/** Сколько вакансий кружок забирает, прежде чем отдать место соседнему. */
export const MARKER_ABSORB_MAX = 36;
/** Шаг поиска свободного места: ближнее кольцо первым, CSS-пиксели. */
const MARKER_SHIFT_RINGS: readonly number[] = [3, 6, MARKER_SHIFT_MAX];
const MARKER_SHIFT_WIDE_RINGS: readonly number[] = [MARKER_SHIFT_WIDE];
/** Сколько направлений перебирается на каждом кольце. */
const MARKER_SHIFT_ANGLES = 12;

/** Половина высоты коробки подписи: кегль 11 → ±8 px. */
const LABEL_BOX_HALF = 8;
/** Средняя ширина символа для тестов и SSR: в DOM её даёт `measureText`. */
const DEFAULT_CHAR_WIDTH = 6.2;
/** Запас кадра вокруг окна фокуса: как `* 1.06` в `fitWorld` (map.ts:209). */
const FRAME_PAD = 1.06;
/** Основание радиуса и его рост: `r = clamp(3.5 + 2.2·√n, 4, 26)`. */
const RADIUS_BASE = 3.5;
const RADIUS_GAIN = 2.2;

/** Широта → координата Меркатора. Ровно как `mercator` в `src/scripts/map.ts:154`. */
function mercator(lat: number): number {
  return Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
}

/** Долгота в той системе, в которой её ждёт мир (см. `wrapLon` в мете). */
function worldLon(meta: MapMeta, lon: number): number {
  if (meta.wrapLon === false) return lon;
  return lon < 0 ? lon + 360 : lon;
}

/** Долгота → мировая X. Как в `toWorld` (map.ts:161). */
function worldX(meta: MapMeta, lon: number): number {
  return ((worldLon(meta, lon) - meta.lonMin) / (meta.lonMax - meta.lonMin)) * meta.width;
}

/** Широта → мировая Y. Как в `toWorld` (map.ts:162). */
function worldY(meta: MapMeta, lat: number): number {
  return ((meta.mercTop - mercator(lat)) / (meta.mercTop - meta.mercBottom)) * meta.height;
}

/**
 * Кадр карты: окно фокуса из меты вписывается в `frame` с запасом 6%, как
 * `fitWorld` в `map.ts:201-215`. `project` даёт экранные координаты, `world` —
 * мировые (те же, что `toWorld`), `k`/`tx`/`ty` — трансформация подложки.
 *
 * Без `focus` кадр — весь мир с запасом 0.92, как запасная ветка `fitWorld`.
 */
export function projectFrame(meta: MapMeta, frame: FrameSize): MapFrame {
  const w = frame.w;
  const h = frame.h;
  const focus = meta.focus;

  let k: number;
  let cx: number;
  let cy: number;
  if (focus) {
    const ax = worldX(meta, focus.lonMin);
    const bx = worldX(meta, focus.lonMax);
    const ay = worldY(meta, focus.latMax);
    const by = worldY(meta, focus.latMin);
    const spanX = Math.abs(bx - ax) || 1;
    const spanY = Math.abs(by - ay) || 1;
    k = Math.min(w / (spanX * FRAME_PAD), h / (spanY * FRAME_PAD));
    cx = (ax + bx) / 2;
    cy = (ay + by) / 2;
  } else {
    k = Math.min(w / meta.width, h / meta.height) * 0.92;
    cx = meta.width / 2;
    cy = meta.height / 2;
  }

  const tx = w / 2 - cx * k;
  const ty = h / 2 - cy * k;

  const world = (lon: number, lat: number): Point => [worldX(meta, lon), worldY(meta, lat)];
  const project = (lon: number, lat: number): Point => {
    const [x, y] = world(lon, lat);
    return [x * k + tx, y * k + ty];
  };

  return {
    k,
    tx,
    ty,
    worldWidth: meta.width,
    worldHeight: meta.height,
    world,
    project,
    radius,
  };
}

/**
 * Ядро облака точек для кадра города: по каждой оси отбрасываются крайние
 * `trim` долей точек (по умолчанию 2 %), чтобы одна дальняя геокодировка не
 * сжимала кадр. Возвращает мировые координаты; `null` — точек нет.
 */
export interface CoreBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export function coreBounds(points: readonly Point[], trim = 0.02): CoreBox | null {
  if (!points.length) return null;
  const quantile = (values: number[], q: number): number => {
    const sorted = [...values].sort((a, b) => a - b);
    const index = Math.min(
      sorted.length - 1,
      Math.max(0, Math.round(q * (sorted.length - 1)))
    );
    return sorted[index];
  };
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return {
    x0: quantile(xs, trim),
    y0: quantile(ys, trim),
    x1: quantile(xs, 1 - trim),
    y1: quantile(ys, 1 - trim),
  };
}

/**
 * Радиус кружка города: `clamp(3.5 + 2.2·√n, 4, 26)`.
 *
 * Площадь растёт с числом вакансий, но не безгранично: Москва (468) упирается
 * в 26 px и помечается переливом, а не растёт до полстраны. Отрицательное и
 * нечисловое `n` даёт минимальный радиус, а не `NaN`.
 */
export function radius(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return RADIUS_MIN;
  return Math.min(RADIUS_CAP, Math.max(RADIUS_MIN, RADIUS_BASE + RADIUS_GAIN * Math.sqrt(n)));
}

/**
 * Город упёрся в предел радиуса: `radius(n) >= RADIUS_CAP`. Наступает с 105
 * вакансий (104 ещё 25.9 px) — тогда кружок помечается пунктиром, а радиус
 * дальше не растёт, чтобы знак говорил «больше», а размер не врал.
 */
export function isOverflow(n: number): boolean {
  return radius(n) >= RADIUS_CAP;
}

/**
 * Цвет медианной вилки: `80000 → #4ecdc4`, `212000 → #a8d94f`,
 * `320000 → #ffb84d`, линейно по каналам RGB, с зажимом на краях домена.
 *
 * `null` (медианы нет) возвращает `""` — пустую строку, а не цвет: в слое
 * вилки это значит «полый кружок». Дешёвый город получает `#4ecdc4`, поэтому
 * пустая строка от него отличима и в разметке (`fill` есть/нет), и в тесте.
 *
 * `colors` — ступени текущей темы. На светлом фоне тёмно-бирюзовый и тёмно-
 * янтарный уже стоят в токенах (`--data-cool`/`--data-warm`), а тёмные значения
 * давали на `--map-land: #f8f2da` контраст 1.47–1.72:1 — ниже порога 3:1 для
 * графического объекта (WCAG 2.2 SC 1.4.11). По умолчанию — тёмная палитра,
 * поэтому чистая функция остаётся проверяемой без DOM.
 */
export function salaryColor(
  median: number | null,
  colors: readonly [string, string, string] = SALARY_COLORS,
): string {
  if (median == null || !Number.isFinite(median)) return "";
  const low = SALARY_DOMAIN[0];
  const mid = SALARY_DOMAIN[1];
  const high = SALARY_DOMAIN[2];
  if (median <= low) return colors[0];
  if (median >= high) return colors[2];
  const firstHalf = median <= mid;
  const t = firstHalf ? (median - low) / (mid - low) : (median - mid) / (high - mid);
  return mixHex(
    firstHalf ? colors[0] : colors[1],
    firstHalf ? colors[1] : colors[2],
    t,
  );
}

/** Линейная смесь двух `#rrggbb` по каналам. */
function mixHex(from: string, to: string, t: number): string {
  const a = parseHex(from);
  const b = parseHex(to);
  const channels = [0, 1, 2].map((index) => Math.round(a[index] + (b[index] - a[index]) * t));
  return `#${channels.map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function parseHex(hex: string): [number, number, number] {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

/**
 * Гексагональная сетка плотности: точка ищет ближайший центр по трём соседним
 * строкам решётки (этого достаточно, чтобы привязка была точной).
 *
 * `side` — сторона ячейки в CSS-пикселях (`HEX_SIDE` / `HEX_SIDE_NARROW`).
 * Возвращаются только занятые ячейки: сумма `n` равна числу переданных точек,
 * порядок — по `(y, x)`, поэтому результат не зависит от порядка входа и
 * одинаков между двумя прогонами.
 */
export function hexbins(points: readonly Point[], side: number): HexBin[] {
  if (!(side > 0) || points.length === 0) return [];
  const cellRadius = side / Math.sqrt(3);
  const stepX = Math.sqrt(3) * cellRadius;
  const stepY = 1.5 * cellRadius;
  const bins = new Map<string, { x: number; y: number; n: number }>();

  for (const [px, py] of points) {
    const row = Math.round(py / stepY);
    let bestKey = "";
    let bestX = 0;
    let bestY = 0;
    let bestDistance = Infinity;
    for (let j = row - 1; j <= row + 1; j += 1) {
      const shift = Math.abs(j) % 2 ? 0.5 : 0;
      const column = Math.round(px / stepX - shift);
      for (let i = column - 1; i <= column + 1; i += 1) {
        const hx = stepX * (i + shift);
        const hy = stepY * j;
        const distance = (hx - px) ** 2 + (hy - py) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestKey = `${i},${j}`;
          bestX = hx;
          bestY = hy;
        }
      }
    }
    const bin = bins.get(bestKey);
    if (bin) bin.n += 1;
    else bins.set(bestKey, { x: bestX, y: bestY, n: 1 });
  }

  return [...bins.values()].sort((a, b) => a.y - b.y || a.x - b.x);
}

/** Сколько городов подписать на кадре такой ширины: 6 при `<= 860`, иначе 12. */
export function labelLimit(width: number): number {
  return width <= NARROW_WIDTH ? LABEL_LIMIT_NARROW : LABEL_LIMIT_WIDE;
}

/* ---------- марки вакансий: раскладка без слипания ---------- */

/** Радиус марки по числу вакансий в ней: 4.4 у одиночной, 9…22 у кружка. */
export function markerRadius(count: number): number {
  if (!(count > 1)) return MARKER_RADIUS;
  return Math.min(MARKER_CLUSTER_MAX, MARKER_CLUSTER_MIN + MARKER_CLUSTER_GAIN * Math.sqrt(count));
}

/** Вакансия на карте: ключ для d3-join и экранные координаты. */
export interface MarkerPoint {
  readonly key: string;
  readonly x: number;
  readonly y: number;
}

/** Препятствие раскладки: то, что уже нарисовано отдельно (выбранная вакансия). */
export interface MarkerObstacle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Марка после раскладки: одиночная вакансия или кружок с числом. */
export interface MarkerGroup {
  /** Ключ первой вакансии группы — он же ключ d3-join. */
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Вакансии группы: одна у одиночной марки, порядок алфавитный. */
  readonly keys: readonly string[];
}

export interface MarkerOptions {
  readonly obstacles?: readonly MarkerObstacle[];
}

/**
 * Раскладка марок вакансий: две марки никогда не касаются друг друга.
 *
 * Порядок такой, и он же порядок приоритета:
 *   1. Точки, стоящие буквально на одной координате, собираются в кучку.
 *      Кучка — это данные, а не плотность отрисовки: у 94 вакансий центра
 *      Москвы координата одна и та же.
 *   2. Кучки ставятся первыми, крупные раньше мелких: самой большой нужен
 *      самый большой кружок, и она получает его на своей координате.
 *   3. Одиночная вакансия ищет место сначала на своей координате, потом на
 *      кольцах `3`, `6` и `MARKER_SHIFT_MAX` px (12 направлений на кольцо),
 *      и только если всё это занято — на кольце `MARKER_SHIFT_WIDE`.
 *   4. Если места нет и там, вакансия вливается в ближайшую марку. Радиус
 *      кружка растёт с числом, но только когда ему хватает места; набрав
 *      `MARKER_ABSORB_MAX`, кружок перестаёт расти и дальше копит число —
 *      иначе одна кучка съедает весь город, а вокруг стоят пустые точки.
 *
 * Вранье о координате ограничено дважды: 8 px — обычный сдвиг, 12 px — второй
 * эшелон (на городском зуме Москвы это ≈ 3.5 км). Дальше точка не уезжает:
 * она либо вливается в кружок, либо остаётся на своей координате.
 *
 * Порядок входа не важен: точки сортируются по ключу, поэтому один и тот же
 * кадр даёт одинаковую раскладку при любом порядке `state.filtered`.
 *
 * Инвариант (его держит тест): для любых двух марок
 * `dist(a, b) >= a.r + b.r + MARKER_GAP`. Круги не пересекаются ни на одном
 * масштабе, а сумма `keys.length` равна числу переданных точек.
 */
export function layoutMarkers(
  points: readonly MarkerPoint[],
  options: MarkerOptions = {},
): MarkerGroup[] {
  if (!points.length) return [];

  const obstacles = options.obstacles ?? [];
  const cell = 2 * MARKER_CLUSTER_MAX + MARKER_GAP;
  const grid = new Map<string, number[]>();
  const placed: Array<{ x: number; y: number; r: number; key: string; keys: string[] }> = [];

  const keyOf = (x: number, y: number): string => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;

  /** Регистрация марки: в список и в сетку поиска. */
  const add = (x: number, y: number, r: number, keys: string[]): void => {
    placed.push({ x, y, r, key: keys[0], keys: [...keys] });
    const bucket = grid.get(keyOf(x, y));
    if (bucket) bucket.push(placed.length - 1);
    else grid.set(keyOf(x, y), [placed.length - 1]);
  };

  /* Индекс касающейся марки или `-1`. Минус два — препятствие: выбранная
   * вакансия стоит на своём месте, и марки её не накрывают. */
  const hit = (x: number, y: number, r: number): number => {
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const index of bucket) {
          const other = placed[index];
          if (Math.hypot(x - other.x, y - other.y) < r + other.r + MARKER_GAP) return index;
        }
      }
    }
    for (const obstacle of obstacles) {
      if (Math.hypot(x - obstacle.x, y - obstacle.y) < r + obstacle.r + MARKER_GAP) return -2;
    }
    return -1;
  };

  /** Растёт ли кружок, не задев соседа: иначе он останется прежнего размера. */
  const canGrow = (index: number, r: number): boolean => {
    const self = placed[index];
    const gx = Math.floor(self.x / cell);
    const gy = Math.floor(self.y / cell);
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const other of bucket) {
          if (other === index) continue;
          const mark = placed[other];
          if (Math.hypot(self.x - mark.x, self.y - mark.y) < r + mark.r + MARKER_GAP) return false;
        }
      }
    }
    for (const obstacle of obstacles) {
      if (Math.hypot(self.x - obstacle.x, self.y - obstacle.y) < r + obstacle.r + MARKER_GAP) return false;
    }
    return true;
  };

  /**
   * Ближайшие марки по возрастанию расстояния — в радиусе двух ячеек сетки.
   * Слияние берёт первую, которая может принять число без наезда на соседа.
   */
  const near = (x: number, y: number): number[] => {
    const found: Array<[number, number]> = [];
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    for (let dx = -2; dx <= 2; dx += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        const bucket = grid.get(`${gx + dx},${gy + dy}`);
        if (!bucket) continue;
        for (const index of bucket) {
          const mark = placed[index];
          found.push([Math.hypot(x - mark.x, y - mark.y), index]);
        }
      }
    }
    found.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return found.map((entry) => entry[1]);
  };

  /* Точки на одной координате — это не «плотный район», а одна кучка: у 94
   * вакансий центра Москвы координата буквально одна. Совпадение берётся
   * точное, а не «ближе 1.5 px»: порог склеил бы соседние адреса в одну
   * кучку цепочкой и снова свернул бы полгорода в один кружок. */
  const ordered = [...points].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const piles = new Map<string, { x: number; y: number; keys: string[] }>();
  for (const point of ordered) {
    const id = `${point.x},${point.y}`;
    const pile = piles.get(id);
    if (pile) {
      pile.keys.push(point.key);
      continue;
    }
    piles.set(id, { x: point.x, y: point.y, keys: [point.key] });
  }

  // Крупные кучки — первыми: им нужен самый большой кружок.
  const groups = [...piles.values()].sort(
    (a, b) => b.keys.length - a.keys.length || (a.keys[0] < b.keys[0] ? -1 : 1),
  );

  for (const group of groups) {
    const r = markerRadius(group.keys.length);
    let spot: Point | null = null;
    for (const [dx, dy] of MARKER_OFFSETS) {
      const x = group.x + dx;
      const y = group.y + dy;
      // `-1` — свободно; `>= 0` — чужая марка, `-2` — выбранная вакансия.
      if (hit(x, y, r) !== -1) continue;
      spot = [x, y];
      break;
    }
    // Своё место занято: одиночная вакансия отходит дальше, но остаётся
    // точкой на своей стороне улицы, а не вливается в чужой кружок.
    if (!spot && group.keys.length === 1) {
      for (const [dx, dy] of MARKER_OFFSETS_WIDE) {
        const x = group.x + dx;
        const y = group.y + dy;
        if (hit(x, y, r) !== -1) continue;
        spot = [x, y];
        break;
      }
    }

    if (spot) {
      add(spot[0], spot[1], r, group.keys);
      continue;
    }

    /* Свободного места нет — кучка вливается в ближайшую марку. Радиус
     * увеличивается только если он никого не задевает: число, вылезшее из
     * кружка, читается как отдельная марка, а накрытый сосед — как слипание. */
    let merged = false;
    const reach = near(group.x, group.y);
    for (const index of reach) {
      const mark = placed[index];
      // Кружок не резиновый: набрав своё, он отдаёт место соседнему, иначе
      // одна кучка съедает весь город, а вокруг стоят пустые точки.
      if (mark.keys.length + group.keys.length > MARKER_ABSORB_MAX) continue;
      const grown = markerRadius(mark.keys.length + group.keys.length);
      if (grown > mark.r && !canGrow(index, grown)) continue;
      mark.r = grown;
      mark.keys.push(...group.keys);
      merged = true;
      break;
    }
    if (merged) continue;

    // Последний случай: места нет ни под кружок, ни под рост. Число остаётся
    // в подсказке марки, геометрия не меняется — слипания не появляется.
    const fallback = reach.find((index) => placed[index].r >= markerRadius(2)) ?? reach[0];
    if (fallback === undefined) add(group.x, group.y, r, group.keys);
    else placed[fallback].keys.push(...group.keys);
  }

  return placed.map((mark) => ({
    key: mark.key,
    x: mark.x,
    y: mark.y,
    r: mark.r,
    keys: [...mark.keys].sort(),
  }));
}

/**
 * Куда марка может съехать: своя координата, потом кольца 3, 6 и 8 px по 12
 * направлениям. Порядок фиксирован — от него зависит, кто первым займёт место.
 */
export const MARKER_OFFSETS: ReadonlyArray<Point> = offsetsFor(MARKER_SHIFT_RINGS);

/** Второй эшелон для одиночной вакансии, которой не хватило ближних колец. */
export const MARKER_OFFSETS_WIDE: ReadonlyArray<Point> = offsetsFor(MARKER_SHIFT_WIDE_RINGS);

function offsetsFor(rings: readonly number[]): ReadonlyArray<Point> {
  const list: Point[] = [[0, 0]];
  for (const ring of rings) {
    for (let index = 0; index < MARKER_SHIFT_ANGLES; index += 1) {
      const angle = (2 * Math.PI * index) / MARKER_SHIFT_ANGLES;
      list.push([ring * Math.cos(angle), ring * Math.sin(angle)]);
    }
  }
  return list;
}

/** Позиция подписи относительно кружка: 8 мест, сначала сверху. */
interface LabelSpot {
  readonly dx: number;
  readonly dy: number;
  readonly anchor: LabelAnchor;
}

const LABEL_SPOTS: readonly LabelSpot[] = [
  { dx: 0, dy: -1, anchor: "middle" },
  { dx: 1, dy: 0, anchor: "start" },
  { dx: -1, dy: 0, anchor: "end" },
  { dx: 0, dy: 1, anchor: "middle" },
  { dx: -0.78, dy: -0.78, anchor: "end" },
  { dx: 0.78, dy: -0.78, anchor: "start" },
  { dx: -0.78, dy: 0.78, anchor: "end" },
  { dx: 0.78, dy: 0.78, anchor: "start" },
];

/** Кольцо, которое подпись не имеет права накрыть. */
interface RingCircle {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/**
 * Раскладка подписей: топ-12 (топ-6 на узком), у каждой — первое из восьми
 * мест вокруг кружка на зазоре `r + 12`, которое после сдвига внутрь кадра
 * не пересекает другую подпись и не накрывает чужое кольцо. Место может
 * начинаться за кромкой: подпись сдвигается на `LABEL_INSET` внутрь, а если
 * она шире кадра целиком — не ставится вовсе.
 *
 * Накрывать нельзя те кружки, которые в этом слое нарисованы: в «плотности» —
 * кольца названных городов (остальные там точки 2.6 px), в «вилке» — кружки
 * всех городов (`SALARY_DOT_RADIUS`). Первая по числу вакансий подпись
 * ставится принудительно сверху даже поверх колец — но не поверх чужой
 * подписи; её `forced` это и помечает.
 *
 * `measure` — ширина текста: в DOM её даёт `canvas.measureText`, в тестах и на
 * сервере — оценка по числу символов. Порядок городов на входе не важен:
 * сортировка по числу вакансий, при равенстве — по названию.
 */
export function layoutLabels(cities: readonly LabelCity[], options: LabelOptions): PlacedLabel[] {
  const width = options.width;
  const height = options.height;
  const mode: LabelMode = options.mode ?? "density";
  const limit = Math.max(0, options.limit ?? labelLimit(width));
  const measure = options.measure ?? defaultMeasure;
  const lang: Lang = options.lang ?? "ru";

  if (limit === 0 || cities.length === 0) return [];

  const ringRadius = (city: LabelCity): number =>
    mode === "salary" ? SALARY_DOT_RADIUS : radius(city.count);
  const chosen = [...cities].sort(compareCities).slice(0, limit);
  const rings: RingCircle[] =
    mode === "salary"
      ? cities.map((city) => ({ x: city.x, y: city.y, r: SALARY_DOT_RADIUS }))
      : chosen.map((city) => ({ x: city.x, y: city.y, r: ringRadius(city) }));

  const boxes: LabelBox[] = [];
  const placed: PlacedLabel[] = [];

  chosen.forEach((city, index) => {
    const text = labelText(city, mode, lang);
    const textWidth = measure(text);
    const ring = ringRadius(city);
    // Подпись, прижатая к кромке кадра, сдвигается внутрь на ширину выхода:
    // у единственной подписи слоя на телефоне нет права уехать за левый край —
    // `overflow: hidden` у `.map-area` её просто съест.
    const place = (ax: number, ay: number, anchor: LabelAnchor) => {
      let box = boxAt(ax, ay, textWidth, anchor);
      const shiftX =
        box.x1 < LABEL_INSET ? LABEL_INSET - box.x1 : box.x2 > width - LABEL_INSET ? width - LABEL_INSET - box.x2 : 0;
      const shiftY =
        box.y1 < LABEL_INSET ? LABEL_INSET - box.y1 : box.y2 > height - LABEL_INSET ? height - LABEL_INSET - box.y2 : 0;
      if (shiftX || shiftY) {
        ax += shiftX;
        ay += shiftY;
        box = boxAt(ax, ay, textWidth, anchor);
      }
      return { x: ax, y: ay, box };
    };
    const fitsFrame = (box: LabelBox): boolean =>
      box.x1 >= LABEL_INSET - 0.01 &&
      box.x2 <= width - LABEL_INSET + 0.01 &&
      box.y1 >= LABEL_INSET - 0.01 &&
      box.y2 <= height - LABEL_INSET + 0.01;
    let spot: { anchor: LabelAnchor; x: number; y: number; box: LabelBox; forced: boolean } | null = null;

    for (const candidate of LABEL_SPOTS) {
      const ax = city.x + candidate.dx * (ring + LABEL_GAP);
      const ay = city.y + candidate.dy * (ring + LABEL_GAP);
      const { x, y, box } = place(ax, ay, candidate.anchor);
      if (!fitsFrame(box)) continue;
      if (boxes.some((other) => boxesIntersect(box, other))) continue;
      if (rings.some((circle) => boxHitsCircle(box, circle))) continue;
      spot = { anchor: candidate.anchor, x, y, box, forced: false };
      break;
    }

    if (!spot && index === 0) {
      const { x, y, box } = place(city.x, city.y - ring - LABEL_GAP, "middle");
      // Широкая подпись уже кадра — это не подпись, а обрезанный текст.
      if (fitsFrame(box)) spot = { anchor: "middle", x, y, box, forced: true };
    }
    if (!spot) return;

    boxes.push(spot.box);
    placed.push({
      name: city.name,
      text,
      x: spot.x,
      y: spot.y,
      anchor: spot.anchor,
      weight: index === 0 ? 600 : 500,
      ring,
      forced: spot.forced,
      box: spot.box,
    });
  });

  return placed;
}

/** Сортировка городов для подписей: крупные вперёд, при равенстве — по имени. */
function compareCities(a: LabelCity, b: LabelCity): number {
  if (a.count !== b.count) return b.count - a.count;
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
}

/** Текст подписи: число вакансий в «плотности», медиана в «вилке». */
function labelText(city: LabelCity, mode: LabelMode, lang: Lang): string {
  const t = binder(lang, mapClient);
  const name = cityLabel(lang, city.name);
  if (mode === "salary") {
    return city.median == null
      ? name
      : t("label.salary", { name, value: Math.round(city.median / 1000) });
  }
  return city.count >= LABEL_COUNT_ANNOTATE ? t("label.count", { name, count: city.count }) : name;
}

/** Коробка подписи вокруг точки привязки: ±8 px по высоте, ширина — из текста. */
function boxAt(x: number, y: number, textWidth: number, anchor: LabelAnchor): LabelBox {
  const left = anchor === "middle" ? x - textWidth / 2 : anchor === "end" ? x - textWidth : x;
  return { x1: left, y1: y - LABEL_BOX_HALF, x2: left + textWidth, y2: y + LABEL_BOX_HALF };
}

function boxesIntersect(a: LabelBox, b: LabelBox): boolean {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}

/** Коробка против круга: расстояние от центра до ближайшей точки коробки. */
function boxHitsCircle(box: LabelBox, circle: RingCircle): boolean {
  const nx = Math.min(Math.max(circle.x, box.x1), box.x2);
  const ny = Math.min(Math.max(circle.y, box.y1), box.y2);
  const dx = circle.x - nx;
  const dy = circle.y - ny;
  return dx * dx + dy * dy < circle.r * circle.r;
}

/** Оценка ширины текста без DOM: кегль 11, средний символ ~6.2 px. */
function defaultMeasure(text: string): number {
  return text.length * DEFAULT_CHAR_WIDTH;
}
