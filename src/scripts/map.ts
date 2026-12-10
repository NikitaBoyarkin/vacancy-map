// @ts-nocheck
/* Карта рынка аналитиков: подложка-вектор из SVG, марки — SVG через d3
 * data-join, камера — `d3.zoom`. Состояние фильтров, выбранная вакансия и
 * шортлист живут в URL и localStorage.
 *
 * Что где, чтобы не искать заново:
 *   - математика (проекция, радиус, шкала вилки, гексагоны, раскладка подписей)
 *     в `src/lib/map-render.ts` — здесь только DOM и жесты;
 *   - кадр: `frame` (стартовый кадр из `projectFrame`) + `view` (текущий
 *     `d3.zoomTransform`). Экран = `view.apply(frame.world(lon, lat))`;
 *   - сцена: группы `#hex`, `#cities`, `#points`, `#rings`, `#labels`,
 *     `#focus-ring` и врезка `.inset` — создаются один раз в `ensureScene()`;
 *   - слой — атрибут `#map[data-layer]`: CSS гасит `.layer-density` /
 *     `.layer-salary`, скрипт не пересобирает разметку на клик.
 *
 * Подложка остаётся предрендеренным SVG под прозрачным холстом и едет вместе
 * с камерой тем же `translate/scale`: иначе марки уехали бы с суши в море.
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
import { salaryStats } from "../lib/aggregates";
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
import { select as d3select } from "d3-selection";
import { zoom, zoomIdentity } from "d3-zoom";
import "d3-transition";
import {
  HEX_SIDE,
  HEX_SIDE_NARROW,
  NARROW_WIDTH,
  SALARY_DOT_RADIUS,
  hexbins,
  isOverflow,
  labelLimit,
  layoutLabels,
  projectFrame,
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


const SAVED_KEY = "vacancy-map.saved.v1";
const CITY_ZOOM = 3.4;
const POINT_ZOOM = 26;
const MAX_ZOOM = 140;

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

/* ---------- экран: SVG-сцена и камера ---------- */

/* Геометрия кадра живёт здесь, а не в `state`: `state` — про фильтры, выбор и
 * шортлист, а `width`/`height`/`frame`/`view` — про пиксели. `frame` — мир →
 * стартовый кадр (пересчитывается только на resize), `view` — текущий
 * `d3.zoomTransform` (мир → кадр при любом масштабе). */
const mapEl = $("map");
const svg = d3select(mapEl);
let width = 0;
let height = 0;
let frame = null;
let view = null;
let zoomer = null;
let scene = null;
/** Индекс города под клавиатурным фокусом в списке «по числу вакансий». -1 — нет. */
let focusIndex = -1;
/** Точка нажатия: по ней отличаем клик от панорамы. */
let press = null;

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Экранные координаты мира при текущем масштабе: `world * k + (tx, ty)`. */
function screenOf(lon, lat) {
  if (!frame || !view) return [0, 0];
  const [wx, wy] = frame.world(lon, lat);
  return view.apply([wx, wy]);
}

/** Координаты кадра под курсором: SVG-система, а не клиентская. */
function localPoint(event) {
  const rect = mapEl.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
}

/* ---------- камера: d3.zoom ---------- */

/* Ручная камера умела колесо, кнопки и панораму мышью — и не умела пинч: на
 * телефоне карту нельзя было приблизить двумя пальцами. `d3.zoom` даёт пинч,
 * инерцию и одинаковые ограничения для всех входов, поэтому состояние камеры
 * больше не живёт в `state` числами: его держит `view` (см. `applyTransform`),
 * а `state.camera` — производное зеркало для кода, который ещё читает масштаб. */

/** Нижняя граница масштаба: кадр «весь мир», а не планета в точке. */
function minScale() {
  const meta = state.meta;
  if (!meta) return 0.15;
  return Math.max(0.15, Math.min(width / meta.width, height / meta.height) * 0.9);
}

/* Сцена собирается один раз: d3-join переиспользует узлы, а CSS гасит
 * неактивный слой по `#map[data-layer]`. Порядок групп — снизу вверх, ровно
 * как в контракте разметки: сетка, города, вакансии, кольца, подписи, фокус. */
function ensureScene() {
  if (scene) return scene;
  const defs = svg.append("defs");
  defs.append("clipPath").attr("id", "inset-clip").append("rect").attr("id", "inset-clip-rect");
  const hex = svg.append("g").attr("id", "hex").attr("class", "layer layer-density");
  const cities = svg.append("g").attr("id", "cities");
  const density = cities.append("g").attr("class", "layer layer-density");
  const salary = cities.append("g").attr("class", "layer layer-salary");
  const points = svg.append("g").attr("id", "points");
  const rings = svg.append("g").attr("id", "rings");
  const labels = svg.append("g").attr("id", "labels");
  const focus = svg.append("g").attr("id", "focus-ring");
  focus.append("circle").attr("class", "focus-ring").attr("cx", -20).attr("cy", -20).attr("r", 0);
  const inset = svg.append("g").attr("id", "inset").attr("class", "inset");
  scene = { hex, cities, density, salary, points, rings, labels, focus, inset };
  return scene;
}

function ensureZoom() {
  if (zoomer || !state.meta) return;
  zoomer = zoom()
    .scaleExtent([minScale(), MAX_ZOOM])
    // Мир целиком: камера не уезжает в пустоту за подложкой.
    .translateExtent([
      [0, 0],
      [state.meta.width, state.meta.height],
    ])
    .extent([
      [0, 0],
      [width, height],
    ])
    .on("start", () => setPanning(true))
    .on("zoom", (event) => applyTransform(event.transform))
    .on("end", () => setPanning(false));
  svg.call(zoomer);
  // Двойной клик приближает к курсору (как раньше), а не к центру кадра.
  svg.on("dblclick.zoom", null);
  mapEl.addEventListener("dblclick", (event) => {
    const point = localPoint(event);
    zoomAt(2.2, point.x, point.y);
  });
}

/** Камера переехала: подложка и марки должны ехать одним кадром. */
function applyTransform(transform) {
  view = transform;
  state.camera = {
    scale: transform.k,
    x: (width / 2 - transform.x) / transform.k,
    y: (height / 2 - transform.y) / transform.k,
  };
  positionBasemap(transform);
  // Первый кадр — синхронно: гейт рендера ждёт `data-rendered`, а rAF в
  // headless-Chrome может не дожить до конца виртуального времени. Следующие
  // кадры идут через rAF, иначе зум перерисовывал бы карту по десять раз на кадр.
  if (!document.documentElement.dataset.rendered) draw();
  else requestDraw();
}

/** Перелёт к трансформации: с анимацией — если не просят её убрать. */
function moveToTarget(transform, animate) {
  if (!zoomer) return;
  if (animate && !reducedMotion()) {
    // Финальный кадр после перелёта: zoom-события приходят по ходу, но
    // последнее может опередить отрисовку — тогда кадр остаётся «старым»
    // (видно по скрытым городам после возврата в «Всю Россию»).
    flying = true;
    svg
      .transition()
      .duration(460)
      .call(zoomer.transform, transform)
      .on("end", () => {
        flying = false;
        requestDraw();
      });
    return;
  }
  svg.call(zoomer.transform, transform);
}

/* Стартовый кадр — окно фокуса из меты (Россия): мировая подложка сама по
 * себе оставила бы точки кучкой в углу. */
function fitMap(animate) {
  if (!state.meta || !(width > 0)) return;
  const target = frame ?? projectFrame(state.meta, { w: width, h: height });
  moveToTarget(zoomIdentity.translate(target.tx, target.ty).scale(target.k), animate);
}

/** Центр мира и масштаб: `{ x, y, scale }` в мировых координатах. */
function moveTo(target, animate) {
  if (!zoomer) return;
  const k = Math.max(minScale(), Math.min(MAX_ZOOM, target.scale));
  moveToTarget(zoomIdentity.translate(width / 2 - target.x * k, height / 2 - target.y * k).scale(k), animate);
}

/* Зум вокруг точки кадра: мир под курсором остаётся под курсором. */
function zoomAt(factor, px = width / 2, py = height / 2) {
  if (!zoomer || !view) return;
  const k = Math.max(minScale(), Math.min(MAX_ZOOM, view.k * factor));
  const ratio = k / view.k;
  moveToTarget(
    zoomIdentity.translate(px - (px - view.x) * ratio, py - (py - view.y) * ratio).scale(k),
    false,
  );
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
  if (!city || !frame) return;
  const index = state.cities.indexOf(city);
  const points = state.filtered.filter((point) => point.city === index);
  let box = null;
  for (const point of points) {
    const { x, y } = point.world;
    box = box
      ? {
          x0: Math.min(box.x0, x),
          y0: Math.min(box.y0, y),
          x1: Math.max(box.x1, x),
          y1: Math.max(box.y1, y),
        }
      : { x0: x, y0: y, x1: x, y1: y };
  }

  if (!box) {
    const point = frame.world(city[2], city[1]);
    moveTo({ x: point[0], y: point[1], scale: Math.max(state.camera.scale, 40) }, animate);
    return;
  }

  const spanX = Math.max(box.x1 - box.x0, 0.6);
  const spanY = Math.max(box.y1 - box.y0, 0.6);
  const scale = Math.max(
    9,
    Math.min(MAX_ZOOM, Math.min(width / (spanX * 1.6), height / (spanY * 1.6)))
  );
  moveTo({ x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, scale }, animate);
}

/* ---------- загрузка ---------- */

async function boot() {
  try {
    // Критический путь — только то, что видно на первом кадре: проекция,
    // строки снимка и счётчики. Навыки поиска (17,7 КБ gz), контакты компаний
    // (7,7 КБ) и подложка (41 КБ) приезжают следом: ни марки, ни легенду они
    // не меняют, а держали карту на надписи «загружаем» вместе с данными.
    const [meta, loaded, loadedStats, loadedDynamics] = await Promise.all([
      fetch(asset("map-meta.json")).then((r) => r.json()),
      fetch(asset("vacancies.json")).then((r) => r.json()),
      fetch(asset("stats.json")).then((r) => r.json()),
      fetch(asset("dynamics.json")).then((r) => r.json()),
    ]);
    let data = loaded;
    let stats = loadedStats;
    let dynamics = loadedDynamics;
    // Снимок мог прийти из кэша под уже новый бандл: JSON лежит без хеша в
    // имени, и 10-минутный `max-age` GitHub Pages переживает деплой. Один
    // повторный запрос мимо кэша отличает устаревшие числа от настоящего
    // расхождения в данных — иначе страница падала бы у тех, у кого ничего
    // не сломано. Перезапрашиваем весь бандл: свежие вакансии рядом со
    // старыми `stats` дали бы карту, которая спорит со своей же полосой KPI.
    let problems = snapshotProblems(data.vacancies, data.cities);
    if (problems.length) {
      const bust = `?v=${Date.now()}`;
      const [freshData, freshStats, freshDynamics] = await Promise.all([
        fetch(`${asset("vacancies.json")}${bust}`, { cache: "no-store" }),
        fetch(`${asset("stats.json")}${bust}`, { cache: "no-store" }),
        fetch(`${asset("dynamics.json")}${bust}`, { cache: "no-store" }),
      ]);
      // Отказ сети — не расхождение данных, и говорить о нём надо другими
      // словами: иначе 404 у повторного запроса выглядел бы как «числа врут».
      if (!freshData.ok || !freshStats.ok || !freshDynamics.ok) {
        throw new Error("повторный запрос снимка не удался — числа не сверены");
      }
      data = await freshData.json();
      stats = await freshStats.json();
      dynamics = await freshDynamics.json();
      problems = snapshotProblems(data.vacancies, data.cities);
    }
    if (problems.length) {
      throw new Error(`сверка чисел: ${problems.slice(0, 3).join("; ")}`);
    }
    state.meta = meta;
    state.stats = stats;
    state.dynamics = dynamics;
    state.cities = data.cities;
    // Мировые координаты точки не зависят от размера кадра: `projectFrame` с
    // любым кадром даёт один и тот же `world()` (проекция ровно как в
    // `scripts/build_basemap.py`). Это единственное место, где проекция
    // считается один раз на точку, — дальше только умножение на зум.
    const world = projectFrame(meta, { w: 1, h: 1 }).world;
    // `prepared` — поисковый индекс вакансии, собранный один раз: скоринг идёт
    // на каждый keystroke и не должен стеммить поля заново. Собирается лениво:
    // если поднялся wasm-движок, индекс ему не нужен и загрузка не тратит 60 мс.
    // Навыки из карточки приходят позже (`loadSkills`): их не видно ни в
    // списке, ни на карточке, но поиск по ним идёт («airflow», «dbt», «jira»).
    state.points = data.vacancies.map((row) => {
      const [worldX, worldY] = world(row[4], row[3]);
      const point = {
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
        skills: [],
        world: { x: worldX, y: worldY },
      };
      return point;
    });
    state.experienceMeta = data.experience;
    state.roleNames = data.roles;
    state.grades = data.grades;
    restore();
    buildCitySelect();
    bindUi();
    bindLayers();
    fillStats();
    renderSlices();
    ensureScene();
    resize();
    ensureZoom();
    // Слой объявляет себя один раз и дальше живёт атрибутом: разметка могла
    // прийти с любым `data-layer`, а описание и легенда обязаны совпадать.
    setLayer(mapEl.dataset.layer, false);
    applyFilters();
    fitMap(false);
    $("status").hidden = true;
    // Готовность объявляет `draw()` атрибутом `data-rendered` на <html> — это
    // тот же контракт, что читает внешний гейт рендера. Ниже — всё, без чего
    // первый кадр возможен, поэтому всё это идёт после него.
    restoreFromUrl();
    openFromHash();
    // Подложка — первая в очереди после кадра: пока она не встала, карта
    // показывает точки без контура страны, и на медленной сети этот разрыв
    // был бы виден секундами. Навыки и движок поиска ждут её: поиск до них
    // считает `rank`, а география ждать не умеет.
    paintBasemap().then(() => {
      loadSkills().then(loadEngine);
    });
    loadContacts();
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

/** Подложка — не на критическом пути: марки городов рисуются и без берега. */
function paintBasemap() {
  return fetch(asset("basemap.svg"))
    .then((response) => (response.ok ? response.text() : Promise.reject(new Error("basemap"))))
    .then((markup) => {
      const layer = $("basemap");
      layer.innerHTML = markup;
      const svg = layer.querySelector("svg");
      if (svg) {
        svg.setAttribute("width", String(state.meta.width));
        svg.setAttribute("height", String(state.meta.height));
      }
      // Камера уже стоит там, куда её поставил первый кадр: подложка обязана
      // встать под те же марки, а не под начало координат.
      if (view) positionBasemap(view);
      layer.dataset.painted = "1";
    })
    .catch((error) => console.warn("подложка не приехала:", error));
}

/* Подложка остаётся вектором: браузер растеризует её под текущий зум,
 * поэтому на любом приближении нет мыла. Марки над ней рисует `draw()`. */
function positionBasemap(transform) {
  const layer = $("basemap").firstElementChild;
  if (!layer) return;
  layer.style.transform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.k})`;
  // на городском зуме границы регионов только мешают: приглушаем их
  layer.style.opacity = String(Math.max(0.2, Math.min(1, 1 - (transform.k - 6) / 34)));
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

function barRow(label, value, ratio, tone) {
  const row = document.createElement("div");
  row.className = "bar-row";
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

  const maxSalary = Math.max(...(dynamics.roleMedians || []).map((row) => row[2] || 0), 1);
  const roleChart = $("role-chart");
  roleChart.textContent = "";
  for (const [label, count, median] of dynamics.roleMedians || []) {
    if (count < 10) continue;
    roleChart.append(
      barRow(label, median ? money(median) : t("chart.noSalaries"), median ? median / maxSalary : 0, "amber")
    );
  }

  const expChart = $("exp-chart");
  expChart.textContent = "";
  for (const [label, count, median] of dynamics.expMedians || []) {
    if (!count) continue;
    expChart.append(
      barRow(label, median ? money(median) : t("chart.noSalaries"), median ? median / maxSalary : 0, "blue")
    );
  }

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

// Жест панорамы идёт без подсказки: иначе она «прилипает» к пальцу.
let isPanning = false;
let hoverKey = "";
/** Город, который врезка показывает последним: без «прилипания» врезка
 *  мигала соседним городом, пока камера ещё летела обратно в «Всю Россию». */
let insetIndex = -1;
/** Камера летит: врезка не пересчитывает город по пути, иначе мигает. */
let flying = false;
let hotCard = null;

/** Панорама началась/кончилась: подложке нужен `will-change` только на жест. */
function setPanning(on) {
  isPanning = on;
  $("basemap").classList.toggle("panning", on);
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
  let left = px + 16;
  let top = py + 16;
  // У края карты подсказка переезжает на другую сторону курсора, а не
  // обрезается вьюпортом.
  if (left + box.width > width - 8) left = px - box.width - 16;
  if (top + box.height > height - 8) top = py - box.height - 16;
  tip.style.left = `${Math.round(Math.max(8, left))}px`;
  tip.style.top = `${Math.round(Math.max(8, top))}px`;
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

let frameId = 0;
function requestDraw() {
  if (frameId) return;
  frameId = requestAnimationFrame(() => {
    frameId = 0;
    draw();
  });
}

/* Кадр — это не только размер холста: с него считаются порог hexbin, раскладка
 * подписей, врезка и кадр зума. Поэтому resize пересобирает `frame` и заново
 * зажимает текущий вид в новый прямоугольник, а не только меняет width/height. */
function resize() {
  const rect = $("map-area").getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  width = rect.width;
  height = rect.height;
  if (state.meta) frame = projectFrame(state.meta, { w: width, h: height });
  if (zoomer) {
    zoomer.extent([
      [0, 0],
      [width, height],
    ]);
    zoomer.scaleExtent([minScale(), MAX_ZOOM]);
    if (view) svg.call(zoomer.transform, view);
    // Первый измеренный кадр может прийти позже `boot` (на узком экране
    // `.map-area` получает высоту после раскладки): без этого `view` остался бы
    // null и карта молча не нарисовалась бы ни разу.
    else fitMap(false);
  }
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
      const [x, y] = screenOf(city[2], city[1]);
      return {
        index: bucket.index,
        name: city[0],
        lat: city[1],
        lng: city[2],
        count: bucket.count,
        median,
        medianAll: city[4],
        screen: { x, y },
      };
    })
    .sort((a, b) => a.count - b.count);
}

/** Города в порядке «крупный вперёд» — для подписей, колец и клавиатуры. */
function cityOrder(cities = aggregateCities()) {
  return cities
    .slice()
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

  scene.hex
    .selectAll("path.hex")
    .data(bins, (bin) => `${bin.x.toFixed(1)},${bin.y.toFixed(1)}`)
    .join(
      (enter) => enter.append("path").attr("class", "hex"),
      (update) => update,
      (exit) => exit.remove()
    )
    .attr("d", (bin) => hexPath(bin.x, bin.y, cellRadius * 1.01))
    .attr("fill", "var(--data-cool)")
    .attr("fill-opacity", (bin) => hexAlpha(bin.n, peak).toFixed(3));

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

  group
    .selectAll("circle.spill")
    .data(named.filter((city) => isOverflow(city.count)), (city) => city.name)
    .join(
      (enter) => enter.append("circle").attr("class", "spill"),
      (update) => update,
      (exit) => exit.remove()
    )
    .attr("cx", (city) => city.screen.x)
    .attr("cy", (city) => city.screen.y)
    .attr("r", (city) => radius(city.count) + 4.5);

  const quiet = group
    .selectAll("circle.quiet-dot")
    .data(
      cities.filter((city) => !namedSet.has(city.name)),
      (city) => city.name
    )
    .join(
      (enter) => {
        const node = enter
          .append("circle")
          .attr("class", "quiet-dot")
          .attr("r", 2.6)
          .on("pointerenter", (event, city) => hoverCity(event, city))
          .on("pointermove", (event) => moveTip(event))
          .on("pointerleave", () => applyHover(null, 0, 0))
          .on("click", (event, city) => {
            event.stopPropagation();
            chooseCity(city.name);
          });
        node.append("title");
        return node;
      },
      (update) => update,
      (exit) => exit.remove()
    );

  quiet
    .attr("cx", (city) => city.screen.x)
    .attr("cy", (city) => city.screen.y)
    // Город без кольца тоже подсвечивается, когда его вакансия в фокусе списка:
    // иначе связка «карточка → карта» молчала бы у 69 городов из 81.
    .style("stroke", (city) => (isHotCity(city) ? "var(--data-warm)" : null))
    .style("stroke-width", (city) => (isHotCity(city) ? 2 : null))
    .select("title")
    .text(cityTitle);

  const rings = group
    .selectAll("g.city")
    .data(named, (city) => city.name)
    .join(
      (enter) => {
        const node = enter
          .append("g")
          .attr("class", "city")
          .on("pointerenter", (event, city) => hoverCity(event, city))
          .on("pointermove", (event) => moveTip(event))
          .on("pointerleave", () => applyHover(null, 0, 0))
          .on("click", (event, city) => {
            event.stopPropagation();
            chooseCity(city.name);
          });
        node.append("circle").attr("class", "ring");
        // Прозрачная мишень: по кольцу толщиной 1.2 px мышью не попасть.
        node.append("circle").attr("class", "city-target").attr("fill", "transparent");
        node.append("title");
        return node;
      },
      (update) => update,
      (exit) => exit.remove()
    );

  rings
    .attr("transform", (city) => `translate(${city.screen.x},${city.screen.y})`)
    .attr("data-city", (city) => city.name)
    .each(function (city) {
      const node = d3select(this);
      // Подсветка из списка и с курсора — inline-стилем: `stroke` в CSS
      // принадлежит `.ring`, атрибут его не перебьёт.
      const hot = isHotCity(city);
      node
        .select("circle.ring")
        .attr("r", radius(city.count))
        .style("stroke", hot ? "var(--data-warm)" : null)
        .style("stroke-width", hot ? 2 : null);
      node.select("circle.city-target").attr("r", Math.max(radius(city.count) + 4, 9));
      node.select("title").text(cityTitle(city));
    });
}

/* Вилка: размер кружка одинаковый — карта меряет только деньги. Полый кружок
 * (`salaryColor` вернул пустую строку) — «медианы нет», а не «дёшево». */
function drawCitySalary(cities) {
  const joined = scene.salary
    .selectAll("g.city")
    .data(cities, (city) => city.name)
    .join(
      (enter) => {
        const node = enter
          .append("g")
          .attr("class", "city")
          .on("pointerenter", (event, city) => hoverCity(event, city))
          .on("pointermove", (event) => moveTip(event))
          .on("pointerleave", () => applyHover(null, 0, 0))
          .on("click", (event, city) => {
            event.stopPropagation();
            chooseCity(city.name);
          });
        node.append("circle").attr("class", "dot");
        node.append("circle").attr("class", "city-target").attr("fill", "transparent");
        node.append("title");
        return node;
      },
      (update) => update,
      (exit) => exit.remove()
    );

  joined
    .attr("transform", (city) => `translate(${city.screen.x},${city.screen.y})`)
    .attr("data-city", (city) => city.name)
    .each(function (city) {
      const node = d3select(this);
      const fill = salaryColor(city.median);
      const hot = isHotCity(city);
      node
        .select("circle.dot")
        .classed("quiet-dot", !fill)
        .style("fill", fill || "none")
        .attr("r", SALARY_DOT_RADIUS)
        .attr("stroke", hot ? "var(--data-warm)" : fill ? "var(--map-stroke)" : "var(--map-border)")
        .attr("stroke-width", hot ? 2.5 : null);
      node.select("circle.city-target").attr("r", SALARY_DOT_RADIUS + 4);
      node.select("title").text(
        t("city.salaryTitle", { place: placeName(city.name), note: medianNote(city.median) }),
      );
    });
}

/* ---------- марки: вакансии и кластеры ---------- */

/** Точки вакансий — только на городском зуме; выше — дословно те же правила. */
function drawVacancies(showCities) {
  scene.points.style("display", showCities ? "none" : null);
  if (showCities) {
    scene.points.selectAll("g.vac").remove();
    return;
  }

  const cell = view.k > POINT_ZOOM ? 0 : 34;
  const markers = [];

  if (!cell) {
    for (const point of state.filtered) {
      // Выбранная вакансия рисуется ниже отдельной маркой: иначе на одном
      // месте две точки, и клик бьёт в нижнюю.
      if (point === state.selected) continue;
      const [x, y] = screenOf(point.lng, point.lat);
      if (x < -10 || y < -10 || x > width + 10 || y > height + 10) continue;
      markers.push({ key: `p:${point.id}`, x, y, r: 4.4, point });
    }
  } else {
    const bins = new Map();
    for (const point of state.filtered) {
      if (point === state.selected) continue;
      const [x, y] = screenOf(point.lng, point.lat);
      if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
      const key = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
      let bin = bins.get(key);
      if (!bin) {
        bin = { key, x: 0, y: 0, points: [] };
        bins.set(key, bin);
      }
      bin.x += x;
      bin.y += y;
      bin.points.push(point);
    }
    for (const bin of bins.values()) {
      bin.x /= bin.points.length;
      bin.y /= bin.points.length;
      if (bin.points.length === 1) {
        const [point] = bin.points;
        markers.push({ key: `p:${point.id}`, x: bin.x, y: bin.y, r: 4.4, point });
        continue;
      }
      markers.push({
        key: `k:${bin.key}`,
        x: bin.x,
        y: bin.y,
        r: 9 + Math.sqrt(bin.points.length) * 1.9,
        points: bin.points,
        cluster: true,
      });
    }
  }

  // Выбранная вакансия рисуется последней и поверх кластера: она — ответ на клик.
  if (state.selected) {
    const point = state.selected;
    const [x, y] = screenOf(point.lng, point.lat);
    markers.push({ key: `s:${point.id}`, x, y, r: 7, point, active: true });
  }

  const joined = scene.points
    .selectAll("g.vac")
    .data(markers, (marker) => marker.key)
    .join(
      (enter) => {
        const node = enter
          .append("g")
          .attr("class", "vac")
          .on("pointerenter", (event, marker) => hoverMarker(event, marker))
          .on("pointermove", (event) => moveTip(event))
          .on("pointerleave", () => applyHover(null, 0, 0))
          .on("click", (event, marker) => {
            event.stopPropagation();
            if (event.detail > 1) return;
            if (marker.cluster) zoomAt(2.2, marker.x, marker.y);
            else activatePoint(marker.point);
          });
        node.append("circle").attr("class", "dot");
        node.append("text").attr("class", "vac-count");
        node.append("title");
        return node;
      },
      (update) => update,
      (exit) => exit.remove()
    );

  joined
    .attr("transform", (marker) => `translate(${marker.x},${marker.y})`)
    .each(function (marker) {
      const node = d3select(this);
      const hot = marker.point ? isHotPoint(marker.point) : false;
      node
        .select("circle.dot")
        .attr("r", marker.r)
        .attr(
          "fill",
          marker.cluster
            ? "var(--data-mid)"
            : marker.active
              ? "var(--map-label)"
              : marker.point.mid
                ? "var(--data-warm)"
                : "var(--data-cool)"
        )
        .attr("fill-opacity", marker.cluster ? 0.9 : 1)
        .attr("stroke", marker.active || hot ? "var(--data-warm)" : "var(--map-stroke)")
        .attr("stroke-width", marker.active || hot ? 2.5 : 1.4);
      node
        .select("text.vac-count")
        .style("display", marker.cluster ? null : "none")
        .attr("text-anchor", "middle")
        .attr("dominant-baseline", "middle")
        .attr("font-size", 11)
        .attr("font-weight", 600)
        .attr("fill", "var(--map-label)")
        .text(marker.cluster ? num(marker.points.length) : "");
      node.select("title").text(
        marker.cluster
          ? t("tip.clickToZoom", { place: vacancies(marker.points.length) })
          : `${marker.point.name} · ${marker.point.company || "—"}`,
      );
    });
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
function pixelsPerKm(lat) {
  const [x0, y0] = screenOf(0, lat);
  const [x1, y1] = screenOf(0, lat + 0.0089932);
  return Math.hypot(x1 - x0, y1 - y0);
}

function drawDistanceRings(showCities) {
  const group = scene.rings;
  const index = state.city ? state.cities.findIndex((city) => city[0] === state.city) : -1;
  const points =
    showCities || index < 0 ? [] : state.filtered.filter((point) => point.city === index);
  if (!points.length) {
    group.selectAll("*").remove();
    return;
  }

  // Центр колец — центр города из справочника, а не среднее координат
  // вакансий: правило геокодинга доверяет адресу в пределах 1,5°, и центроид
  // мог уехать на десятки километров — тогда «5 км» на подписи врали бы.
  const lat = state.cities[index][1];
  const lng = state.cities[index][2];
  const [cx, cy] = screenOf(lng, lat);
  const perKm = pixelsPerKm(lat);

  const rings = [5, 15]
    .map((km) => ({ km, r: km * perKm }))
    .filter((ring) => ring.r >= 24 && ring.r <= Math.max(width, height));

  group
    .selectAll("g.ring-km")
    .data(rings, (ring) => ring.km)
    .join(
      (enter) => {
        const node = enter.append("g").attr("class", "ring-km");
        node.append("circle").attr("class", "ring").style("stroke-dasharray", "4 6");
        node.append("text").attr("class", "city-label").attr("text-anchor", "middle");
        return node;
      },
      (update) => update,
      (exit) => exit.remove()
    )
    .each(function (ring) {
      const node = d3select(this);
      node.select("circle.ring").attr("cx", cx).attr("cy", cy).attr("r", ring.r);
      node
        .select("text.city-label")
        .attr("x", cx)
        .attr("y", cy - ring.r - 3)
        .attr("font-size", 10)
        .attr("font-weight", 500)
        .text(t("ring.km", { km: ring.km }));
    });
}

/* ---------- подписи ---------- */

function drawLabels(cities, showCities) {
  if (!showCities) {
    scene.labels.selectAll("text.city-label").remove();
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

  scene.labels
    .selectAll("text.city-label")
    .data(placed, (label) => label.name)
    .join(
      (enter) =>
        enter
          .append("text")
          .attr("class", "city-label")
          .attr("dominant-baseline", "middle")
          .attr("font-family", "Rubik, system-ui, sans-serif"),
      (update) => update,
      (exit) => exit.remove()
    )
    .attr("x", (label) => label.x)
    .attr("y", (label) => label.y)
    .attr("text-anchor", (label) => label.anchor)
    .attr("font-size", 11)
    .attr("font-weight", (label) => label.weight)
    .text((label) => label.text);
}

/* ---------- фокус клавиатуры ---------- */

function clearFocus() {
  focusIndex = -1;
  scene?.focus.select("circle").attr("r", 0).attr("cx", -20).attr("cy", -20);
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
  const circle = scene.focus.select("circle");
  if (focusIndex < 0) {
    circle.attr("r", 0).attr("cx", -20).attr("cy", -20);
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
  circle.attr("cx", city.screen.x).attr("cy", city.screen.y).attr("r", ring);
}

/* ---------- врезка Москвы ---------- */

/* Врезка — второй кадр Москвы: 468 вакансий на 264 разные точки в общем кадре
 * выглядят одним кружком. Широта/долгота врезки — из плана, не из данных. */
const MOSCOW_BOX = { lonMin: 36.0, lonMax: 38.8, latMin: 55.15, latMax: 56.1 };
// Городок из одной-двух точек не должен схлопнуться в пиксель: у врезки есть
// минимальный охват, иначе лупа показывала бы пустую карточку.
const INSET_MIN_SPAN = { lon: 0.06, lat: 0.04 };
const INSET_PAD = 1.25;

/** Рамка врезки по точкам города: bbox с запасом и минимальным охватом. */
function cityBox(points) {
  let lonMin = Infinity;
  let lonMax = -Infinity;
  let latMin = Infinity;
  let latMax = -Infinity;
  for (const point of points) {
    lonMin = Math.min(lonMin, point.lng);
    lonMax = Math.max(lonMax, point.lng);
    latMin = Math.min(latMin, point.lat);
    latMax = Math.max(latMax, point.lat);
  }
  const lonSpan = Math.max(lonMax - lonMin, INSET_MIN_SPAN.lon) * INSET_PAD;
  const latSpan = Math.max(latMax - latMin, INSET_MIN_SPAN.lat) * INSET_PAD;
  const lonMid = (lonMin + lonMax) / 2;
  const latMid = (latMin + latMax) / 2;
  return {
    lonMin: lonMid - lonSpan / 2,
    lonMax: lonMid + lonSpan / 2,
    latMin: latMid - latSpan / 2,
    latMax: latMid + latSpan / 2,
  };
}

function drawInset(cities) {
  const group = scene.inset;
  group.selectAll("*").remove();
  // Врезка — привилегия широкого кадра (CSS тоже её гасит на ≤ 860): на узком
  // она съела бы четверть карты, а зум даёт тот же город крупно.
  if (width <= NARROW_WIDTH) return;
  const moscowIndex = state.cities.findIndex((city) => city[0] === "Москва");
  // Лупа следует за городом под курсором. На близком зуме кружков городов
  // нет — берём город наведённой вакансии или кластера, иначе врезка
  // «замерзала» на Москве, куда бы человек ни приблизился.
  let hovered = null;
  const hover = state.hover;
  if (hover?.type === "city") {
    hovered = hover.city;
  } else {
    const point = hover?.type === "point" ? hover.point : hover?.points?.[0] ?? null;
    if (point) hovered = cities.find((city) => city.index === point.city) ?? null;
  }
  // Без наведения близкий кадр показывает город, в который приблизились:
  // центр кадра и есть ответ на вопрос «что я сейчас рассматриваю». Город
  // «прилипает»: пока камера летит обратно, врезка не мигает соседним
  // городом — она меняется, только когда новый город заметно ближе.
  let viewed = null;
  if (!hovered && view && view.k >= CITY_ZOOM) {
    const current = cities.find((city) => city.index === insetIndex) ?? null;
    if (flying) {
      // Пока камера летит, город врезки не меняется: перелёт «Вся Россия»
      // иначе успевал мигнуть случайным городком под центром кадра.
      viewed = current;
    } else {
      const at = (city) => Math.hypot(city.screen.x - width / 2, city.screen.y - height / 2);
      let nearest = null;
      let nearestDistance = Infinity;
      for (const city of cities) {
        const distance = at(city);
        if (distance < nearestDistance) {
          nearestDistance = distance;
          nearest = city;
        }
      }
      if (!current) viewed = nearest;
      else if (nearest && nearest.index !== current.index && nearestDistance < at(current) * 0.6) viewed = nearest;
      else viewed = current;
      if (nearestDistance > Math.min(width, height) / 2 && viewed === nearest) viewed = null;
    }
  }
  // Выбранный город важнее «города в центре»: клик по городу ставит фильтр,
  // и лупа обязана остаться на нём, а не перескочить на соседний.
  const selectedIndex = state.city ? state.cities.findIndex((city) => city[0] === state.city) : -1;
  const selected = selectedIndex >= 0 ? cities.find((city) => city.index === selectedIndex) ?? null : null;
  const target = hovered ?? selected ?? viewed ?? cities.find((city) => city.index === moscowIndex) ?? null;
  if (!target) return;
  insetIndex = target.index;
  const points = state.filtered.filter((point) => point.city === target.index);
  if (!points.length) return;
  const bbox = target.index === moscowIndex ? MOSCOW_BOX : cityBox(points);

  // Правый борт, между колонкой инструментов сверху и легендой снизу: углы
  // заняты управлением, а море восточнее Камчатки — нет.
  const box = {
    x: Math.max(16, width - 264),
    y: Math.min(
      Math.max(146, Math.round(height * 0.32)),
      Math.max(146, height - 216 - 150)
    ),
    w: 200,
    h: 150,
  };
  const plot = { x: box.x + 8, y: box.y + 42, w: box.w - 16, h: box.h - 50 };
  const project = (lng, lat) => [
    plot.x + ((lng - bbox.lonMin) / (bbox.lonMax - bbox.lonMin)) * plot.w,
    plot.y + ((bbox.latMax - lat) / (bbox.latMax - bbox.latMin)) * plot.h,
  ];
  const bins = hexbins(
    points.map((point) => project(point.lng, point.lat)),
    13
  );
  const peak = bins.reduce((max, bin) => Math.max(max, bin.n), 1);

  svg
    .select("#inset-clip-rect")
    .attr("x", plot.x)
    .attr("y", plot.y)
    .attr("width", plot.w)
    .attr("height", plot.h)
    .attr("rx", 4);

  group
    .append("rect")
    .attr("class", "inset-card")
    .attr("x", box.x)
    .attr("y", box.y)
    .attr("width", box.w)
    .attr("height", box.h)
    .attr("rx", 8);
  group
    .append("text")
    .attr("class", "inset-title")
    .attr("x", box.x + 10)
    .attr("y", box.y + 20)
    .text(t("label.count", { name: placeName(target.name), count: num(target.count) }));
  group
    .append("text")
    .attr("class", "inset-sub")
    .attr("x", box.x + 10)
    .attr("y", box.y + 33)
    .text(t("inset.note"));
  group
    .append("rect")
    .attr("class", "inset-outline")
    .attr("x", plot.x)
    .attr("y", plot.y)
    .attr("width", plot.w)
    .attr("height", plot.h)
    .attr("rx", 4);

  group
    .append("g")
    .attr("clip-path", "url(#inset-clip)")
    .selectAll("path")
    .data(bins)
    .join("path")
    .attr("d", (bin) => hexPath(bin.x, bin.y, 13 / Math.sqrt(3) + 0.3))
    .attr("fill", "var(--data-cool)")
    .attr("fill-opacity", (bin) => (0.2 + 0.62 * (Math.log1p(bin.n) / Math.log1p(peak))).toFixed(3));

  // Выноска: без неё непонятно, что это за лупа в море и к чему она.
  // Город за кадром (панорама увели) — выноску не рисуем, иначе она уходит
  // в отрицательные координаты и торчит из угла.
  const onScreen =
    target.screen.x >= 0 &&
    target.screen.y >= 0 &&
    target.screen.x <= width &&
    target.screen.y <= height;
  if (!onScreen) return;
  const anchorX = box.x + box.w;
  const anchorY = box.y + box.h;
  const dx = anchorX - target.screen.x;
  const dy = anchorY - target.screen.y;
  const length = Math.hypot(dx, dy) || 1;
  const start = radius(target.count) + 6;
  group
    .insert("line", ":first-child")
    .attr("class", "leader")
    .attr("x1", target.screen.x + (dx / length) * start)
    .attr("y1", target.screen.y + (dy / length) * start)
    .attr("x2", anchorX)
    .attr("y2", anchorY);
}

/* ---------- легенда ---------- */

let legendSignature = "";

/* Легенда считается из тех же данных, что и слой: размеры — по городам,
 * максимум ячейки — фактический пик сетки, а не обещание «320 тыс.». */
function fillLegend(cities, peak) {
  const counts = cities
    .map((city) => city.count)
    .filter((count) => count > 0)
    .sort((a, b) => a - b);
  // Три опоры шкалы: самый маленький город, самый крупный из тех, кто ещё не
  // упёрся в предел радиуса, и максимум. Медиана по городам дала бы «1 и 1»:
  // в снимке больше половины городов — одна вакансия.
  const smallest = counts[0] ?? 1;
  const largest = counts.length ? counts[counts.length - 1] : 1;
  const uncapped = counts.filter((count) => !isOverflow(count)).pop() ?? smallest;
  const picks = [...new Set([smallest, uncapped, largest])].sort((a, b) => a - b);
  const signature = `${picks.join(",")}|${peak}`;
  if (signature === legendSignature) return;
  legendSignature = signature;

  const sizes = $("legend-sizes");
  if (sizes) {
    sizes.textContent = "";
    for (const count of picks) {
      const item = document.createElement("span");
      item.className = "size-item";
      const dot = document.createElement("i");
      const size = Math.round(2 * radius(count));
      dot.style.width = `${size}px`;
      dot.style.height = `${size}px`;
      const label = document.createElement("b");
      label.textContent = String(count);
      item.append(dot, label);
      sizes.append(item);
    }
  }

  const max = $("legend-max");
  if (max) max.textContent = num(peak);

  const alpha = $("legend-alpha");
  if (alpha) {
    alpha.textContent = "";
    for (let i = 0; i < 12; i += 1) {
      const step = document.createElement("i");
      step.style.opacity = hexAlpha(1 + (i * (peak - 1)) / 11, peak).toFixed(3);
      alpha.append(step);
    }
  }
}

/* ---------- кадр ---------- */

function draw() {
  if (!state.meta || !frame || !view) return;

  const cities = aggregateCities();
  const named = namedCities(cities);
  const showCities = view.k < CITY_ZOOM;
  const bins = hexbins(
    state.filtered.map((point) => screenOf(point.lng, point.lat)),
    width <= NARROW_WIDTH ? HEX_SIDE_NARROW : HEX_SIDE
  );

  const peak = drawHex(bins);
  scene.cities.style("display", showCities ? null : "none");
  if (showCities) {
    drawCityDensity(cities, named);
    drawCitySalary(cities);
  }
  drawVacancies(showCities);
  drawDistanceRings(showCities);
  drawLabels(cities, showCities);
  drawFocusRing(cities);
  drawInset(cities);
  fillLegend(cities, peak);

  // Карточка списка подсвечивает точку на карте; после зума её подсказка
  // должна стоять по новым координатам, а не там, где была до жеста.
  if (state.cardHover && !state.hover && !isPanning) showPointTip(state.cardHover);

  if (!document.documentElement.dataset.rendered) {
    document.documentElement.dataset.rendered = "1";
  }
}

/* ---------- слои ---------- */

const LAYER_NOTE = {
  density: "layer.density.note",
  salary: "layer.salary.note",
};

const LAYER_LIVE = {
  density: "layer.density.live",
  salary: "layer.salary.live",
};

function setLayer(layer, announce = true) {
  const next = layer === "salary" ? "salary" : "density";
  mapEl.dataset.layer = next;
  $("legend").dataset.layer = next;
  for (const button of document.querySelectorAll(".layers button")) {
    button.setAttribute("aria-pressed", String(button.dataset.layer === next));
  }
  mapEl.setAttribute("aria-label", t(next === "salary" ? "aria.salary" : "aria.density"));
  const note = $("layer-note");
  if (note) note.textContent = t(LAYER_NOTE[next]);
  clearFocus();
  requestDraw();
  if (announce) $("live").textContent = t(LAYER_LIVE[next]);
}

function bindLayers() {
  for (const button of document.querySelectorAll(".layers button")) {
    button.addEventListener("click", () => setLayer(button.dataset.layer));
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
    const distance = Math.hypot(px - city.screen.x, py - city.screen.y);
    const reach = Math.max(limit, radius(city.count) + 4);
    if (distance > reach || distance >= bestDistance) continue;
    best = city;
    bestDistance = distance;
  }
  return best;
}

/** Город выбран кликом или Enter: фильтр в URL, потом кадр на город. */
function chooseCity(name) {
  if (!name) return;
  state.city = name;
  $("city").value = name;
  applyFilters();
  syncQuery(true, "city");
  zoomToCity(name);
  // Клик мышью не оставляет фокус на карте, и Esc после выбора города не
  // срабатывал. Фокус на `#map` возвращает клавиатурный выход и заодно
  // сообщает скринридеру, где теперь находится пользователь.
  mapEl.focus({ preventScroll: true });
}

function onMapKeydown(event) {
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
  // id уезжает в data-атрибут: делегированный обработчик в analytics.ts читает
  // его и привязывает клик к вакансии, ничего не зная о `state`.
  outbound.dataset.vacancyId = String(point.id);
  // Фильтры карты едут в ссылку: иначе возврат «К карте» открывал пустую карту
    // и человек терял срез, к которому шёл (role/city/exp/min/max/sort).
    const from = location.search ? `?from=${encodeURIComponent(location.search)}` : "";
    $("d-note").href = `${base}vacancy/${point.id}/${from}`;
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
    moveTo({ x: point.world.x, y: point.world.y, scale: Math.max(state.camera.scale, 40) }, true);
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
    text.textContent = `${row.company || "—"} · ${row.name}`;
    label.append(box, text);
    pick.append(label);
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

  /* Жесты карты — колесо, пинч, панорама, двойной клик — живут в `d3.zoom`
     (см. `ensureZoom`). Здесь только то, чего d3 не делает: нажатие
     запоминается, чтобы отличить клик от конца панорамы, а клик по пустому
     месту снимает выбор вакансии. */
  mapEl.addEventListener("pointerdown", (event) => {
    press = { x: event.clientX, y: event.clientY, k: view?.k ?? 0 };
  });
  mapEl.addEventListener("click", (event) => {
    if (gestureMoved(event)) return;
    if (state.selected) clearSelection();
    // Клик рядом с городом — попадание: марка в 4 px не ловится пальцем, а
    // canvas-хит-тест до переноса брал `r + 4`. Марки глушат клик сами
    // (`stopPropagation`), поэтому сюда доходит только фон, сетка и кольца;
    // врезка — отдельная карточка, из неё город не выбираем.
    if (!view || view.k >= CITY_ZOOM || event.target.closest?.("#inset")) return;
    const rect = mapEl.getBoundingClientRect();
    const hit = nearestCity(event.clientX - rect.left, event.clientY - rect.top);
    if (hit) chooseCity(hit.name);
  });
  mapEl.addEventListener("pointerleave", () => applyHover(null, 0, 0));
  mapEl.addEventListener("keydown", onMapKeydown);

  mobile.addEventListener("change", () => setPanel(false));
  new ResizeObserver(resize).observe($("map-area"));
}

boot();
