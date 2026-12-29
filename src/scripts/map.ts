// @ts-nocheck
/* Карта рынка аналитиков: 3D-глобус на Canvas 2D (`globe-render.ts`) под
 * прозрачным SVG-слоем марок (`src/lib/dom.ts`), математика вида — `globe.ts`.
 * Состояние фильтров, выбранная вакансия и шортлист живут в URL и localStorage.
 *
 * Что где, чтобы не искать заново:
 *   - проекция, поворот, зум и разбор гекс-сетки — `src/lib/globe.ts`;
 *   - океан, суша, сетка и светотень — `src/scripts/globe-render.ts`;
 *   - жест: перетаскивание вращает шар (lon/lat), колесо и пинч масштабируют
 *     `zoom`; `view = createGlobeView(globe, {w,h})` даёт `project(lon,lat)`;
 *   - сцена: группы `#hex`, `#cities`, `#points`, `#rings`, `#labels`,
 *     `#focus-ring` — создаются один раз в `ensureScene()`; SVG лежит поверх
 *     canvas и не имеет непрозрачной подложки;
 *   - слой — атрибут `#map[data-layer]`: CSS гасит `.layer-density` /
 *     `.layer-salary`, скрипт не пересобирает разметку на клик.
 *
 * ponytail: untyped DOM controller | when: the map grows a module boundary worth
 * typing, this file gets an interface per data row.
 */

import {
  SALARY_TOP,
  buildQueryString,
  hasActiveFilters,
  parseFilterParams,
  salaryMatches,
} from "../lib/filters";
import { groupPoints, isGroupKey, isSortKey, sortPoints } from "../lib/sort";
import { highlightRanges, prepare, rank } from "../lib/search";
import { nextIndex, optionId, suggestions } from "../lib/search-suggest";
import {
  MAX_COMPARE,
  MIN_COMPARE,
  buildCohorts,
  compareTable,
  salarySpan,
  toCsv,
} from "../lib/compare";
import { companiesWithContacts } from "../lib/contacts";
import { buildMiniGraph } from "../lib/mini-graph";
import {
  REASON_COLOR,
  REASON_WIDTH,
  buildLinkLayer,
  parseLinkPayload,
  parseSpatialPayload,
  type LinkPayload,
  type SpatialPayload,
} from "../lib/map-links";
import { salaryStats } from "../lib/aggregates";
import { caveatFor, sliceNotes, sliceValue } from "../lib/slices";
import { mapClient } from "../i18n/dict/mapClient";
import { units } from "../i18n/dict/units";
import { fmtCurrency, fmtMoney, fmtNumber } from "../i18n/format";
import { langFromPath } from "../i18n/lang";
import { binder, plural } from "../i18n/t";
import { cityLabel, experienceLabel, roleLabel, workplaceLabel } from "../i18n/vocabulary";
import {
  captureFiltersApplied,
  captureVacancyCardOpened,
  captureVacancySaved,
} from "./analytics";
import {
  buildGlobeMesh,
  clampLat,
  clampZoom,
  createGlobeView,
  degreesPerPixel,
  fitZoomForPoints,
  inflateGlobeLand,
  lonDelta,
  normalizeLon,
  type GlobeLandPayload,
  type GlobeMesh,
  type GlobeView,
} from "../lib/globe";
import { drawGlobe } from "./globe-render";
import { attr, cls, datum, join, style, svgEl, text } from "../lib/dom";
import {
  HEX_SIDE,
  HEX_SIDE_NARROW,
  NARROW_WIDTH,
  SALARY_DOT_RADIUS,
  SALARY_COLORS,
  hexbins,
  isOverflow,
  labelLimit,
  layoutLabels,
  layoutMarkers,
  radius,
  salaryColor,
} from "../lib/map-render";

const $ = (id) => document.getElementById(id);

/* Гейт рендера читает ровно два атрибута: `data-rendered` — карта дорисована,
 * `data-error` — скрипт упал. Без них пустой холст и рабочий холст
 * выглядят в dump-DOM одинаково, и «у меня открылось» остаётся единственной
 * проверкой. Слушатели живут на уровне модуля, чтобы поймать и падение до
 * `boot`; `data-rendered` ставит `draw()` на первом кадре. */
addEventListener("error", (event) => {
  document.documentElement.dataset.error = event.message;
});
addEventListener("unhandledrejection", (event) => {
  const reason = event.reason;
  document.documentElement.dataset.error = String(reason?.message ?? reason);
});
/* Язык страницы берётся из адреса один раз на входе: карта — клиентский
 * скрипт, у неё нет `lang` из `<Base>`, как у компонента. Дальше только `t`.
 * В бандл тянется один словарь раздела (`mapClient`) и формы числа (`units`),
 * а не все строки сайта. */
const LANG = langFromPath(window.location.pathname);
const t = binder(LANG, mapClient);
const num = (value) => fmtNumber(LANG, value);
// Подпись даты рендерит сервер (`snapshotDate`); клиент её только читает.
const snapshotLabel = document.querySelector("[data-snapshot-label]")?.getAttribute("data-snapshot-label") ?? "";
const money = (value) => (value ? fmtMoney(LANG, value) : t("money.missing"));
// Валюта приходит в кортеже индексом 15: 1695 EUR не должно печататься как ₽.
const moneyIn = (value, cur) => (value ? fmtCurrency(LANG, value, cur) : t("money.missing"));
/** Число с существительным: «12 вакансий» / «12 jobs». */
const vacancies = (count) => `${num(count)} ${plural(LANG, count, units, "unit.vacancies")}`;
/** Подпись города: значение снимка в языке страницы. Ключ фильтра остаётся русским. */
const placeName = (name) => cityLabel(LANG, name);
/** Медиана города словами: «медиана X» или честное «вилку назвали меньше трёх раз». */
const medianNote = (median) =>
  median == null ? t("median.noneWhy") : t("median.value", { value: fmtMoney(LANG, median) });
const mobile = matchMedia("(max-width: 860px)");
// BASE_URL has no trailing slash on a project page ("/vacancy-map").
const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
const asset = (name) => `${base}assets/${name}`;
// Компании, у которых есть публичный HR-контакт: бейдж в карточке. Отдельный
// набор, а не поле точки — контакт принадлежит компании, а точек у Ozon 33.
let contactCompanies = new Set<string>();
/** Соседи `:SIMILAR_TO` из Neo4j, если сайт собран с NEO4J_URI. */
let neo4jMini = null;
/** Рёбра слоя «Связи» из `related-links.json` (тот же `buildRelated`). */
let linkPayload: LinkPayload | null = null;
/** Пространственные рёбра из `spatial-links.json` (City2Graph). */
let spatialPayload: SpatialPayload | null = null;


const SAVED_KEY = "vacancy-map.saved.v1";
/* Порог «городского кадра»: на глобусе стартовый масштаб равен 1, а прежний
 * кадр страны (k ≈ 2.5) в новых единицах — это 1. Отношение 3.4 / 2.5 ≈ 1.36;
 * за ним города сменяются точками вакансий, как и раньше. */
const CITY_ZOOM = 1.35;
const CITY_ZOOM_FLOOR = 3.6;

const state = {
  meta: null,
  cities: [],
  points: [],
  filtered: [],
  stats: null,
  dynamics: null,
  experienceMeta: [],
  roleNames: [],
  camera: { x: 0, y: 0, scale: 1 },
  selected: null,
  linkLayer: null,
  /** Причина, на которой стоит курсор/фокус в легенде слоя «Связи». */
  linkHover: null,
  saved: new Set(),
  listLimit: 20,
  exp: new Set(),
  roles: new Set(),
  formats: new Set(),
  salaryOnly: false,
  shortlistOnly: false,
  query: "",
  /** Токены последнего запроса — по ним подсвечивается совпадение в списке. */
  tokens: [],
  /** Запрос, который отработал вместо набранного: только там, где о нём стоит сказать. */
  corrected: "",
  city: "",
  salaryMin: 0,
  salaryMax: SALARY_TOP,
  sort: "relevance",
  group: "none",
  markers: [],
  animation: 0,
  /** Маркер под курсором на карте и вакансия, подсвеченная из списка. */
  hover: null,
  cardHover: null,
  /** Подписи интерфейса из снимка: нужны ленивому `prepare`, когда wasm не поднялся. */
  grades: [],
  /** wasm-движок поиска; `null` — считаем на JS (`rank`). */
  engine: null,
};

/* ---------- экран: Canvas-глобус и SVG-сцена ---------- */

/* Состояние вида живёт здесь, а не в `state`: `state` — про фильтры, выбор и
 * шортлист. `globe` — три степени свободы шара (долгота, широта, зум);
 * `view` — производный проектор текущего кадра из `globe.ts`. */
const mapEl = $("map");
const globeEl = $("globe");
const basemapEl = $("basemap");
let width = 0;
let height = 0;
let dpr = 1;
let view = null;
let globeMesh = null;
let scene = null;
/** Индекс города под клавиатурным фокусом в списке «по числу вакансий». -1 — нет. */
let focusIndex = -1;
/** Точка нажатия: по ней отличаем клик от вращения. */
let press = null;

const globe = { lon: 0, lat: 0, zoom: 1 };
const inertia = { lon: 0, lat: 0, active: false };
let fly = null;
let rafId = 0;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Производный вид: вызывается после каждого изменения углов/зума/размера. */
function syncView() {
  if (!(width > 0) || !(height > 0)) {
    view = null;
    return;
  }
  view = createGlobeView(globe, { w: width, h: height });
  state.camera = { x: view.cx, y: view.cy, scale: view.zoom };
  if (globeEl) {
    globeEl.dataset.lon = globe.lon.toFixed(3);
    globeEl.dataset.lat = globe.lat.toFixed(3);
    globeEl.dataset.zoom = globe.zoom.toFixed(4);
  }
}

/** Экранные координаты точки на глобусе. Задняя полусфера тоже даёт [x, y],
 *  поэтому видимость проверяют отдельным `depthOf` (см. draw-функции). */
function screenOf(lon, lat) {
  if (!view) return [0, 0];
  const point = view.project(lon, lat);
  return [point.x, point.y];
}

function depthOf(lon, lat) {
  return view ? view.project(lon, lat).depth : -1;
}

/** Координаты кадра под курсором: SVG-система, а не клиентская. */
function localPoint(event) {
  const rect = mapEl.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/* ---------- вид глобуса: перелёт, инерция, жесты ---------- */

function defaultCenter() {
  const focus = state.meta?.focus;
  if (!focus) return { lon: 98, lat: 60 };
  return {
    lon: normalizeLon((focus.lonMin + focus.lonMax) / 2),
    lat: clampLat((focus.latMin + focus.latMax) / 2),
  };
}

/** Группа сцены: `g` с id и/или классом, добавленная в родителя. */
function group(parent, id, className) {
  const node = svgEl("g");
  if (id) node.setAttribute("id", id);
  if (className) node.setAttribute("class", className);
  parent.appendChild(node);
  return node;
}

/* Сцена собирается один раз: join переиспользует узлы, а CSS гасит
 * неактивный слой по `#map[data-layer]`. Порядок групп — снизу вверх, ровно
 * как в контракте разметки: сетка, города, кольца км, вакансии, подписи,
 * фокус. Кольца под марками: иначе подпись «5 км» и пунктир рисовались поверх
 * кружков-кластеров и читались как чужая подпись марки. */
function ensureScene() {
  if (scene) return scene;
  const hex = group(mapEl, "hex", "layer layer-density");
  // Связи лежат под городами и точками: дуги пучков приходят ровно в центр
  // города и не должны перехватывать клик по нему.
  const links = group(mapEl, "links", "layer layer-links");
  const cities = group(mapEl, "cities");
  const density = group(cities, null, "layer layer-density");
  const salary = group(cities, null, "layer layer-salary");
  const rings = group(mapEl, "rings");
  const points = group(mapEl, "points");
  const labels = group(mapEl, "labels");
  const focus = group(mapEl, "focus-ring");
  const ring = svgEl("circle");
  ring.setAttribute("class", "focus-ring");
  ring.setAttribute("cx", "-20");
  ring.setAttribute("cy", "-20");
  ring.setAttribute("r", "0");
  focus.appendChild(ring);
  scene = { hex, cities, density, salary, links, points, rings, labels, focus };
  return scene;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/** Остановить перелёт/инерцию, если начинается новый жест. */
function stopMotion() {
  fly = null;
  inertia.active = false;
}

/** Перелёт к виду `{lon, lat, zoom}`: долгота по кратчайшей дуге, зум
 *  геометрически (иначе середина пути уезжает в невидимый масштаб). */
function flyTo(target, animate = true, duration = 460, done = null) {
  inertia.active = false;
  const to = {
    lon: normalizeLon(target.lon),
    lat: clampLat(target.lat),
    zoom: clampZoom(target.zoom),
  };
  if (!animate || reducedMotion()) {
    fly = null;
    globe.lon = to.lon;
    globe.lat = to.lat;
    globe.zoom = to.zoom;
    syncView();
    requestDraw();
    done?.();
    return;
  }
  fly = {
    from: { lon: globe.lon, lat: globe.lat, zoom: globe.zoom },
    to,
    start: performance.now(),
    duration: Math.max(1, duration),
    done,
  };
  requestDraw();
}

/* Стартовый кадр — весь глобус, центрированный на России (фокус из меты). */
function fitMap(animate) {
  if (!state.meta || !(width > 0)) return;
  const center = defaultCenter();
  flyTo({ lon: center.lon, lat: center.lat, zoom: 1 }, animate, 460);
}

/** Зум вокруг точки: на глобусе «вокруг курсора» значит повернуть центр к
 *  этой точке и приблизиться — так же работает двойной клик и клик по
 *  кластеру. Без координат (кнопки, клавиши) масштабируем текущий центр. */
function zoomAt(factor, px = null, py = null) {
  if (!state.meta) return;
  let targetLon = globe.lon;
  let targetLat = globe.lat;
  if (px != null && py != null && view) {
    const hit = view.unproject(px, py);
    if (hit) {
      targetLon = hit.lon;
      targetLat = hit.lat;
    }
  }
  flyTo({ lon: targetLon, lat: targetLat, zoom: globe.zoom * factor }, true, 320);
}

/** Выйти из города: снять фильтр, вернуть кадр «Вся Россия», обновить адрес.
 *  Один и тот же выход для кнопки у легенды, «Вся Россия», Esc и крестика в
 *  панели фильтров: четыре разных входа не должны расходиться в поведении. */
function exitCity(animate = true, push = true) {
  // Ховер от кластера/точки переживает возврат кадра: без сброса врезка
  // показала бы случайный город, а не «Всю Россию».
  applyHover(null, 0, 0);
  if (state.city) {
    state.city = "";
    $("city").value = "";
    applyFilters();
    syncQuery(push, "city");
  }
  fitMap(animate);
}

function zoomToCity(name, animate = true) {
  const city = state.cities.find((item) => item[0] === name);
  if (!city) return;
  const index = state.cities.indexOf(city);
  const lat = Number(city[1]);
  const lng = Number(city[2]);
  const points = state.filtered.filter((point) => point.city === index);
  // Кадр — по ядру облака (2–98 % по осям касательной плоскости): одна
  // дальняя геокодировка (92 км от центра Москвы) растягивала bbox вшестеро
  // и оставляла город крошкой в пустом экране. Выбросы по-прежнему рисуются
  // и достижимы вращением и зумом.
  const fitted = fitZoomForPoints(
    lng,
    lat,
    points.map((point) => [point.lng, point.lat]),
    { w: width, h: height },
  );
  const zoom = fitted == null ? Math.max(globe.zoom, 40) : Math.max(CITY_ZOOM_FLOOR, fitted);
  flyTo({ lon: lng, lat, zoom }, animate, 460);
}

/* Жесты глобуса: один палец вращает шар с инерцией, два — пинч-зум, колесо
 * масштабирует; `lon`/`lat` ограничены (±85° широты), зум — в `globe.ts`. */
function ensureGlobeControls() {
  if (mapEl.dataset.globeBound === "1") return;
  mapEl.dataset.globeBound = "1";
  const pointers = new Map();
  let gesture = null;
  let lastMove = 0;
  let activePointer = null;

  const beginGesture = () => {
    const points = [...pointers.values()];
    if (points.length === 1) {
      gesture = {
        kind: "pan",
        lon: globe.lon,
        lat: globe.lat,
        from: points[0],
        last: points[0],
        lastT: performance.now(),
      };
    } else if (points.length >= 2) {
      const [a, b] = points;
      gesture = {
        kind: "pinch",
        zoom: globe.zoom,
        dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
      };
    } else gesture = null;
  };

  mapEl.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!pointers.size) {
      stopMotion();
      setPanning(true);
      hideTip();
    }
    pointers.set(event.pointerId, [localPoint(event).x, localPoint(event).y]);
    activePointer = event.pointerId;
    press = { x: event.clientX, y: event.clientY, k: view?.k ?? 1 };
    beginGesture();
  });

  window.addEventListener("pointermove", (event) => {
    if (!pointers.has(event.pointerId)) return;
    const local = localPoint(event);
    pointers.set(event.pointerId, [local.x, local.y]);
    if (!gesture) beginGesture();
    if (!gesture) return;
    if (gesture.kind === "pan" && pointers.size === 1) {
      const point = pointers.get(event.pointerId);
      const k = view ? degreesPerPixel(view) : 0.05;
      const dLon = -(point[0] - gesture.from[0]) * k;
      const dLat = (point[1] - gesture.from[1]) * k;
      globe.lon = normalizeLon(gesture.lon + dLon);
      globe.lat = clampLat(gesture.lat + dLat);
      const now = performance.now();
      const dt = Math.max(1, now - gesture.lastT);
      inertia.lon = (-(point[0] - gesture.last[0]) * k) * (16 / dt);
      inertia.lat = ((point[1] - gesture.last[1]) * k) * (16 / dt);
      gesture.last = point;
      gesture.lastT = now;
      lastMove = now;
      syncView();
      requestDraw();
      return;
    }
    if (pointers.size >= 2) {
      if (gesture.kind !== "pinch") beginGesture();
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      globe.zoom = clampZoom(gesture.zoom * (dist / gesture.dist));
      syncView();
      requestDraw();
    }
  });

  const endPointer = (event) => {
    if (!pointers.delete(event.pointerId)) return;
    if (activePointer === event.pointerId) activePointer = null;
    if (!pointers.size) {
      const wasPan = gesture?.kind === "pan";
      gesture = null;
      setPanning(false);
      const fresh = performance.now() - lastMove < 80;
      if (!wasPan || reducedMotion() || !fresh || Math.hypot(inertia.lon, inertia.lat) < 0.02) {
        inertia.active = false;
        inertia.lon = 0;
        inertia.lat = 0;
      } else {
        inertia.active = true;
        requestDraw();
      }
      return;
    }
    beginGesture();
  };
  window.addEventListener("pointerup", endPointer);
  window.addEventListener("pointercancel", endPointer);

  mapEl.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode ? 400 : 1;
      const dy = event.deltaY * unit;
      if (!dy) return;
      stopMotion();
      globe.zoom = clampZoom(globe.zoom * Math.exp(-dy * 18e-4));
      syncView();
      requestDraw();
    },
    { passive: false },
  );

  // Двойной клик приближает к точке: сначала смотрим, куда попал курсор.
  mapEl.addEventListener("dblclick", (event) => {
    const point = localPoint(event);
    const hit = view?.unproject(point.x, point.y);
    if (hit) flyTo({ lon: hit.lon, lat: hit.lat, zoom: globe.zoom * 2.2 }, true, 320);
  });
}

/* ---------- загрузка ---------- */

async function boot() {
  try {
    // Критический путь — только то, что видно на первом кадре: проекция,
    // строки снимка и счётчики. Навыки поиска (17,7 КБ gz), контакты компаний
    // (7,7 КБ) и гекс-сетка суши (7 КБ) приезжают следом: океан и сетка
    // рисуются сразу, ни марки, ни легенду эти файлы не меняют.
    //
    // `map-meta`, `stats` и `dynamics` вшиты в HTML сборкой (`#map-bootstrap`):
    // 1,4 КБ gz инлайна дешевле трёх запросов, каждый из которых стоит
    // 562 мс латентности на Fast 3G. `vacancies.json` (32 КБ) остаётся файлом.
    const inline = bootstrap();
    const [meta, loaded, loadedStats, loadedDynamics, loadedExternal] = await Promise.all([
      inline?.meta ?? fetch(asset("map-meta.json")).then((r) => r.json()),
      fetch(asset("vacancies.json")).then((r) => r.json()),
      inline?.stats ?? fetch(asset("stats.json")).then((r) => r.json()),
      inline?.dynamics ?? fetch(asset("dynamics.json")).then((r) => r.json()),
      fetch(asset("map-external.json"))
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);
    let data = loaded;
    let stats = loadedStats;
    let dynamics = loadedDynamics;
    let external = loadedExternal;
    // Снимок мог прийти из кэша под уже новый бандл: JSON лежит без хеша в
    // имени, и 10-минутный `max-age` GitHub Pages переживает деплой. Один
    // повторный запрос мимо кэша отличает устаревшие числа от настоящего
    // расхождения в данных — иначе страница падала бы у тех, у кого ничего
    // не сломано. Перезапрашиваем весь бандл: свежие вакансии рядом со
    // старыми `stats` дали бы карту, которая спорит со своей же полосой KPI.
    // Снимок hh сверяется сам по себе; затем к нему добавляются компактные
    // точки других источников (`map-external.json`) — карта показывает все
    // актуальные вакансии, а медианы и вилки остаются по строкам с вилкой.
    let problems = snapshotProblems(data.vacancies, data.cities);
    if (problems.length) {
      const bust = `?v=${Date.now()}`;
      const [freshData, freshStats, freshDynamics, freshExternal] = await Promise.all([
        fetch(`${asset("vacancies.json")}${bust}`, { cache: "no-store" }),
        fetch(`${asset("stats.json")}${bust}`, { cache: "no-store" }),
        fetch(`${asset("dynamics.json")}${bust}`, { cache: "no-store" }),
        fetch(`${asset("map-external.json")}${bust}`, { cache: "no-store" }),
      ]);
      // Отказ сети — не расхождение данных, и говорить о нём надо другими
      // словами: иначе 404 у повторного запроса выглядел бы как «числа врут».
      if (!freshData.ok || !freshStats.ok || !freshDynamics.ok) {
        throw new Error("повторный запрос снимка не удался — числа не сверены");
      }
      data = await freshData.json();
      stats = await freshStats.json();
      dynamics = await freshDynamics.json();
      external = freshExternal.ok ? await freshExternal.json() : null;
      problems = snapshotProblems(data.vacancies, data.cities);
    }
    if (problems.length) {
      throw new Error(`сверка чисел: ${problems.slice(0, 3).join("; ")}`);
    }
    const merged = mergeExternalSnapshot(data, external?.items ?? []);
    problems = snapshotProblems(merged.vacancies, merged.cities);
    if (problems.length) {
      throw new Error(`сверка чисел: ${problems.slice(0, 3).join("; ")}`);
    }
    if (external?.items?.length && merged.vacancies.length !== stats.total) {
      throw new Error(
        `сверка чисел: точек ${merged.vacancies.length}, в счётчиках ${stats.total}`,
      );
    }
    state.meta = meta;
    state.stats = stats;
    state.dynamics = dynamics;
    state.cities = merged.cities;
    // `prepared` — поисковый индекс вакансии, собранный один раз: скоринг идёт
    // на каждый keystroke и не должен стеммить поля заново. Собирается лениво:
    // если поднялся wasm-движок, индекс ему не нужен и загрузка не тратит 60 мс.
    // Навыки из карточки приходят позже (`loadSkills`): их не видно ни в
    // списке, ни на карточке, но поиск по ним идёт («airflow», «dbt», «jira»).
    state.points = merged.vacancies.map((row) => ({
      id: row[0],
      name: row[1],
      city: row[2],
      lat: row[3],
      lng: row[4],
      company: row[5],
      from: row[6],
      to: row[7],
      mid: row[8],
      grade: row[9],
      cur: row[15],
      role: row[13],
      exp: row[14],
      workplace: row[10],
      url: row[11],
      published: row[12],
      source: row[16] ?? "",
      skills: [],
    }));
    state.experienceMeta = [...data.experience, "не указан"];
    state.roleNames = data.roles;
    state.grades = data.grades;
    restore();
    // Отложенные из прошлого снимка могли исчезнуть из выдачи: стираем их
    // сразу, чтобы compare-count/shortlist-count и шапка не считали призраков.
    // `persist()` ниже (в fillStats) запишет очищенный список и сообщит шапке.
    const knownIds = new Set(state.points.map((point) => point.id));
    const keptSaved = [...state.saved].filter((id) => knownIds.has(id));
    if (keptSaved.length !== state.saved.size) state.saved = new Set(keptSaved);
    bindUi();
    bindLayers();
    fillStats();
    renderSlices();
    ensureScene();
    resize();
    ensureGlobeControls();
    // Слой приходит из адреса (`?layer=links`) или из разметки; дальше он
    // живёт атрибутом, а описание и легенда обязаны совпадать.
    setLayer(new URLSearchParams(location.search).get("layer") || mapEl.dataset.layer, false);
    applyFilters();
    fitMap(false);
    // Первый кадр — синхронно: гейт рендера ждёт `data-rendered`, а rAF в
    // headless-Chrome может не дожить до конца виртуального времени.
    if (!document.documentElement.dataset.rendered) draw();
    $("status").hidden = true;
    // Готовность объявляет `draw()` атрибутом `data-rendered` на <html> — это
    // тот же контракт, что читает внешний гейт рендера. Ниже — всё, без чего
    // первый кадр возможен, поэтому всё это идёт после него.
    // Сортировка 80 городов через `localeCompare(…, "ru")` стоит 39 мс на
    // первой проверке ICU; `<select>` в закрытой панели кадру не нужен. Но
    // `restoreFromUrl()` ниже ставит `value` для `?city=`, поэтому списки
    // должны существовать до него — перенос только за кадр, не за восстановление.
    buildCitySelect();
    restoreFromUrl();
    openFromHash();
    // Шапка ведёт на карту с `?compare=1`: открываем готовое сравнение
    // отложенных и убираем служебный параметр из адреса, чтобы закрытая
    // модалка не открывалась снова после перезагрузки.
    const compareParams = new URLSearchParams(location.search);
    if (compareParams.get("compare") === "1") {
      openCompare();
      compareParams.delete("compare");
      const query = compareParams.toString();
      history.replaceState(
        null,
        "",
        `${location.pathname}${query ? `?${query}` : ""}${location.hash}`,
      );
    }
    // Гекс-сетка суши — первая в очереди после кадра и не блокирует остальное:
    // берега, навыки и движок поиска друг от друга не зависят.
    loadGlobeLand();
    loadSkills().then(loadEngine);
    loadContacts();
    loadNeo4jMini();
    loadLinkPayload();
  } catch (error) {
    console.error(error);
    document.documentElement.dataset.error = error?.message ?? String(error);
    const status = $("status");
    status.textContent = t("status.loadFailed");
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "text-button";
    retry.textContent = t("status.retry");
    retry.addEventListener("click", () => location.reload());
    status.append(retry);
  }
}

/**
 * Вшитый сборкой снимок: `meta`, `stats`, `dynamics` одним `<script>` в HTML.
 * Испорченный инлайн не гасит карту — `null` возвращает её к трём файлам.
 */
function bootstrap() {
  const node = document.getElementById("map-bootstrap");
  if (!node?.textContent) return null;
  try {
    return JSON.parse(node.textContent);
  } catch {
    return null;
  }
}

/** Необязательный файл: его отсутствие — не отказ карты. */
function optionalJson(name, fallback) {
  return fetch(asset(name))
    .then((response) => (response.ok ? response.json() : fallback))
    .catch(() => fallback);
}

/** Навыки из карточки: видны только поиску, поэтому и приезжают после кадра. */
async function loadSkills() {
  const payload = await optionalJson("skills.json", { terms: {} });
  const terms = payload?.terms ?? {};
  let gained = false;
  for (const point of state.points) {
    const list = terms[String(point.id)];
    if (!Array.isArray(list) || !list.length) continue;
    point.skills = list;
    // Кэш индекса строки собран без навыков — его надо пересобрать.
    point.prepared = null;
    gained = true;
  }
  // Без запроса вид списка не меняется; с запросом навыки могут добавить совпадения.
  if (gained && state.query.trim()) applyFilters();
}

/** HR-контакты компаний: бейдж в карточке списка, и только он. */
async function loadContacts() {
  const payload = await optionalJson("contacts.json", { companies: {} });
  contactCompanies = companiesWithContacts(payload);
  // Список уже нарисован без бейджей — перерисовываем, пока в нём нет фокуса:
  // молча выдернуть карточку из-под клавиатуры хуже, чем показать бейдж позже.
  if (!$("list").contains(document.activeElement)) renderList();
}

/** Соседи мини-графа из Neo4j (`:SIMILAR_TO`), когда файл есть в сборке. */
/** Рёбра связей приходят после первого кадра: они нужны только слою «Связи». */
async function loadLinkPayload() {
  const [raw, spatial] = await Promise.all([
    optionalJson("related-links.json", null),
    optionalJson("spatial-links.json", null),
  ]);
  linkPayload = parseLinkPayload(raw);
  spatialPayload = parseSpatialPayload(spatial);
  if (mapEl.dataset.layer === "links") requestDraw();
}

async function loadNeo4jMini() {
  const payload = await optionalJson("neo4j-mini.json", null);
  if (payload?.source !== "neo4j" || !payload.neighbours) return;
  neo4jMini = payload.neighbours;
  const badge = $("mini-graph-source");
  if (badge) badge.hidden = false;
  if (state.selected) renderMiniGraph(state.selected);
}

/** Движок поиска поднимается последним: до него `rank` считает сам. */
function loadEngine() {
  import("../lib/search-engine")
    .then(({ loadSearchEngine }) => loadSearchEngine(engineRows()))
    .then((engine) => {
      if (!engine) return;
      state.engine = engine;
      applyFilters();
    })
    .catch((error) => console.warn("движок поиска не поднялся:", error));
}

/** Гекс-сетка суши — не на критическом пути: океан, сетка и марки городов
 *  рисуются и без берегов; берега догоняют вторым кадром. */
function loadGlobeLand() {
  return fetch(asset("globe-land.json"))
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error("globe-land"))))
    .then((payload: GlobeLandPayload) => inflateGlobeLand(payload))
    .then((land) => {
      globeMesh = buildGlobeMesh(land);
      if (basemapEl) basemapEl.dataset.painted = "1";
      requestDraw();
    })
    .catch((error) => console.warn("гекс-сетка глобуса не приехала:", error));
}

/* ---------- состояние ---------- */

function restore() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_KEY) || "[]");
    if (Array.isArray(raw)) state.saved = new Set(raw.filter((id) => typeof id === "number"));
  } catch {
    state.saved = new Set();
  }
}

function persist() {
  try {
    localStorage.setItem(SAVED_KEY, JSON.stringify([...state.saved]));
  } catch {
    /* приватный режим: шортлист живёт до перезагрузки */
  }
  // Та же кнопка «Сравнить отложенные» живёт в шапке на всех страницах:
  // сообщаем ей, что счётчик изменился, не перезагружая страницу.
  window.dispatchEvent(new Event("vacancy-map:saved-change"));
  $("shortlist-count").textContent = state.saved.size;
  updateCompareButton();
}

function buildCitySelect() {
  const select = $("city");
  state.cities
    .slice()
    .sort((a, b) => placeName(a[0]).localeCompare(placeName(b[0]), LANG))
    .forEach((city) => {
      const option = document.createElement("option");
      option.value = city[0];
      option.textContent = t("label.count", { name: placeName(city[0]), count: num(city[3]) });
      select.append(option);
    });
}

function fillStats() {
  const s = state.stats;
  // На карте — все актуальные вакансии сайта: снимок hh и другие источники.
  $("s-total").textContent = num(s.total);
  $("s-median").textContent = money(s.median_salary);
  $("s-remote").textContent = s.remote_share + "%";
  $("s-moscow").textContent = s.moscow_share + "%";
  $("s-note").textContent = t("kpi.note", {
    date: snapshotLabel || s.generated,
    filled: num(s.with_salary),
    total: num(s.total),
    unit: plural(LANG, s.total, units, "unit.vacancies"),
  });
  // Легенда стоит на домене цветовой шкалы (80к–320к), а не на максимуме
  // видимых городов: иначе подпись обещает диапазон, которого нет.
  persist();
}

function barRow(label, value, ratio, tone, warn = false) {
  const row = document.createElement("div");
  row.className = warn ? "bar-row is-warn" : "bar-row";
  if (tone) row.dataset.tone = tone;

  const name = document.createElement("span");
  name.className = "bar-label";
  name.textContent = label;

  const track = document.createElement("div");
  track.className = "bar-track";
  const fill = document.createElement("i");
  fill.style.width = `${Math.max(2, Math.round(ratio * 100))}%`;
  track.append(fill);

  const amount = document.createElement("span");
  amount.className = "bar-value";
  amount.innerHTML = value;

  row.append(name, track, amount);
  return row;
}

function renderSliceNotes(id, notes) {
  const block = $(id);
  block.textContent = "";
  for (const note of notes) {
    const line = document.createElement("span");
    line.className = note.warn ? "note-line is-warn" : "note-line";
    line.textContent = note.text;
    block.append(line);
  }
}

function renderSlices() {
  const dynamics = state.dynamics;
  if (!dynamics) return;

  $("slices-sub").textContent = t("slices.sub", {
    date: snapshotLabel || dynamics.generated,
    total: num(state.stats.with_salary),
  });

  const flow = dynamics.flow || [];
  const flowChart = $("flow-chart");
  flowChart.textContent = "";
  const maxShare = Math.max(...flow.map((row) => row.share), 1);
  for (const row of flow) {
    flowChart.append(
      barRow(row.label, `${num(row.count)} <small>· ${row.share}%</small>`, row.share / maxShare)
    );
  }
  if (flow.length) {
    const week = flow.slice(0, 3).reduce((sum, row) => sum + row.share, 0);
    $("flow-note").textContent = t("slices.flow", {
      total: num(dynamics.flowBase),
      unit: plural(LANG, dynamics.flowBase, units, "unit.vacancies"),
      week,
    });
  }

  const caveats = dynamics.sliceCaveats || {};
  const maxSalary = Math.max(...(dynamics.roleMedians || []).map((row) => row[2] || 0), 1);
  const roleChart = $("role-chart");
  roleChart.textContent = "";
  for (const [label, count, median] of dynamics.roleMedians || []) {
    if (count < 10) continue;
    const caveat = caveatFor(caveats.role, label);
    roleChart.append(
      barRow(
        label,
        sliceValue(median, caveat?.forks, caveat, money, t),
        median ? median / maxSalary : 0,
        "amber",
        caveat?.warning,
      )
    );
  }
  renderSliceNotes("role-note", sliceNotes(caveats.role, "role", money, t));

  const expChart = $("exp-chart");
  expChart.textContent = "";
  for (const [label, count, median] of dynamics.expMedians || []) {
    if (!count) continue;
    const caveat = caveatFor(caveats.exp, label);
    expChart.append(
      barRow(
        label,
        sliceValue(median, caveat?.forks, caveat, money, t),
        median ? median / maxSalary : 0,
        "blue",
        caveat?.warning || caveat?.lowerBound,
      )
    );
  }
  renderSliceNotes("exp-note", sliceNotes(caveats.exp, "exp", money, t));

  const history = dynamics.history || [];
  if (history.length > 1) {
    $("history-block").hidden = false;
    const chart = $("history-chart");
    chart.textContent = "";
    const max = Math.max(...history.map((row) => row[1] || 0), 1);
    for (const [day, count] of history) {
      chart.append(barRow(day, num(count || 0), (count || 0) / max));
    }
  }
}

// Нативный <dialog> сам держит top-layer, inert фона и Escape.
function openSlices() {
  $("slices").showModal();
}

function closeSlices() {
  $("slices").close();
  $("slices-open").focus();
}

function resetFilters() {
  state.exp.clear();
  state.roles.clear();
  state.formats.clear();
  state.salaryOnly = false;
  state.shortlistOnly = false;
  state.query = "";
  state.city = "";
  state.salaryMin = 0;
  state.salaryMax = SALARY_TOP;
  state.sort = "relevance";
  state.group = "none";
  $("salary-only").checked = false;
  $("shortlist-only").checked = false;
  $("search").value = "";
  $("city").value = "";
  $("salary-min").value = "0";
  $("salary-max").value = String(SALARY_TOP);
  $("sort").value = "relevance";
  $("group").value = "none";
  updateSalaryLabel();
  document.querySelectorAll(".chip").forEach((chip) => chip.setAttribute("aria-pressed", "false"));
  applyFilters();
  syncQuery(true, "reset");
  fitMap(true);
}

/** Подписи интерфейса, а не сырые индексы: «senior», «данные», «удалённо»
 * ищутся по тем словам, которые пользователь видит на чипах и в карточке. */
function pointTags(point) {
  return [
    state.roleNames[point.role],
    state.experienceMeta[point.exp],
    point.workplace,
    point.grade >= 0 ? state.grades[point.grade] : "",
  ].filter(Boolean);
}

/** Индекс вакансии для JS-пути. Строка та же, что уходит в wasm-движок. */
function preparePoint(point) {
  if (!point.prepared) {
    point.prepared = prepare(point, {
      title: point.name,
      company: point.company,
      city: state.cities[point.city][0],
      tags: pointTags(point),
      skills: point.skills,
    });
  }
  return point.prepared;
}

/** Строки индекса в порядке `state.points` — порядок движка и карты один. */
function engineRows() {
  return state.points.map((point) => {
    return [
      point.name,
      point.company,
      state.cities[point.city][0],
      pointTags(point),
      point.skills ?? [],
    ];
  });
}

function applyFilters() {
  const query = state.query.trim();
  // Маска для wasm-движка строится тем же проходом, что и `pool`: второй
  // фильтрации по тем же правилам не нужно.
  const mask = state.engine ? new Uint8Array(state.points.length) : null;
  const pool = [];
  state.points.forEach((point, index) => {
    if (state.exp.size && !state.exp.has(point.exp)) return;
    if (state.roles.size && !state.roles.has(point.role)) return;
    if (state.formats.size && ![...state.formats].some((word) => point.workplace.includes(word)))
      return;
    if (state.salaryOnly && !point.mid) return;
    if (!salaryMatches(point.mid, state.salaryMin, state.salaryMax)) return;
    if (state.shortlistOnly && !state.saved.has(point.id)) return;
    if (state.city && state.cities[point.city][0] !== state.city) return;
    pool.push(point);
    if (mask) mask[index] = 1;
  });

  // Поиск — часть фильтра: в список и на карту попадают только совпадения, и
  // они отсортированы по силе совпадения, а не по порядку строк в JSON.
  state.tokens = [];
  state.corrected = "";
  if (query) {
    if (state.engine && mask) {
      // Движок отвечает индексами строк в порядке `state.points`.
      const ranked = state.engine.run(query, mask);
      state.tokens = ranked.tokens;
      state.corrected = ranked.corrected ?? "";
      state.filtered = ranked.order.map((index) => state.points[index]);
    } else {
      const ranked = rank(pool.map(preparePoint), query);
      state.tokens = ranked.tokens;
      state.corrected = ranked.corrected ?? "";
      state.filtered = ranked.items;
    }
  } else {
    state.filtered = pool;
  }

  // Сортировка не спорит с поиском: «по совпадению» оставляет ранжирование
  // запроса как есть, остальные режимы явно переупорядочивают выборку.
  state.filtered = sortPoints(state.filtered, state.sort, sortContext());

  $("reset").hidden = !hasActiveFilters(state, query);
  $("clear-city").hidden = !state.city;
  // Выход из города виден там, где город выбран: иначе на телефоне панель
  // фильтров закрыта и снять `?city=` нечем.
  $("map-exit").hidden = !state.city;
  $("counter").textContent = t("counter", {
    shown: num(state.filtered.length),
    total: num(state.points.length),
    unit: plural(LANG, state.points.length, units, "unit.vacancies"),
  });
  state.listLimit = 20;
  renderList();
  refreshSuggestions();
  requestDraw();
}

/* ---------- выпадающий список поиска ---------- */

/** Префикс `id` строк: по нему `aria-activedescendant` связывает поле и строку. */
const SUGGEST_ID = "search-result";
let suggestItems = [];
let suggestActive = -1;
/**
 * Запрос, по которому список и подвал построены сейчас. Поле обновляет
 * `state.query` сразу, а пересчёт идёт под дебаунсом 90 мс — без этой отметки
 * Enter в окне дебаунса открывал вакансию из предыдущего запроса.
 */
let renderedQuery = "";

function closeSuggestions() {
  $("search-results").hidden = true;
  $("search").setAttribute("aria-expanded", "false");
  $("search").removeAttribute("aria-activedescendant");
  suggestActive = -1;
}

function openSuggestions() {
  if ($("search-results").hidden === false) return;
  $("search-results").hidden = false;
  $("search").setAttribute("aria-expanded", "true");
}

/** Подсветка активной строки: мышью и стрелками выбирается одно и то же. */
function setSuggestActive(index) {
  const rows = [...$("search-results-list").querySelectorAll(".suggest")];
  rows.forEach((row, at) => row.setAttribute("aria-selected", String(at === index)));
  suggestActive = index;
  if (index >= 0 && rows[index]) {
    $("search").setAttribute("aria-activedescendant", rows[index].id);
    rows[index].scrollIntoView({ block: "nearest" });
  } else {
    $("search").removeAttribute("aria-activedescendant");
  }
}

function suggestRow(point, index) {
  const row = document.createElement("div");
  row.className = "suggest";
  row.id = optionId(SUGGEST_ID, index);
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", "false");
  row.dataset.id = String(point.id);

  const title = document.createElement("span");
  title.className = "suggest-title";
  appendMarked(title, point.name, state.tokens);

  const sub = document.createElement("span");
  sub.className = "suggest-sub";
  appendMarked(sub, point.company || "—", state.tokens);
  sub.append(" · ");
  appendMarked(sub, placeName(state.cities[point.city][0]), state.tokens);

  const pay = document.createElement("span");
  pay.className = "suggest-pay" + (point.mid ? "" : " muted");
  pay.textContent = point.mid ? moneyIn(point.mid, point.cur) : "—";

  row.append(title, sub, pay);
  // `pointerdown` гасим: иначе фокус уходит из поля и список закрывается
  // раньше, чем срабатывает выбор.
  row.addEventListener("pointerdown", (event) => event.preventDefault());
  row.addEventListener("click", () => pickSuggestion(point));
  row.addEventListener("pointerenter", () => setSuggestActive(index));
  return row;
}

function pickSuggestion(point) {
  captureVacancyCardOpened(
    {
      id: point.id,
      name: point.name,
      company: point.company,
      city: state.cities[point.city]?.[0],
      role: state.roleNames[point.role],
      workplace: point.workplace,
    },
    "suggest",
  );
  closeSuggestions();
  select(point, true);
  // Поле остаётся в фокусе: после выбора обычно продолжают уточнять запрос.
  $("search").focus();
}

/**
 * Список и подвал должны описывать тот запрос, который стоит в поле. Поле
 * обновляет `state.query` сразу, а пересчёт идёт под дебаунсом 90 мс: Enter в
 * этом окне открывал вакансию из предыдущего запроса, а стрелка ходила по
 * старым строкам. Перед действием доводим список до текущего текста.
 */
function syncSuggestions() {
  if (renderedQuery === state.query.trim()) return;
  applyFilters();
}

/**
 * Пересобирает список совпадений. Открывает его только там, где поиск идёт
 * прямо сейчас, — фокус в поле. Клик по чипу не должен раскрывать список,
 * который читатель закрыл.
 */
function refreshSuggestions() {
  const box = $("search-results");
  const query = state.query.trim();
  // Пересчёт по тому же запросу (например, догрузился wasm-движок) не должен
  // сбивать строку, по которой читатель ходит стрелками.
  const keepActive = renderedQuery === query && !box.hidden ? suggestActive : -1;
  renderedQuery = query;
  suggestActive = -1;
  // Чистим строки и подвал по отдельности: `textContent` контейнера снёс бы и
  // сам `listbox`, в который ниже кладутся варианты.
  const list = $("search-results-list");
  list.textContent = "";
  box.querySelectorAll(".suggest-foot, .suggest-empty").forEach((node) => node.remove());
  suggestItems = [];
  $("search").removeAttribute("aria-activedescendant");
  if (!query) {
    $("search-live").textContent = "";
    closeSuggestions();
    return;
  }

  const { shown, more } = suggestions(state.filtered);
  suggestItems = shown;
  const announce = [];
  if (!shown.length) {
    const empty = document.createElement("p");
    empty.className = "suggest-empty";
    empty.textContent = state.corrected
      ? t("search.emptyCorrected", { query: state.corrected })
      : t("search.empty");
    box.append(empty);
    announce.push(empty.textContent);
  } else {
    shown.forEach((point, index) => list.append(suggestRow(point, index)));
    const foot = document.createElement("div");
    foot.className = "suggest-foot";
    const left = document.createElement("span");
    // Подсказка о запросе и остаток живут в одной строке: «правили запрос» и
    // «сколько ещё» — разные ответы на разные вопросы, и оба нужны сразу.
    const parts = [];
    if (state.corrected) parts.push(t("search.corrected", { query: state.corrected }));
    else parts.push(t("search.found", { count: num(state.filtered.length) }));
    if (more > 0) parts.push(t("search.more", { count: num(more) }));
    left.textContent = parts.join(" · ");
    announce.push(left.textContent);
    const right = document.createElement("span");
    right.className = "suggest-keys";
    const up = document.createElement("kbd");
    up.textContent = "↑";
    const down = document.createElement("kbd");
    down.textContent = "↓";
    const enter = document.createElement("kbd");
    enter.textContent = "↵";
    right.append(up, down, t("search.keyChoose"), enter, t("search.keyOpen"));
    foot.append(left, right);
    box.append(foot);
  }

  $("search-live").textContent = announce.join(". ");
  if (document.activeElement === $("search")) {
    openSuggestions();
    // Активная строка пережила пересчёт — вернуть подсветку на неё же.
    if (keepActive >= 0 && suggestItems.length) {
      setSuggestActive(Math.min(keepActive, suggestItems.length - 1));
    }
  } else closeSuggestions();
}

/* Совпадение подсвечивается узлами текста, а не HTML: наружу из
 * `highlightRanges` уходят только числовые смещения. */
function appendMarked(element, text, tokens) {
  if (!tokens.length) {
    element.textContent = text;
    return;
  }
  let cursor = 0;
  for (const [start, end] of highlightRanges(text, tokens)) {
    if (start > cursor) element.append(text.slice(cursor, start));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(start, end);
    element.append(mark);
    cursor = end;
  }
  if (cursor < text.length) element.append(text.slice(cursor));
}

function sortContext() {
  return {
    cityName: (index) => state.cities[index]?.[0] ?? "",
    roles: state.roleNames,
    experience: state.experienceMeta,
    saved: state.saved,
  };
}

function vacancyCard(point) {
  const card = document.createElement("button");
  card.type = "button";
  card.className = "card";
  card.dataset.id = String(point.id);
  card.setAttribute("aria-current", String(state.selected === point));
  card.addEventListener("click", () => {
    // Карточка — второй вход в ту же вакансию, что и маркер; `source`
    // разделяет «нашли в списке» и «ткнули в точку».
    captureVacancyCardOpened(
      {
        id: point.id,
        name: point.name,
        company: point.company,
        city: state.cities[point.city]?.[0],
        role: state.roleNames[point.role],
        workplace: point.workplace,
      },
      "list",
    );
    select(point, true);
  });
  card.addEventListener("pointerenter", () => setCardHover(point));
  card.addEventListener("pointerleave", () => clearCardHover(point));
  // Фокус с клавиатуры подсвечивает так же, как курсор: список листают
  // стрелками, и связь с картой не должна пропадать без мыши.
  card.addEventListener("focus", () => setCardHover(point));
  card.addEventListener("blur", () => clearCardHover(point));

  const title = document.createElement("span");
  title.className = "card-title";
  appendMarked(title, point.name, state.tokens);

  const sub = document.createElement("span");
  sub.className = "card-sub";
  appendMarked(sub, point.company || "—", state.tokens);
  sub.append(" · ");
  appendMarked(sub, placeName(state.cities[point.city][0]), state.tokens);
  if (state.saved.has(point.id)) sub.append(t("card.saved"));
  if (contactCompanies.has(point.company)) {
    const hr = document.createElement("span");
    hr.className = "card-hr";
    hr.textContent = "HR";
    hr.title = t("card.hrTitle");
    sub.append(" ", hr);
  }

  const pay = document.createElement("span");
  pay.className = "card-pay" + (point.mid ? "" : " muted");
  pay.textContent = point.mid ? moneyIn(point.mid, point.cur) : "—";

  card.append(title, sub, pay);
  return card;
}

function groupHeader(group) {
  const head = document.createElement("h3");
  head.className = "list-group";
  const name = document.createElement("span");
  name.textContent = group.label;
  const meta = document.createElement("span");
  meta.className = "count";
  meta.textContent = group.median
    ? `${num(group.items.length)} · ${money(group.median)}`
    : num(group.items.length);
  head.append(name, meta);
  return head;
}

function renderList() {
  const list = $("list");
  // Пересборка списка иначе выбрасывает клавиатурный фокус из карточки.
  const keep = list.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  list.textContent = "";
  // Поиск иногда правит сам запрос (опечатка, синоним, раскладка) — об этом
  // надо сказать: иначе список молча отвечает не на то, что набрано.
  if (state.corrected) {
    const note = document.createElement("p");
    note.className = "empty";
    note.textContent = t("list.corrected", { query: state.corrected });
    list.append(note);
  }
  const groups = groupPoints(state.filtered, state.group, sortContext());
  const fragment = document.createDocumentFragment();
  // Лимит «Показать ещё» считается на группу: общий лимит съел бы первые
  // группы целиком, а до остальных дело не дошло бы.
  let truncated = false;

  for (const group of groups) {
    const slice = group.items.slice(0, state.listLimit);
    if (!slice.length) continue;
    if (slice.length < group.items.length) truncated = true;
    if (group.label) fragment.append(groupHeader(group));
    for (const point of slice) fragment.append(vacancyCard(point));
  }
  list.append(fragment);

  if (!state.filtered.length) {
    const empty = document.createElement("p");
    empty.className = "empty";
    empty.textContent = state.query.trim() ? t("list.emptySearch") : t("list.emptyFiltered");
    // У пустого состояния должен быть шаг дальше; на мобиле панель с
    // собственным «Сбросить» закрыта, поэтому кнопка нужна здесь.
    if (hasActiveFilters(state, state.query.trim())) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "text-button";
      clear.textContent = t("list.reset");
      clear.addEventListener("click", resetFilters);
      empty.append(" ", clear);
    }
    list.append(empty);
  }

  if (keep) list.querySelector(`[data-id="${keep}"]`)?.focus();
  $("result-count").textContent = num(state.filtered.length);
  if (!state.filtered.length) $("result-count").textContent = "0";
  $("more").hidden = !truncated;
}

/* ---------- подсказка на карте и связка со списком ---------- */

// Жест вращения идёт без подсказки: иначе она «прилипает» к пальцу.
let isPanning = false;
let hoverKey = "";
let hotCard = null;

/** Вращение началось/кончилось: подсказка и курсор не висят на летящем шаре. */
function setPanning(on) {
  isPanning = on;
  if (on) hideTip();
}

function markerKey(marker) {
  if (!marker) return "";
  if (marker.type === "point") return `p:${marker.point.id}`;
  if (marker.type === "city") return `c:${marker.city.name}`;
  return `k:${Math.round(marker.x)}:${Math.round(marker.y)}`;
}

function markCard(id) {
  if (hotCard) hotCard.classList.remove("is-map-hover");
  hotCard = null;
  if (id == null) return;
  hotCard = $("list").querySelector(`[data-id="${id}"]`);
  hotCard?.classList.add("is-map-hover");
}

function tipPay(point) {
  return point.from || point.to || point.mid ? salarySpan(point, LANG) : t("money.missing");
}

function fillTip(title, meta, pay) {
  $("tip-title").textContent = title;
  $("tip-meta").textContent = meta;
  const payNode = $("tip-pay");
  payNode.textContent = pay;
  payNode.hidden = !pay;
}

function placeTip(px, py) {
  const tip = $("map-tip");
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  // Открытая панель выбора занимает правый (широкий кадр) или нижний
  // (телефон) край `.map-area`. Подсказка обязана остаться в свободной части:
  // иначе она ныряла под панель и читалась обрезанной («Аналитик да…»).
  let limitRight = width - 8;
  let limitBottom = height - 8;
  const area = $("map-area");
  const detail = $("detail");
  if (area.classList.contains("has-panel") && detail) {
    const areaRect = area.getBoundingClientRect();
    const panel = detail.getBoundingClientRect();
    if (panel.width && panel.height) {
      const panelLeft = panel.left - areaRect.left;
      const panelTop = panel.top - areaRect.top;
      if (panelLeft > width * 0.35) limitRight = Math.min(limitRight, panelLeft - 8);
      else if (panelTop > height * 0.35) limitBottom = Math.min(limitBottom, panelTop - 8);
    }
  }
  let left = px + 16;
  let top = py + 16;
  // У края свободной части подсказка переезжает на другую сторону курсора,
  // а не обрезается панелью или вьюпортом.
  if (left + box.width > limitRight) left = px - box.width - 16;
  if (top + box.height > limitBottom) top = py - box.height - 16;
  tip.style.left = `${Math.round(Math.max(8, Math.min(left, limitRight - box.width)))}px`;
  tip.style.top = `${Math.round(Math.max(8, Math.min(top, limitBottom - box.height)))}px`;
}

function showTip(marker, px, py) {
  if (marker.type === "point") {
    const point = marker.point;
    fillTip(
      point.name,
      `${point.company || "—"} · ${placeName(state.cities[point.city][0])}`,
      tipPay(point),
    );
  } else if (marker.type === "city") {
    fillTip(
      placeName(marker.city.name),
      vacancies(marker.city.count),
      medianNote(marker.city.median),
    );
  } else {
    const points = marker.points || [];
    const mids = points
      .map((item) => item.mid)
      .filter(Boolean)
      .sort((a, b) => a - b);
    const median = mids.length ? mids[Math.floor(mids.length / 2)] : null;
    const city = points.length ? placeName(state.cities[points[0].city][0]) : "";
    fillTip(
      vacancies(points.length),
      t("tip.clickToZoom", { place: city }),
      median == null ? "" : medianNote(median),
    );
  }
  placeTip(px, py);
}

function showPointTip(point) {
  if (depthOf(point.lng, point.lat) <= 0.01) {
    hideTip();
    return;
  }
  fillTip(
    point.name,
    `${point.company || "—"} · ${placeName(state.cities[point.city][0])}`,
    tipPay(point),
  );
  const [x, y] = screenOf(point.lng, point.lat);
  placeTip(x, y);
}

function hideTip() {
  $("map-tip").hidden = true;
}

function applyHover(marker, px, py) {
  const key = markerKey(marker);
  if (key !== hoverKey) {
    hoverKey = key;
    state.hover = marker;
    // Курсор: `.map-svg` держит `grab`, марка получает `pointer` inline —
    // CSS не трогаем, потому что он общий для трёх тем.
    mapEl.style.cursor = marker ? "pointer" : "";
    requestDraw();
    markCard(marker?.type === "point" ? marker.point.id : state.cardHover?.id ?? null);
  }
  if (isPanning) return;
  if (marker) showTip(marker, px, py);
  else if (state.cardHover) showPointTip(state.cardHover);
  else hideTip();
}

/* Наведение на карточку списка подсвечивает точку на карте: список и карта —
 * два вида одного множества, и курсор должен это показывать. */
function setCardHover(point) {
  if (state.cardHover === point) return;
  state.cardHover = point;
  requestDraw();
  markCard(point.id);
  if (!state.hover) showPointTip(point);
}

function clearCardHover(point) {
  if (state.cardHover !== point) return;
  state.cardHover = null;
  requestDraw();
  markCard(state.hover?.type === "point" ? state.hover.point.id : null);
  if (state.hover) showTip(state.hover, state.hover.x, state.hover.y);
  else hideTip();
}

/* ---------- отрисовка ---------- */

/* Один rAF-поток на всё: перелёт, инерция и обычные обновления. Кадр
 * рисуется только когда есть изменения; при простое цикл спит. */
function requestDraw() {
  if (rafId) return;
  rafId = requestAnimationFrame(frameStep);
}

function frameStep(now) {
  rafId = 0;
  let keep = false;
  if (fly) {
    const t = Math.min(1, (now - fly.start) / Math.max(1, fly.duration));
    const e = easeInOutCubic(t);
    globe.lon = normalizeLon(fly.from.lon + lonDelta(fly.from.lon, fly.to.lon) * e);
    globe.lat = clampLat(fly.from.lat + (fly.to.lat - fly.from.lat) * e);
    globe.zoom = fly.from.zoom * (fly.to.zoom / fly.from.zoom) ** e;
    if (t < 1) keep = true;
    else {
      const finished = fly;
      fly = null;
      globe.lon = finished.to.lon;
      globe.lat = finished.to.lat;
      globe.zoom = finished.to.zoom;
      syncView();
      draw();
      finished.done?.();
      if (fly || inertia.active) requestDraw();
      return;
    }
  } else if (inertia.active) {
    globe.lon = normalizeLon(globe.lon + inertia.lon);
    globe.lat = clampLat(globe.lat + inertia.lat);
    inertia.lon *= 0.94;
    inertia.lat *= 0.94;
    if (Math.abs(inertia.lon) < 0.002 && Math.abs(inertia.lat) < 0.002) {
      inertia.active = false;
      inertia.lon = 0;
      inertia.lat = 0;
    } else keep = true;
  }
  syncView();
  draw();
  if (keep) requestDraw();
}

/* Размер кадра: ШИРИНА/ВЫСОТА холста и DPR буфера. Сфера центрируется в
 * кадре, поэтому при resize достаточно пересчитать `view` и буфер canvas. */
function resize() {
  const rect = $("map-area").getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  width = rect.width;
  height = rect.height;
  dpr = Math.min(window.devicePixelRatio || 1, width < 720 ? 1.5 : 2);
  if (globeEl) {
    const bufferWidth = Math.max(1, Math.round(width * dpr));
    const bufferHeight = Math.max(1, Math.round(height * dpr));
    if (globeEl.width !== bufferWidth) globeEl.width = bufferWidth;
    if (globeEl.height !== bufferHeight) globeEl.height = bufferHeight;
  }
  if (state.meta && !view) fitMap(false);
  else syncView();
  requestDraw();
}

/* Сверка снимка: пересчитываем точки и медианы по всем вакансиям и сверяем
 * с полем `cities` из `vacancies.json` — город за городом. Считаем без
 * фильтра: `cities` описывает снимок целиком, а фильтр — это вид, не данные.
 * Норма та же, что у `data/build_web.py:median`: медиана только по рублям и
 * только там, где вилку назвали хотя бы три раза.
 *
 * Расхождение роняет `boot()` в `catch` — там ставится `data-error`, и гейт
 * краснеет до `data-rendered`. Мутация одного числа в снимке обязана это
 * включать: иначе «сверка чисел» — обещание, а не механизм. */
function snapshotProblems(rows, cities) {
  const buckets = new Map();
  for (const row of rows) {
    let bucket = buckets.get(row[2]);
    if (!bucket) {
      bucket = { count: 0, salaries: [] };
      buckets.set(row[2], bucket);
    }
    bucket.count += 1;
    if (row[8] && row[15] === "RUR") bucket.salaries.push(row[8]);
  }
  const problems = [];
  // Обратное направление тоже проверяем: вакансия с индексом вне `cities`
  // иначе осела бы в бакете, которого никто не читает, и страница упала бы
  // позже — на `data.cities[point.city][0]`.
  for (const index of buckets.keys()) {
    if (!cities[index]) problems.push(`вакансия ссылается на город ${index}, которого нет в снимке`);
  }
  cities.forEach((city, index) => {
    const bucket = buckets.get(index) ?? { count: 0, salaries: [] };
    if (bucket.count !== city[3]) {
      problems.push(`${city[0]}: точек ${bucket.count}, в снимке ${city[3]}`);
    }
    const median = salaryStats(bucket.salaries)?.median ?? null;
    if (city[4] == null) {
      if (median !== null) problems.push(`${city[0]}: медиана ${median}, в снимке её нет`);
    } else if (median === null || Math.abs(median - city[4]) >= 1) {
      problems.push(`${city[0]}: медиана ${median}, в снимке ${city[4]}`);
    }
  });
  return problems;
}

/**
 * Другие источники → тот же компактный формат, что `vacancies.json`.
 *
 * Города источников добавляются к городам снимка (по имени), счётчик города
 * растёт на их число; медиана не меняется — вилки у источников нет, и пустой
 * `mid` в медиану не попадает. Опыт у источников — «не указан» (индекс после
 * четырёх значений hh), грейд — -1, вилка — null.
 */
function mergeExternalSnapshot(data, items) {
  const cities = data.cities.map((row) => row.slice());
  const byName = new Map(cities.map((row, index) => [String(row[0]), index]));
  const vacancies = data.vacancies.slice();
  const expIndex = data.experience.length;
  for (const raw of items) {
    const [id, name, company, cityName, lat, lng, workplace, url, published, role, source] = raw;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    let city = byName.get(cityName);
    if (city === undefined) {
      city = cities.length;
      cities.push([cityName, lat, lng, 0, null, 0]);
      byName.set(cityName, city);
    }
    cities[city][3] += 1;
    const roleIndex = data.roles.indexOf(role);
    vacancies.push([
      id,
      name,
      city,
      lat,
      lng,
      company,
      null,
      null,
      null,
      -1,
      workplace || "не указан",
      url,
      published || "",
      roleIndex >= 0 ? roleIndex : data.roles.length - 1,
      expIndex,
      "",
      source || "",
    ]);
  }
  return { ...data, cities, vacancies };
}

function aggregateCities() {
  const buckets = new Map();
  for (const point of state.filtered) {
    let bucket = buckets.get(point.city);
    if (!bucket) {
      bucket = { index: point.city, count: 0, salaries: [] };
      buckets.set(point.city, bucket);
    }
    bucket.count += 1;
    if (point.mid && point.cur === "RUR") bucket.salaries.push(point.mid);
  }
  return [...buckets.values()]
    .map((bucket) => {
      const city = state.cities[bucket.index];
      // Та же норма, что в `aggregates.salaryStats`: порог трёх и медиана по
      // рублям. Фолбэка на медиану всего снимка здесь нет намеренно: под
      // фильтром «senior» общая медиана города врёт про его же вилку.
      // Без фильтров результат совпадает с полем `city[4]` (10 городов из 81).
      const median = salaryStats(bucket.salaries)?.median ?? null;
      const point = view
        ? view.project(Number(city[2]), Number(city[1]))
        : { x: 0, y: 0, depth: -1 };
      return {
        index: bucket.index,
        name: city[0],
        lat: city[1],
        lng: city[2],
        count: bucket.count,
        median,
        medianAll: city[4],
        screen: { x: point.x, y: point.y },
        depth: point.depth,
        visible: point.depth > 0.02,
      };
    })
    .sort((a, b) => a.count - b.count);
}

/** Города в порядке «крупный вперёд» — для подписей, колец и клавиатуры.
 *  Задняя полусфера глобуса в обход не попадает: там нечего подписывать. */
function cityOrder(cities = aggregateCities()) {
  return cities
    .filter((city) => city.visible !== false)
    .sort((a, b) => b.count - a.count || placeName(a.name).localeCompare(placeName(b.name), LANG));
}

/** Названные города: у них кольцо, подпись и запись в легенде. */
function namedCities(cities) {
  return cityOrder(cities).slice(0, labelLimit(width));
}

function isHotPoint(point) {
  return (
    (state.hover?.type === "point" && state.hover.point === point) ||
    state.cardHover === point
  );
}

function isHotCity(city) {
  if (state.hover?.type === "city" && state.hover.city.name === city.name) return true;
  return Boolean(state.cardHover && state.cardHover.city === city.index);
}

/* ---------- марки: гексагоны ---------- */

/** Шестиугольник шириной `2r`: вершины сверху и снизу. */
function hexPath(cx, cy, r) {
  const vertices = [];
  for (let k = 0; k < 6; k += 1) {
    const angle = ((90 + 60 * k) * Math.PI) / 180;
    vertices.push(
      `${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`
    );
  }
  return `M${vertices.join("L")}Z`;
}

/** `0.18 … 0.68` по `log1p(n)`: плотная ячейка темнее, но сушу не закрашивает. */
function hexAlpha(n, peak) {
  return 0.18 + 0.5 * (Math.log1p(n) / Math.log1p(peak));
}

/** Сетка плотности в экранных координатах: ячейка 28 px, на узком кадре 24. */
function drawHex(bins) {
  const cell = width <= NARROW_WIDTH ? HEX_SIDE_NARROW : HEX_SIDE;
  const cellRadius = cell / Math.sqrt(3);
  const peak = bins.reduce((max, bin) => Math.max(max, bin.n), 1);

  join(
    scene.hex,
    "path.hex",
    bins,
    (bin) => `${bin.x.toFixed(1)},${bin.y.toFixed(1)}`,
    () => {
      const node = svgEl("path");
      node.setAttribute("class", "hex");
      return node;
    },
    (node, bin) => {
      attr(node, "d", hexPath(bin.x, bin.y, cellRadius * 1.01));
      attr(node, "fill", "var(--data-cool)");
      attr(node, "fill-opacity", hexAlpha(bin.n, peak).toFixed(3));
    }
  );

  return peak;
}

/* ---------- марки: города ---------- */

function cityTitle(city) {
  return t("city.title", {
    place: placeName(city.name),
    count: vacancies(city.count),
    note: medianNote(city.median),
  });
}

/* Плотность: кольцо и подпись — только у названных городов, тихая точка — у
 * остальных (иначе карта врала бы, что в России двенадцать городов), пунктир —
 * у города, который упёрся в предел радиуса. */
function drawCityDensity(cities, named) {
  const group = scene.density;
  const namedSet = new Set(named.map((city) => city.name));

  join(
    group,
    "circle.spill",
    named.filter((city) => isOverflow(city.count)),
    (city) => city.name,
    () => {
      const node = svgEl("circle");
      node.setAttribute("class", "spill");
      return node;
    },
    (node, city) => {
      attr(node, "cx", city.screen.x);
      attr(node, "cy", city.screen.y);
      attr(node, "r", radius(city.count) + 4.5);
    }
  );

  join(
    group,
    "circle.quiet-dot",
    cities.filter((city) => !namedSet.has(city.name)),
    (city) => city.name,
    () => {
      const node = svgEl("circle");
      node.setAttribute("class", "quiet-dot");
      node.setAttribute("r", "2.6");
      node.addEventListener("pointerenter", (event) => hoverCity(event, datum(node)));
      node.addEventListener("pointermove", (event) => moveTip(event));
      node.addEventListener("pointerleave", () => applyHover(null, 0, 0));
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        chooseCity(datum(node).name, true);
      });
      node.appendChild(svgEl("title"));
      return node;
    },
    (node, city) => {
      attr(node, "cx", city.screen.x);
      attr(node, "cy", city.screen.y);
      // Город без кольца тоже подсвечивается, когда его вакансия в фокусе
      // списка: иначе связка «карточка → карта» молчала бы у 69 городов из 81.
      style(node, "stroke", isHotCity(city) ? "var(--data-warm)" : null);
      style(node, "stroke-width", isHotCity(city) ? 2 : null);
      text(node.querySelector("title"), cityTitle(city));
    }
  );

  join(
    group,
    "g.city",
    named,
    (city) => city.name,
    () => {
      const node = svgEl("g");
      node.setAttribute("class", "city");
      node.addEventListener("pointerenter", (event) => hoverCity(event, datum(node)));
      node.addEventListener("pointermove", (event) => moveTip(event));
      node.addEventListener("pointerleave", () => applyHover(null, 0, 0));
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        chooseCity(datum(node).name, true);
      });
      const ring = svgEl("circle");
      ring.setAttribute("class", "ring");
      node.appendChild(ring);
      // Прозрачная мишень: по кольцу толщиной 1.2 px мышью не попасть.
      const target = svgEl("circle");
      target.setAttribute("class", "city-target");
      target.setAttribute("fill", "transparent");
      node.appendChild(target);
      node.appendChild(svgEl("title"));
      return node;
    },
    (node, city) => {
      attr(node, "transform", `translate(${city.screen.x},${city.screen.y})`);
      attr(node, "data-city", city.name);
      // Подсветка из списка и с курсора — inline-стилем: `stroke` в CSS
      // принадлежит `.ring`, атрибут его не перебьёт.
      const hot = isHotCity(city);
      const ring = node.querySelector("circle.ring");
      attr(ring, "r", radius(city.count));
      style(ring, "stroke", hot ? "var(--data-warm)" : null);
      style(ring, "stroke-width", hot ? 2 : null);
      attr(node.querySelector("circle.city-target"), "r", Math.max(radius(city.count) + 4, 9));
      text(node.querySelector("title"), cityTitle(city));
    }
  );
}

/* Вилка: размер кружка одинаковый — карта меряет только деньги. Полый кружок
 * (`salaryColor` вернул пустую строку) — «медианы нет», а не «дёшево». */
function salaryStops(): readonly [string, string, string] {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) =>
    css.getPropertyValue(name).trim() || fallback;
  return [
    read("--data-cool", SALARY_COLORS[0]),
    read("--map-ramp-mid", SALARY_COLORS[1]),
    read("--data-warm", SALARY_COLORS[2]),
  ];
}

function drawCitySalary(cities) {
  // Ступени шкалы — из токенов текущей темы: на светлом фоне тёмно-бирюзовый и
  // янтарный стоят в `tokens.css` (контраст 3:1+), а хардкод давал 1.47:1.
  // Тему меняет `theme.ts`, `draw()` вызывается заново по MutationObserver.
  const stops = salaryStops();
  join(
    scene.salary,
    "g.city",
    cities,
    (city) => city.name,
    () => {
      const node = svgEl("g");
      node.setAttribute("class", "city");
      node.addEventListener("pointerenter", (event) => hoverCity(event, datum(node)));
      node.addEventListener("pointermove", (event) => moveTip(event));
      node.addEventListener("pointerleave", () => applyHover(null, 0, 0));
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        chooseCity(datum(node).name, true);
      });
      const dot = svgEl("circle");
      dot.setAttribute("class", "dot");
      node.appendChild(dot);
      const target = svgEl("circle");
      target.setAttribute("class", "city-target");
      target.setAttribute("fill", "transparent");
      node.appendChild(target);
      node.appendChild(svgEl("title"));
      return node;
    },
    (node, city) => {
      attr(node, "transform", `translate(${city.screen.x},${city.screen.y})`);
      attr(node, "data-city", city.name);
      const fill = salaryColor(city.median, stops);
      const hot = isHotCity(city);
      const dot = node.querySelector("circle.dot");
      cls(dot, "quiet-dot", !fill);
      style(dot, "fill", fill || "none");
      attr(dot, "r", SALARY_DOT_RADIUS);
      attr(dot, "stroke", hot ? "var(--data-warm)" : fill ? "var(--map-stroke)" : "var(--map-border)");
      attr(dot, "stroke-width", hot ? 2.5 : null);
      attr(node.querySelector("circle.city-target"), "r", SALARY_DOT_RADIUS + 4);
      text(
        node.querySelector("title"),
        t("city.salaryTitle", { place: placeName(city.name), note: medianNote(city.median) })
      );
    }
  );
}

/* ---------- марки: вакансии и кластеры ---------- */

/** Точки вакансий — только на городском зуме; выше — дословно те же правила. */
function drawVacancies(showCities) {
  style(scene.points, "display", showCities ? "none" : null);
  if (showCities) {
    scene.points.replaceChildren();
    return;
  }

  /* Раскладка марок живёт в `map-render.ts`: она не знает ни про DOM, ни про
   * масштаб. Здесь только перевод «ключ → вакансия» и обратно, чтобы марка
   * осталась кликабельной. Две марки не касаются друг друга ни на каком зуме —
   * поэтому сетки 34 px и переключателя `POINT_ZOOM` больше нет: на городском
   * кадре Москвы они давали 14 761 касание. */
  const byKey = new Map();
  const candidates = [];
  const visible = (x, y) => x >= -10 && y >= -10 && x <= width + 10 && y <= height + 10;

  for (const point of state.filtered) {
    // Выбранная вакансия рисуется ниже отдельной маркой: она — ответ на клик,
    // и раскладка обязана оставить ей место, а не влить в кружок.
    if (point === state.selected) continue;
    if (!view) continue;
    const projected = view.project(point.lng, point.lat);
    if (projected.depth <= 0.02) continue;
    const x = projected.x;
    const y = projected.y;
    if (!visible(x, y)) continue;
    const key = `p:${point.id}`;
    candidates.push({ key, x, y });
    byKey.set(key, point);
  }

  const obstacles = [];
  const selectedProjected =
    state.selected && view ? view.project(state.selected.lng, state.selected.lat) : null;
  if (selectedProjected && selectedProjected.depth > 0.02) {
    obstacles.push({ x: selectedProjected.x, y: selectedProjected.y, r: 7 });
  }

  const markers = layoutMarkers(candidates, { obstacles }).map((group) => {
    const points = group.keys.map((key) => byKey.get(key));
    if (points.length === 1) {
      return { key: group.key, x: group.x, y: group.y, r: group.r, point: points[0] };
    }
    return {
      key: `k:${group.key}`,
      x: group.x,
      y: group.y,
      r: group.r,
      points,
      cluster: true,
    };
  });

  // Выбранная вакансия рисуется последней и поверх кластера: она — ответ на клик.
  if (state.selected && selectedProjected && selectedProjected.depth > 0.02) {
    const point = state.selected;
    markers.push({
      key: `s:${point.id}`,
      x: selectedProjected.x,
      y: selectedProjected.y,
      r: 7,
      point,
      active: true,
    });
  }

  join(
    scene.points,
    "g.vac",
    markers,
    (marker) => marker.key,
    () => {
      const node = svgEl("g");
      node.setAttribute("class", "vac");
      node.addEventListener("pointerenter", (event) => hoverMarker(event, datum(node)));
      node.addEventListener("pointermove", (event) => moveTip(event));
      node.addEventListener("pointerleave", () => applyHover(null, 0, 0));
      node.addEventListener("click", (event) => {
        event.stopPropagation();
        const marker = datum(node);
        if (event.detail > 1) return;
        if (marker.cluster) zoomAt(2.2, marker.x, marker.y);
        else activatePoint(marker.point);
      });
      const dot = svgEl("circle");
      dot.setAttribute("class", "dot");
      node.appendChild(dot);
      const count = svgEl("text");
      count.setAttribute("class", "vac-count");
      node.appendChild(count);
      node.appendChild(svgEl("title"));
      return node;
    },
    (node, marker) => {
      attr(node, "transform", `translate(${marker.x},${marker.y})`);
      const hot = marker.point ? isHotPoint(marker.point) : (marker.points ?? []).some(isHotPoint);
      const dot = node.querySelector("circle.dot");
      attr(dot, "r", marker.r);
      attr(
        dot,
        "fill",
        marker.cluster
          ? "var(--data-mid)"
          : marker.active
            ? "var(--map-label)"
            : marker.point.mid
              ? "var(--data-warm)"
              : "var(--data-cool)"
      );
      attr(dot, "fill-opacity", marker.cluster ? 0.9 : 1);
      const linked =
        !marker.active &&
        Boolean(marker.point && state.linkLayer?.highlighted.has(marker.point.id));
      attr(dot, "stroke", marker.active || hot || linked ? "var(--data-warm)" : "var(--map-stroke)");
      attr(dot, "stroke-width", marker.active || hot || linked ? 2.5 : 1.4);

      const count = node.querySelector("text.vac-count");
      style(count, "display", marker.cluster ? null : "none");
      attr(count, "text-anchor", "middle");
      attr(count, "dominant-baseline", "middle");
      attr(count, "font-size", 11);
      attr(count, "font-weight", 600);
      attr(count, "fill", "var(--map-label)");
      text(count, marker.cluster ? num(marker.points.length) : "");
      text(
        node.querySelector("title"),
        marker.cluster
          ? t("tip.clickToZoom", { place: vacancies(marker.points.length) })
          : `${marker.point.name} · ${marker.point.company || "—"}`
      );
    }
  );
}

/** Клик по вакансии: карточка и аналитика — тот же вход, что из списка. */
function activatePoint(point) {
  captureVacancyCardOpened(
    {
      id: point.id,
      name: point.name,
      company: point.company,
      city: state.cities[point.city]?.[0],
      role: state.roleNames[point.role],
      workplace: point.workplace,
    },
    "marker"
  );
  select(point, false);
}

/** Курсор над городом: подсказка и подсветка кольца из списка. */
function hoverCity(event, city) {
  const point = localPoint(event);
  applyHover({ type: "city", city, x: point.x, y: point.y }, point.x, point.y);
}

/** Курсор над вакансией или кластером. */
function hoverMarker(event, marker) {
  const point = localPoint(event);
  const payload = marker.cluster
    ? { type: "cluster", points: marker.points, x: marker.x, y: marker.y }
    : { type: "point", point: marker.point, x: marker.x, y: marker.y };
  applyHover(payload, point.x, point.y);
}

/** Подсказка едет за курсором, пока он над маркой. */
function moveTip(event) {
  if (!state.hover) return;
  const point = localPoint(event);
  state.hover.x = point.x;
  state.hover.y = point.y;
  placeTip(point.x, point.y);
}

/* ---------- кольца километров на городском зуме ---------- */

/** Пикселей в километре на широте `lat`: 0.0089932° меридиана — это 1 км. */
function pixelsPerKm(lat, lng) {
  const [x0, y0] = screenOf(lng, lat);
  const [x1, y1] = screenOf(lng, lat + 0.0089932);
  return Math.hypot(x1 - x0, y1 - y0);
}

function drawDistanceRings(showCities) {
  const group = scene.rings;
  const index = state.city ? state.cities.findIndex((city) => city[0] === state.city) : -1;
  const points =
    showCities || index < 0 ? [] : state.filtered.filter((point) => point.city === index);
  if (!points.length) {
    group.replaceChildren();
    return;
  }

  // Центр колец — центр города из справочника, а не среднее координат
  // вакансий: правило геокодинга доверяет адресу в пределах 1,5°, и центроид
  // мог уехать на десятки километров — тогда «5 км» на подписи врали бы.
  const lat = state.cities[index][1];
  const lng = state.cities[index][2];
  if (depthOf(lng, lat) <= 0.02) {
    group.replaceChildren();
    return;
  }
  const [cx, cy] = screenOf(lng, lat);
  const perKm = pixelsPerKm(lat, lng);

  const rings = [5, 15]
    .map((km) => ({ km, r: km * perKm }))
    .filter((ring) => ring.r >= 24 && ring.r <= Math.max(width, height));

  join(
    group,
    "g.ring-km",
    rings,
    (ring) => String(ring.km),
    () => {
      const node = svgEl("g");
      node.setAttribute("class", "ring-km");
      const circle = svgEl("circle");
      circle.setAttribute("class", "ring");
      style(circle, "stroke-dasharray", "4 6");
      node.appendChild(circle);
      const label = svgEl("text");
      label.setAttribute("class", "city-label");
      label.setAttribute("text-anchor", "middle");
      node.appendChild(label);
      return node;
    },
    (node, ring) => {
      const circle = node.querySelector("circle.ring");
      attr(circle, "cx", cx);
      attr(circle, "cy", cy);
      attr(circle, "r", ring.r);
      const label = node.querySelector("text.city-label");
      attr(label, "x", cx);
      attr(label, "y", cy - ring.r - 3);
      attr(label, "font-size", 10);
      attr(label, "font-weight", 500);
      text(label, t("ring.km", { km: ring.km }));
    }
  );
}

/* ---------- подписи ---------- */

function drawLabels(cities, showCities) {
  if (!showCities) {
    scene.labels.replaceChildren();
    return;
  }
  const layer = mapEl.dataset.layer === "salary" ? "salary" : "density";
  const placed = layoutLabels(
    cities.map((city) => ({
      name: city.name,
      x: city.screen.x,
      y: city.screen.y,
      count: city.count,
      median: city.median,
    })),
    { width, height, mode: layer, limit: labelLimit(width), lang: LANG }
  );

  join(
    scene.labels,
    "text.city-label",
    placed,
    (label) => label.name,
    () => {
      const node = svgEl("text");
      node.setAttribute("class", "city-label");
      node.setAttribute("dominant-baseline", "middle");
      node.setAttribute(
        "font-family",
        'Menlo, ui-monospace, SFMono-Regular, Monaco, Consolas, "Liberation Mono", "Helvetica Neue", Arial, monospace',
      );
      return node;
    },
    (node, label) => {
      attr(node, "x", label.x);
      attr(node, "y", label.y);
      attr(node, "text-anchor", label.anchor);
      attr(node, "font-size", 11);
      attr(node, "font-weight", label.weight);
      text(node, label.text);
    }
  );
}

/* ---------- фокус клавиатуры ---------- */

function clearFocus() {
  focusIndex = -1;
  const ring = scene?.focus.querySelector("circle");
  attr(ring, "r", 0);
  attr(ring, "cx", -20);
  attr(ring, "cy", -20);
  const line = $("focus-line");
  if (line) {
    line.hidden = true;
    line.textContent = "";
  }
}

/** Стрелки ходят по городам в порядке «крупный вперёд», `#live` объявляет город. */
function focusCity(index) {
  const order = cityOrder();
  if (!order.length) return;
  focusIndex = ((index % order.length) + order.length) % order.length;
  const city = order[focusIndex];
  const count = vacancies(city.count);
  const note = medianNote(city.median);
  const line = $("focus-line");
  if (line) {
    line.textContent = "";
    const name = document.createElement("b");
    name.textContent = placeName(city.name);
    line.append(name, document.createTextNode(t("focus.note", { count, note })));
    line.hidden = false;
  }
  $("live").textContent = t("live.city", { place: placeName(city.name), count });
  requestDraw();
}

function drawFocusRing(cities) {
  const circle = scene.focus.querySelector("circle");
  if (focusIndex < 0) {
    attr(circle, "r", 0);
    attr(circle, "cx", -20);
    attr(circle, "cy", -20);
    return;
  }
  const order = cityOrder(cities);
  if (!order.length) {
    clearFocus();
    return;
  }
  // Фильтр мог укоротить список: фокус не должен указывать в пустоту.
  if (focusIndex >= order.length) focusIndex = 0;
  const city = order[focusIndex];
  const ring = (mapEl.dataset.layer === "salary" ? SALARY_DOT_RADIUS : radius(city.count)) + 6;
  attr(circle, "cx", city.screen.x);
  attr(circle, "cy", city.screen.y);
  attr(circle, "r", ring);
}

/* ---------- слой «Связи» ---------- */

function distanceLabel(meters) {
  if (meters == null || !Number.isFinite(meters)) return "";
  return meters < 1000
    ? t("links.distance.m", { n: fmtNumber(LANG, Math.round(meters)) })
    : t("links.distance.km", { n: fmtNumber(LANG, Math.round(meters / 100) / 10) });
}

/** Ссылки вакансий поверх карты: причина из `related.ts` и `spatial_links.py`. */
function drawLinks() {
  if (mapEl.dataset.layer !== "links") {
    state.linkLayer = null;
    scene.links.replaceChildren();
    return;
  }
  const byId = new Map(state.points.map((point) => [point.id, point]));
  // `state.cities` — кортежи снимка `[имя, lat, lng, …]`, а раскладке нужны
  // именованные поля: переводим один раз на кадр, не меняя общий формат снимка.
  const cities = state.cities.map((row) => ({
    name: String(row[0]),
    lat: Number(row[1]),
    lng: Number(row[2]),
  }));
  let layer = buildLinkLayer({
    payload: linkPayload,
    spatial: spatialPayload,
    points: state.points,
    cities,
    visible: new Set(state.filtered.map((point) => point.id)),
    selected: state.selected?.id ?? null,
    zoom: view.k,
    cityZoom: CITY_ZOOM,
    viewport: [0, 0, width, height],
    project: screenOf,
  });
  // Ребро с концом на обратной стороне шара не рисуем: иначе линия шла бы по
  // диску от видимого города в пустоту.
  const endsVisible = (edge) => {
    if (layer.mode === "city") {
      const ca = state.cities[edge.a];
      const cb = state.cities[edge.b];
      return (
        ca &&
        cb &&
        depthOf(Number(ca[2]), Number(ca[1])) > 0.02 &&
        depthOf(Number(cb[2]), Number(cb[1])) > 0.02
      );
    }
    const pa = byId.get(edge.a);
    const pb = byId.get(edge.b);
    return Boolean(
      pa && pb && depthOf(pa.lng, pa.lat) > 0.02 && depthOf(pb.lng, pb.lat) > 0.02,
    );
  };
  layer = { ...layer, edges: layer.edges.filter(endsVisible) };
  state.linkLayer = layer;
  style(scene.links, "opacity", layer.mode === "selected" ? 0.95 : null);
  const hoverIds =
    state.hover?.type === "point"
      ? [state.hover.point.id]
      : state.hover?.type === "cluster"
        ? state.hover.points.map((point) => point.id)
        : state.cardHover
          ? [state.cardHover.id]
          : [];

  join(
    scene.links,
    "path.link-line",
    layer.edges,
    (edge) => edge.key,
    () => {
      const line = svgEl("path");
      line.setAttribute("class", "link-line");
      line.appendChild(svgEl("title"));
      line.addEventListener("click", (event) => {
        if (gestureMoved(event)) return;
        event.stopPropagation();
        const edge = datum(line);
        if (layer.mode === "city") return;
        const { x: px, y: py } = localPoint(event);
        const nearA = Math.hypot(px - edge.x1, py - edge.y1);
        const nearB = Math.hypot(px - edge.x2, py - edge.y2);
        const point = byId.get(nearA <= nearB ? edge.a : edge.b);
        if (point) select(point, false);
      });
      return line;
    },
    (node, edge) => {
      const reason = t(`links.reason.${edge.reason}`);
      const hot =
        hoverIds.some((id) => edge.a === id || edge.b === id) ||
        (state.linkHover != null && edge.reason === state.linkHover);
      const dim = (hoverIds.length > 0 || state.linkHover != null) && !hot;
      attr(node, "data-hot", hot ? "1" : null);
      attr(node, "data-dim", dim ? "1" : null);
      attr(node, "data-click", layer.mode === "city" ? null : "1");
      const title =
        (layer.mode === "city"
          ? t("links.title.city", {
              reason,
              a: placeName(String(state.cities[edge.a]?.[0] ?? "")),
              b: placeName(String(state.cities[edge.b]?.[0] ?? "")),
              count: num(edge.count),
              unit: plural(LANG, edge.count, units, "unit.vacancies"),
            })
          : t("links.title.edge", {
              reason,
              a: byId.get(edge.a)?.name ?? "",
              b: byId.get(edge.b)?.name ?? "",
            })) + distanceLabel(edge.distanceM);
      const cx = (edge.x1 + edge.x2) / 2 - (edge.y2 - edge.y1) * edge.curve;
      const cy = (edge.y1 + edge.y2) / 2 + (edge.x2 - edge.x1) * edge.curve;
      const d = edge.curve
        ? `M ${edge.x1} ${edge.y1} Q ${cx} ${cy} ${edge.x2} ${edge.y2}`
        : `M ${edge.x1} ${edge.y1} L ${edge.x2} ${edge.y2}`;
      attr(node, "d", d);
      attr(node, "stroke", REASON_COLOR[edge.reason]);
      // На глубоком зуме ближние пары коротки в пикселях: чуть толще, чтобы
      // не сливаться с фоном, но геометрия остаётся ровно по координатам.
      const nearBoost = edge.reason === "nearby" && view.k > 40 ? 0.8 : 0;
      attr(
        node,
        "stroke-width",
        REASON_WIDTH[edge.reason] +
          nearBoost +
          (edge.count > 1 ? Math.min(2, Math.log2(edge.count) * 0.5) : 0),
      );
      attr(node, "data-reason", edge.reason);
      text(node.querySelector("title"), title);
    },
  );
}

/* ---------- кадр ---------- */

function draw() {
  if (!state.meta || !(width > 0) || !(height > 0)) return;
  syncView();
  if (!view) return;
  if (globeEl) drawGlobe(globeEl, view, globeMesh, dpr);

  const cities = aggregateCities().filter((city) => city.visible);
  const named = namedCities(cities);
  const showCities = view.k < CITY_ZOOM;
  // Гексагоны — агрегат «где ищут» на кадре страны. На городском зуме те же
  // вакансии уже стоят точками и кружками с числом: сетка под ними дублировала
  // бы одни и те же марки сплошным пятном. Точки задней полусферы не в счёт:
  // у них нет экранного места на этом кадре.
  const visiblePoints = state.filtered.filter(
    (point) => view.project(point.lng, point.lat).depth > 0.02,
  );
  const bins = showCities
    ? hexbins(
        visiblePoints.map((point) => screenOf(point.lng, point.lat)),
        width <= NARROW_WIDTH ? HEX_SIDE_NARROW : HEX_SIDE
      )
    : [];

  drawHex(bins);
  drawLinks();
  style(scene.cities, "display", showCities ? null : "none");
  if (showCities) {
    drawCityDensity(cities, named);
    drawCitySalary(cities);
  }
  drawVacancies(showCities);
  drawDistanceRings(showCities);
  drawLabels(cities, showCities);
  drawFocusRing(cities);

  // Карточка списка подсвечивает точку на карте; после зума её подсказка
  // должна стоять по новым координатам, а не там, где была до жеста.
  if (state.cardHover && !state.hover && !isPanning) showPointTip(state.cardHover);

  if (!document.documentElement.dataset.rendered) {
    document.documentElement.dataset.rendered = "1";
  }
}

/* ---------- слои ---------- */

const LAYERS = new Set(["density", "salary", "links"]);
const LAYER_NOTE = {
  density: "layer.density.note",
  salary: "layer.salary.note",
  links: "layer.links.note",
};

const LAYER_LIVE = {
  density: "layer.density.live",
  salary: "layer.salary.live",
  links: "layer.links.live",
};

const LAYER_ARIA = {
  density: "aria.density",
  salary: "aria.salary",
  links: "aria.links",
};

function updateLayerUrl(next, push) {
  const params = new URLSearchParams(location.search);
  if (next === "density") params.delete("layer");
  else params.set("layer", next);
  const search = params.toString();
  const url = `${location.pathname}${search ? `?${search}` : ""}${location.hash}`;
  if (push) history.pushState(null, "", url);
  else history.replaceState(null, "", url);
}

function setLayer(layer, announce = true) {
  const next = LAYERS.has(layer) ? layer : "density";
  mapEl.dataset.layer = next;
  $("legend").dataset.layer = next;
  for (const button of document.querySelectorAll(".layers button")) {
    button.setAttribute("aria-pressed", String(button.dataset.layer === next));
  }
  mapEl.setAttribute("aria-label", t(LAYER_ARIA[next]));
  const note = $("layer-note");
  if (note) note.textContent = t(LAYER_NOTE[next]);
  clearFocus();
  requestDraw();
  if (announce) {
    updateLayerUrl(next, true);
    $("live").textContent = t(LAYER_LIVE[next]);
  }
}

function bindLayers() {
  for (const button of document.querySelectorAll(".layers button")) {
    button.addEventListener("click", () => setLayer(button.dataset.layer));
  }
  for (const item of document.querySelectorAll(
    ".legend-block[data-for='links'] .legend-link[data-reason]",
  )) {
    const reason = item.dataset.reason;
    const on = () => {
      state.linkHover = reason;
      requestDraw();
    };
    const off = () => {
      if (state.linkHover === reason) state.linkHover = null;
      requestDraw();
    };
    item.addEventListener("pointerenter", on);
    item.addEventListener("pointerleave", off);
    item.addEventListener("focus", on);
    item.addEventListener("blur", off);
  }
}

/* ---------- жесты и клавиатура ---------- */

/* Клик после панорамы — не клик: иначе конец перетаскивания открывал бы
 * вакансию под пальцем. Двойной клик тоже не считается выбором. */
function gestureMoved(event) {
  if (event.detail > 1) return true;
  if (!press || !view) return false;
  const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4;
  return moved || Math.abs(view.k - press.k) > 1e-3;
}

/** Ближайший город в радиусе попадания: палец толще марки, 22 px — норма. */
function nearestCity(px, py, limit = 22) {
  let best = null;
  let bestDistance = Infinity;
  for (const city of aggregateCities()) {
    if (!city.visible) continue;
    const distance = Math.hypot(px - city.screen.x, py - city.screen.y);
    const reach = Math.max(limit, radius(city.count) + 4);
    if (distance > reach || distance >= bestDistance) continue;
    best = city;
    bestDistance = distance;
  }
  return best;
}

/** Город выбран кликом или Enter: фильтр в URL, потом кадр на город. */
function chooseCity(name, fromPointer = false) {
  if (!name) return;
  state.city = name;
  $("city").value = name;
  applyFilters();
  syncQuery(true, "city");
  zoomToCity(name);
  // Клик мышью не оставляет фокус на карте, и Esc после выбора города не
  // срабатывал. Фокус на `#map` возвращает клавиатурный выход и заодно
  // сообщает скринридеру, где теперь находится пользователь. После клика
  // указателем рамка фокуса вокруг всей карты — шум, поэтому класс
  // `pointer-focus` её выключает до первого нажатия клавиши.
  mapEl.classList.toggle("pointer-focus", fromPointer);
  mapEl.focus({ preventScroll: true });
}

function onMapKeydown(event) {
  mapEl.classList.remove("pointer-focus");
  const key = event.key;
  if (key === "ArrowRight" || key === "ArrowDown") {
    event.preventDefault();
    focusCity(focusIndex < 0 ? 0 : focusIndex + 1);
  } else if (key === "ArrowLeft" || key === "ArrowUp") {
    event.preventDefault();
    focusCity(focusIndex < 0 ? 0 : focusIndex - 1);
  } else if (key === "Home") {
    event.preventDefault();
    clearFocus();
    fitMap(true);
  } else if (key === "Enter" || key === " ") {
    event.preventDefault();
    const order = cityOrder();
    if (!order.length) return;
    // Enter без стрелки ставит фильтр на первый город, а не «только мигает»
    // подписью: контракт обещает `?city=` с первого нажатия.
    const index = focusIndex < 0 ? 0 : Math.min(focusIndex, order.length - 1);
    chooseCity(order[index].name);
    focusCity(0);
  } else if (key === "Escape") {
    // Esc закрывает сначала то, что «ближе»: карточку вакансии и мобильную
    // панель ловит обработчик документа. Карту трогаем, только если поверх
    // неё ничего не открыто, — иначе одно нажатие делало бы два дела.
    if (state.selected || ($("catalog").classList.contains("open") && mobile.matches)) return;
    let consumed = false;
    if (focusIndex >= 0) {
      event.preventDefault();
      clearFocus();
      consumed = true;
    }
    if (state.city) {
      // Esc — тот же выход из города, что и кнопка: снять фильтр и вернуть
      // кадр «Вся Россия», а не оставить человека в пустом приближении.
      exitCity(true, false);
      consumed = true;
    }
    if (consumed) event.stopPropagation();
  } else if (key === "+" || key === "=") {
    event.preventDefault();
    zoomAt(1.3);
  } else if (key === "-") {
    event.preventDefault();
    zoomAt(1 / 1.3);
  }
}

/* ---------- выбор вакансии ---------- */

const SVG_NS = "http://www.w3.org/2000/svg";

/**
 * Мини-граф выбранной вакансии: центр — она сама, кольцо — роль, город и
 * компания, дальше — соседи по этим связям.
 *
 * Раскладка приходит из `src/lib/mini-graph.ts` (чистая, проверена тестом);
 * здесь только SVG и клики. Сосед — та же точка снимка, поэтому клик по нему
 * не уводит со страницы, а выбирает вакансию: панель и граф перестраиваются.
 */
function renderMiniGraph(point) {
  const svg = $("mini-graph");
  const out = $("mini-graph-desc");
  if (!svg) return;
  if (!point) {
    while (svg.childNodes.length > 1) svg.removeChild(svg.lastChild);
    if (out) out.textContent = "";
    return;
  }

  const rawNeighbours = neo4jMini?.[String(point.id)];
  const byId = new Map(state.points.map((item) => [String(item.id), item]));
  const neighbours = rawNeighbours
    ? rawNeighbours
        .map((entry) => {
          const candidate = byId.get(String(entry.id));
          return candidate ? { point: candidate, reason: entry.reason } : null;
        })
        .filter(Boolean)
    : undefined;

  const graph = buildMiniGraph({
    seed: {
      id: point.id,
      name: point.name,
      company: point.company,
      role: point.role,
      city: point.city,
      mid: point.mid,
    },
    pool: state.points,
    roleName: roleLabel(LANG, state.roleNames[point.role] ?? ""),
    cityName: state.cities[point.city]?.[0] ? placeName(state.cities[point.city][0]) : "",
    lang: LANG,
    neighbours,
  });

  svg.setAttribute("viewBox", `0 0 ${graph.width} ${graph.height}`);
  // `<title>` остаётся: он подписывает саму картинку для скринридера.
  while (svg.childNodes.length > 1) svg.removeChild(svg.lastChild);

  const byKey = new Map(graph.nodes.map((node) => [node.key, node]));

  for (const link of graph.links) {
    const from = byKey.get(link.from);
    const to = byKey.get(link.to);
    if (!from || !to) continue;
    const line = document.createElementNS(SVG_NS, "line");
    line.setAttribute("class", `mini-link mini-link--${link.kind}`);
    line.setAttribute("x1", String(from.x));
    line.setAttribute("y1", String(from.y));
    line.setAttribute("x2", String(to.x));
    line.setAttribute("y2", String(to.y));
    svg.append(line);
  }

  for (const node of graph.nodes) {
    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute(
      "class",
      `mini-node mini-node--${node.kind}${node.key === "center" ? " mini-node--center" : ""}`,
    );
    group.setAttribute("transform", `translate(${node.x} ${node.y})`);

    const circle = document.createElementNS(SVG_NS, "circle");
    circle.setAttribute("r", String(node.r));
    group.append(circle);

    if (node.vacancy) {
      // Сосед: точка, по которой можно кликнуть и посмотреть её собственные связи.
      const neighbour = node.vacancy;
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute(
        "aria-label",
        t("aria.neighbour", {
          name: neighbour.name,
          company: neighbour.company || t("company.missingShort"),
          pay: money(neighbour.mid),
        }),
      );
      const title = document.createElementNS(SVG_NS, "title");
      title.textContent = neighbour.name;
      group.append(title);
      group.addEventListener("click", () => select(neighbour, false));
      group.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        select(neighbour, false);
      });
    }

    if (node.key !== "center" && node.kind !== "vacancy") {
      const label = document.createElementNS(SVG_NS, "text");
      label.setAttribute("class", "mini-label");
      // Подпись хаба идёт наружу по его же радиусу: сверху — над узлом,
      // справа и слева — сбоку. Общая «под узлом» ставила «Казань» на соседнюю
      // точку, а прижатие к краю отрывало подпись от своего кружка.
      const dx = Math.cos(node.angle);
      const dy = Math.sin(node.angle);
      const anchor = Math.abs(dx) < 0.2 ? "middle" : dx > 0 ? "start" : "end";
      label.setAttribute("x", String(round1(dx * (node.r + 6))));
      label.setAttribute("y", String(round1(dy * (node.r + 6) + (dy < 0 ? -2 : 9))));
      label.setAttribute("text-anchor", anchor);
      label.textContent = node.label;
      group.append(label);
    }

    svg.append(group);
  }

  if (out) out.textContent = graph.summary;
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function select(point, recenter) {
  state.selected = point;
  // Подсказка карты остаётся от наведения на точку, по которой кликнули:
  // после перелёта камеры она висит над панелью и рассказывает про соседний
  // город. Выбор — дискретное действие, подсказке здесь делать нечего.
  hideTip();
  $("detail").classList.add("open");
  // Легенда стоит в том же углу, что и панель. Пока панель была сплошной,
  // она просто закрывала её; у bento-сетки между плитками есть зазоры, и
  // легенда начала просвечивать. Пока выбор открыт — легенда уходит.
  $("map-area").classList.add("has-panel");
  $("d-company").textContent = point.company || t("company.missing");
  $("d-name").textContent = point.name;
  $("d-grade").textContent = experienceLabel(LANG, state.experienceMeta[point.exp] || "");
  $("d-city").textContent = placeName(state.cities[point.city][0]);
  $("d-workplace").textContent = workplaceLabel(LANG, point.workplace);
  $("d-date").textContent = point.published || "";
  // Плитка без числа читается как незагруженная. «Не названа» — состояние,
  // и оно называется словами, как «нет медианы» на карте.
  const hasSalary = Boolean(point.from || point.to);
  $("d-salary").textContent = hasSalary
    ? point.from && point.to
      ? t("detail.salaryRange", { from: num(point.from), to: num(point.to) })
      : point.from
        ? t("detail.salaryFrom", { value: num(point.from) })
        : t("detail.salaryTo", { value: num(point.to) })
    : t("money.unnamed");
  $("d-salary").classList.toggle("is-muted", !hasSalary);
  const outbound = $("d-link");
  outbound.href = point.url || "#";
  outbound.textContent = point.source
    ? t("detail.openSource", { source: point.source })
    : t("detail.open");
  // id уезжает в data-атрибут: делегированный обработчик в analytics.ts читает
  // его и привязывает клик к вакансии, ничего не зная о `state`.
  outbound.dataset.vacancyId = String(point.id);
  // Фильтры карты едут в ссылку: иначе возврат «К карте» открывал пустую карту
    // и человек терял срез, к которому шёл (role/city/exp/min/max/sort).
    const from = location.search ? `?from=${encodeURIComponent(location.search)}` : "";
    $("d-note").href = point.source
      ? `${base}vacancy/source/${point.id}/${from}`
      : `${base}vacancy/${point.id}/${from}`;
  // Плитка «медиана в городе»: null — это не ноль, а «вилку назвали меньше
  // трёх раз». Подпись говорит состоянием, число — числом.
  const cityRow = state.cities[point.city];
  const cityMedian = $("d-city-median");
  cityMedian.textContent = cityRow?.[4] ? money(cityRow[4]) : t("median.none");
  cityMedian.title = cityRow?.[4]
    ? t("median.cityTitle", { count: num(cityRow[5]) })
    : t("median.cityHint");

  const saveButton = $("d-save");
  saveButton.setAttribute("aria-pressed", String(state.saved.has(point.id)));
  saveButton.querySelector("span").textContent = state.saved.has(point.id)
    ? t("detail.saved")
    : t("detail.save");
  renderMiniGraph(point);

  if (recenter) {
    flyTo({ lon: point.lng, lat: point.lat, zoom: Math.max(globe.zoom, 40) }, true, 460);
  }
  history.replaceState(null, "", `#v=${point.id}`);
  renderList();
  // Выбор на карте должен найти карточку в списке, а не оставить читателя
  // гадать, где она: `nearest` не дёргает панель, если карточка уже видна.
  $("list").querySelector(`[data-id="${point.id}"]`)?.scrollIntoView({ block: "nearest" });
  requestDraw();
  if (mobile.matches) setPanel(false);
}

function clearSelection() {
  state.selected = null;
  $("detail").classList.remove("open");
  $("map-area").classList.remove("has-panel");
  renderMiniGraph(null);
  if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  renderList();
  requestDraw();
}

function openFromHash() {
  const match = location.hash.match(/^#v=(\d+)/);
  if (!match) return;
  const point = state.points.find((item) => String(item.id) === match[1]);
  if (point) select(point, true);
}

/* Снимок фильтров для аналитики: индексы превращаются в те подписи, которые
 * человек видит на чипах, — «данные», «3–6 лет», «удалённо». Считать их потом
 * из URL пришлось бы тем же кодом, только в SQL. */
function filterProps(cause) {
  return {
    cause,
    city: state.city,
    roles: [...state.roles].map((index) => state.roleNames[index]),
    experience: [...state.exp].map((index) => state.experienceMeta[index]),
    formats: [...state.formats],
    salary_min: state.salaryMin,
    salary_max: state.salaryMax,
    salary_only: state.salaryOnly,
    shortlist_only: state.shortlistOnly,
    sort: state.sort,
    group: state.group,
    query: state.query.trim().slice(0, 80),
    results: state.filtered.length,
    total: state.points.length,
  };
}

/* Поиск шарится ссылкой: `?q=` рядом с `?city=`.
 *
 * `push` — для дискретных действий (чип, селект, чекбокс): фильтр становится
 * шагом истории, и «Назад» его отменяет, как ожидает человек. Для
 * непрерывных (печать в поиске, ползунок вилки) — `replaceState`, иначе один
 * запрос из десяти букв оставляет десять записей. */
function syncQuery(push = true, cause = "filter") {
  const search = buildQueryString(state, location.search);
  const url = `${location.pathname}${search ? `?${search}` : ""}${location.hash}`;
  if (push) history.pushState(null, "", url);
  else history.replaceState(null, "", url);
  captureFiltersApplied(filterProps(cause));
}

function updateSalaryLabel() {
  const label = $("salary-values");
  if (!label) return;
  const top = state.salaryMax >= SALARY_TOP;
  label.textContent =
    !state.salaryMin && top
      ? t("salary.any")
      : t("salary.range", {
          min: num(state.salaryMin),
          max: top ? t("salary.top") : num(state.salaryMax),
        });
}

function clearQuery() {
  state.query = "";
  $("search").value = "";
  applyFilters();
  syncQuery(false, "search_clear");
}

function restoreFromUrl() {
  setLayer(new URLSearchParams(location.search).get("layer") || "density", false);
  const parsed = parseFilterParams(location.search);

  // Наборы заполняются, а не заменяются: без очистки повторный вызов
  // (popstate, повторное восстановление) склеивал бы фильтры из двух URL.
  state.exp.clear();
  state.roles.clear();
  state.formats.clear();
  state.query = parsed.query;
  $("search").value = parsed.query;
  parsed.exp.forEach((value) => state.exp.add(value));
  parsed.roles.forEach((value) => state.roles.add(value));
  parsed.formats.forEach((value) => state.formats.add(value));
  state.salaryMin = parsed.salaryMin;
  state.salaryMax = parsed.salaryMax;
  state.salaryOnly = parsed.salaryOnly;
  state.shortlistOnly = parsed.shortlistOnly;
  state.sort = isSortKey(parsed.sort) ? parsed.sort : "relevance";
  state.group = isGroupKey(parsed.group) ? parsed.group : "none";
  $("salary-only").checked = state.salaryOnly;
  $("shortlist-only").checked = state.shortlistOnly;

  $("salary-min").value = String(state.salaryMin);
  $("salary-max").value = String(state.salaryMax);
  $("sort").value = state.sort;
  $("group").value = state.group;
  updateSalaryLabel();
  document.querySelectorAll(".chip").forEach((chip) => {
    const attr = ["exp", "role", "format"].find((name) => chip.dataset[name] !== undefined);
    if (!attr) return;
    const raw = chip.dataset[attr];
    const value = attr === "format" ? raw : Number(raw);
    const set = attr === "exp" ? state.exp : attr === "role" ? state.roles : state.formats;
    chip.setAttribute("aria-pressed", String(set.has(value)));
  });
  applyFilters();

  const city = parsed.city;
  const found = city ? state.cities.find((item) => item[0] === city) : null;
  if (found) {
    state.city = city;
    $("city").value = city;
    applyFilters();
    zoomToCity(city, false);
  }
}

/* ---------- сравнение отложенных ---------- */

const compare = { ids: [], rows: [], lines: [] };

function toCompareRow(point) {
  return {
    id: point.id,
    name: point.name,
    company: point.company || "",
    city: state.cities[point.city][0],
    role: state.roleNames[point.role] ?? t("role.fallback"),
    experience: state.experienceMeta[point.exp] ?? "",
    workplace: point.workplace,
    from: point.from || null,
    to: point.to || null,
    mid: point.mid || null,
    published: point.published || "",
    url: point.url || "",
  };
}

function updateCompareButton() {
  const button = $("compare-open");
  if (!button) return;
  $("compare-count").textContent = String(state.saved.size);
  button.disabled = state.saved.size < MIN_COMPARE;
  button.title = button.disabled ? t("compare.disabled") : t("compare.ready");
  if ($("compare").open) renderCompare();
}

function openCompare() {
  // По умолчанию отмечены все отложенные, но не больше лимита столбцов.
  compare.ids = [...state.saved].slice(0, MAX_COMPARE);
  renderCompare();
  $("compare").showModal();
}

function closeCompare() {
  $("compare").close();
}

function renderCompare() {
  const rows = state.points.filter((point) => state.saved.has(point.id)).map(toCompareRow);
  const pick = $("compare-pick");
  const wrap = $("compare-table-wrap");
  const csv = $("compare-csv");
  pick.textContent = "";
  wrap.textContent = "";
  csv.disabled = true;
  compare.rows = [];
  compare.lines = [];

  if (!rows.length) {
    const empty = document.createElement("p");
    empty.className = "compare-empty";
    empty.textContent = t("compare.empty");
    wrap.append(empty);
    return;
  }

  const atLimit = compare.ids.length >= MAX_COMPARE;
  for (const row of rows) {
    const item = document.createElement("div");
    item.className = "compare-pick-item";
    const label = document.createElement("label");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = compare.ids.includes(row.id);
    box.disabled = !box.checked && atLimit;
    box.addEventListener("change", () => {
      if (box.checked && compare.ids.length >= MAX_COMPARE) {
        box.checked = false;
        return;
      }
      compare.ids = box.checked
        ? [...compare.ids, row.id]
        : compare.ids.filter((id) => id !== row.id);
      renderCompare();
    });
    const text = document.createElement("span");
    const rowName = row.company ? `${row.company} · ${row.name}` : row.name;
    text.textContent = rowName;
    label.append(box, text);

    // Убрать из отложенных можно прямо здесь: чекбокс только выбирает
    // колонки для таблицы, а крестик удаляет вакансию из списка и из
    // localStorage (и из шортлиста карты — это один список).
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "compare-remove";
    remove.textContent = "×";
    remove.title = t("compare.remove", { name: rowName });
    remove.setAttribute("aria-label", t("compare.remove", { name: rowName }));
    remove.addEventListener("click", () => {
      state.saved.delete(row.id);
      compare.ids = compare.ids.filter((id) => id !== row.id);
      $("live").textContent = t("live.unsaved");
      persist();
      if (state.selected) select(state.selected, false);
      else renderList();
    });
    item.append(label, remove);
    pick.append(item);
  }

  const chosen = rows.filter((row) => compare.ids.includes(row.id));
  if (chosen.length < MIN_COMPARE) {
    const hint = document.createElement("p");
    hint.className = "compare-empty";
    hint.textContent = t("compare.pick", { min: MIN_COMPARE, max: MAX_COMPARE });
    wrap.append(hint);
    return;
  }

  // Когорта считается по всему снимку, а не по фильтрам карты: перцентиль
  // должен отвечать «относительно рынка», а не «относительно текущей выборки».
  const lines = compareTable(chosen, buildCohorts(state.points.map(toCompareRow)), LANG);
  compare.rows = chosen;
  compare.lines = lines;
  wrap.append(buildCompareTable(chosen, lines));
  csv.disabled = false;
}

function buildCompareTable(rows, lines) {
  const table = document.createElement("table");
  table.className = "compare-table";

  const headRow = document.createElement("tr");
  const corner = document.createElement("th");
  corner.scope = "col";
  corner.textContent = t("compare.metric");
  headRow.append(corner);
  for (const row of rows) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = row.company || row.name;
    headRow.append(th);
  }
  const head = document.createElement("thead");
  head.append(headRow);
  table.append(head);

  const body = document.createElement("tbody");
  for (const line of lines) {
    const tr = document.createElement("tr");
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = line.label;
    tr.append(th);
    for (const cell of line.cells) {
      const td = document.createElement("td");
      if (cell.href) {
        const link = document.createElement("a");
        link.href = cell.href;
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = cell.text;
        td.append(link);
      } else {
        td.textContent = cell.text;
      }
      if (cell.tone) td.dataset.tone = cell.tone;
      tr.append(td);
    }
    body.append(tr);
  }
  table.append(body);
  return table;
}

function exportCompareCsv() {
  if (!compare.rows.length) return;
  // BOM нужен Excel на Windows: без него кириллица открывается кракозябрами.
  const blob = new Blob([`﻿${toCsv(compare.rows, compare.lines, LANG)}`], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "vacancy-compare.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/* ---------- события ---------- */

function setPanel(open) {
  $("catalog").classList.toggle("open", open);
  $("panel-toggle").setAttribute("aria-expanded", String(open));
  $("scrim").classList.toggle("open", open);
}

/* `history.pushState` на фильтрах имеет смысл только если «Назад» что-то
 * делает: иначе адрес меняется, а карта остаётся отфильтрованной. */
window.addEventListener("popstate", () => restoreFromUrl());

function bindUi() {
  // Без дебаунса каждая буква прогоняла полный фильтр, скоринг Левенштейна и
  // перестройку DOM. 90 мс незаметны глазом и снимают три четверти работы.
  let searchTimer = 0;
  $("search").addEventListener("input", (event) => {
    state.query = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      applyFilters();
      syncQuery(false, "search");
    }, 90);
  });

  // Стрелки ходят по выпадающему списку, Enter открывает выбранное (или
  // лучшее), Escape закрывает список, не трогая запрос: первое нажатие — одно
  // дело, и запрос ещё нужен. Пустой запрос возвращает прежнее поведение —
  // фокус уходит в первую карточку панели.
  $("search").addEventListener("keydown", (event) => {
    syncSuggestions();
    const open = !$("search-results").hidden;
    if (event.key === "ArrowDown" && state.query.trim()) {
      event.preventDefault();
      if (!open) refreshSuggestions();
      if (!suggestItems.length) return;
      setSuggestActive(nextIndex(suggestActive, 1, suggestItems.length));
      return;
    }
    if (event.key === "ArrowUp" && open) {
      event.preventDefault();
      setSuggestActive(nextIndex(suggestActive, -1, suggestItems.length));
      return;
    }
    if (event.key === "ArrowDown") {
      const first = $("list").querySelector(".card");
      if (!first) return;
      event.preventDefault();
      first.focus();
    } else if (event.key === "Enter") {
      if (open && suggestItems.length) {
        event.preventDefault();
        pickSuggestion(suggestItems[Math.max(0, suggestActive)]);
        return;
      }
      $("list").querySelector(".card")?.click();
    } else if (event.key === "Escape") {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        closeSuggestions();
        return;
      }
      event.preventDefault();
      if (state.query) clearQuery();
      else event.target.blur();
      // Esc в поиске гасит поиск, а не заодно город: одно нажатие — одно дело.
      event.stopPropagation();
    }
  });

  // Список живёт, пока поиск идёт: фокус вернулся в поле — он снова виден.
  $("search").addEventListener("focus", () => {
    if (state.query.trim()) refreshSuggestions();
  });
  $("search").addEventListener("blur", () => closeSuggestions());
  document.addEventListener("pointerdown", (event) => {
    if (!$("search-results").hidden && !event.target.closest(".search-wrap")) {
      closeSuggestions();
    }
  });

  $("list").addEventListener("keydown", (event) => {
    const cards = [...$("list").querySelectorAll(".card")];
    const index = cards.indexOf(document.activeElement);
    if (index === -1) return;
    if (event.key === "ArrowDown" && index < cards.length - 1) {
      event.preventDefault();
      cards[index + 1].focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (index === 0) $("search").focus();
      else cards[index - 1].focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      $("search").focus();
    }
  });

  // `/` и Ctrl/⌘+K фокусируют поиск. `code` нужен рядом с `key`: в русской
  // раскладке `/` живёт на другой физической клавише.
  document.addEventListener("keydown", (event) => {
    const target = event.target;
    const typing =
      target instanceof HTMLElement &&
      (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
    if (typing) return;
    const isK = (event.key === "k" || event.key === "K") && (event.metaKey || event.ctrlKey);
    if (event.key === "/" || event.code === "Slash" || isK) {
      event.preventDefault();
      $("search").focus();
      $("search").select();
    }
  });

  for (const [attr, set, numeric] of [
    ["exp", state.exp, true],
    ["role", state.roles, true],
    ["format", state.formats, false],
  ]) {
    document.querySelectorAll(`.chip[data-${attr}]`).forEach((chip) => {
      chip.addEventListener("click", () => {
        const raw = chip.dataset[attr];
        const value = numeric ? Number(raw) : raw;
        const pressed = chip.getAttribute("aria-pressed") === "true";
        chip.setAttribute("aria-pressed", String(!pressed));
        if (pressed) set.delete(value);
        else set.add(value);
        applyFilters();
        syncQuery(true, "chip");
      });
    });
  }

  $("salary-only").addEventListener("change", (event) => {
    state.salaryOnly = event.target.checked;
    applyFilters();
    syncQuery(true, "salary_only");
  });
  $("shortlist-only").addEventListener("change", (event) => {
    state.shortlistOnly = event.target.checked;
    applyFilters();
    syncQuery(true, "shortlist_only");
  });
  $("city").addEventListener("change", (event) => {
    state.city = event.target.value;
    applyFilters();
    syncQuery(true, "city");
    if (state.city) zoomToCity(state.city);
    else fitMap(true);
  });

  // Два ползунка вместо одного двустворчатого: нативный input дешевле и
  // доступнее. Пересечение зажимается так, чтобы от не обгонял до.
  for (const id of ["salary-min", "salary-max"]) {
    $(id).addEventListener("input", () => {
      state.salaryMin = Number($("salary-min").value);
      state.salaryMax = Number($("salary-max").value);
      if (state.salaryMin > state.salaryMax) {
        if (id === "salary-min") state.salaryMin = state.salaryMax;
        else state.salaryMax = state.salaryMin;
        $("salary-min").value = String(state.salaryMin);
        $("salary-max").value = String(state.salaryMax);
      }
      updateSalaryLabel();
      applyFilters();
      syncQuery(false, "salary");
    });
  }

  $("sort").addEventListener("change", (event) => {
    state.sort = isSortKey(event.target.value) ? event.target.value : "relevance";
    applyFilters();
    syncQuery(true, "sort");
  });

  $("group").addEventListener("change", (event) => {
    state.group = isGroupKey(event.target.value) ? event.target.value : "none";
    applyFilters();
    syncQuery(true, "group");
  });

  $("reset").addEventListener("click", resetFilters);

  $("clear-city").addEventListener("click", () => exitCity());
  $("map-exit").addEventListener("click", () => exitCity());

  $("more").addEventListener("click", () => {
    state.listLimit += 30;
    renderList();
  });

  $("detail-close").addEventListener("click", () => {
    clearSelection();
    mapEl.focus();
  });

  $("d-save").addEventListener("click", () => {
    if (!state.selected) return;
    const id = state.selected.id;
    if (state.saved.has(id)) state.saved.delete(id);
    else state.saved.add(id);
    persist();
    // Шортлист — состояние, а не только счётчик: без сообщения нажатие
    // «сохранить» ничего не говорит тому, кто не видит звёздочку.
    $("live").textContent = t(
      state.saved.has(id) ? "live.saved" : "live.unsaved",
    );
    captureVacancySaved(id, state.saved.has(id));
    select(state.selected, false);
  });

  $("d-share").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(location.href);
      $("d-share").title = t("share.copied");
    } catch {
      $("d-share").title = t("share.failed");
    }
  });

  $("zoom-in").addEventListener("click", () => zoomAt(1.6));
  $("zoom-out").addEventListener("click", () => zoomAt(1 / 1.6));
  // «Вся Россия» — это не только кадр, но и снятый фильтр города: иначе
  // кнопка зумила к стране, а список оставался про один город.
  $("fit").addEventListener("click", () => exitCity());

  $("slices-open").addEventListener("click", openSlices);
  $("slices-close").addEventListener("click", closeSlices);
  $("slices").addEventListener("click", (event) => {
    if (event.target === $("slices")) closeSlices();
  });

  // Отложенные меняются и в другой вкладке (страница вакансии, шапка):
  // перечитываем тот же ключ, иначе карта при следующем persist вернула бы
  // удалённую вакансию обратно своим устаревшим state.saved.
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== SAVED_KEY) return;
    restore();
    $("shortlist-count").textContent = state.saved.size;
    updateCompareButton();
    if (state.selected) select(state.selected, false);
    else renderList();
  });

  $("compare-open").addEventListener("click", openCompare);
  $("compare-close").addEventListener("click", closeCompare);
  $("compare").addEventListener("click", (event) => {
    if (event.target === $("compare")) closeCompare();
  });
  $("compare-csv").addEventListener("click", exportCompareCsv);

  // Theme switching lives in `src/scripts/theme.ts`; the button ships in the
  // site nav on every page. Марки читают цвета из CSS-переменных, поэтому
  // смена темы перекрашивает их без единого пересчёта.

  $("panel-toggle").addEventListener("click", () => {
    setPanel(!$("catalog").classList.contains("open"));
  });
  $("scrim").addEventListener("click", () => setPanel(false));

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if ($("compare").open) {
        closeCompare();
        return;
      }
      if ($("slices").open) {
        closeSlices();
        return;
      }
      if ($("catalog").classList.contains("open") && mobile.matches) {
        setPanel(false);
        $("panel-toggle").focus();
      } else if (state.selected) {
        clearSelection();
        mapEl.focus();
      }
      return;
    }
  });

  // Тема меняет CSS-переменные (`--map-sea`, `--map-land`, ...): canvas-глобус
  // их читает на каждом кадре, поэтому достаточно попросить перерисовку.
  new MutationObserver(() => requestDraw()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });

  /* Жесты глобуса (вращение, пинч, колесо, перелёт) живут в
     `ensureGlobeControls`. Здесь только клик: отличаем его от конца
     вращения, снимаем выбор вакансии по пустому месту и попадаем в город
     с запасом на палец. */
  mapEl.addEventListener("click", (event) => {
    if (gestureMoved(event)) return;
    if (state.selected) clearSelection();
    // Клик рядом с городом — попадание: марка в 4 px не ловится пальцем, а
    // canvas-хит-тест до переноса брал `r + 4`. Марки глушат клик сами
    // (`stopPropagation`), поэтому сюда доходит только фон, сетка и кольца;
    // врезка — отдельная карточка, из неё город не выбираем.
    if (!view || view.k >= CITY_ZOOM) return;
    const rect = mapEl.getBoundingClientRect();
    const hit = nearestCity(event.clientX - rect.left, event.clientY - rect.top);
    if (hit) chooseCity(hit.name, true);
  });
  mapEl.addEventListener("pointerleave", () => applyHover(null, 0, 0));
  mapEl.addEventListener("keydown", onMapKeydown);

  mobile.addEventListener("change", () => setPanel(false));
  new ResizeObserver(resize).observe($("map-area"));
}

boot();
