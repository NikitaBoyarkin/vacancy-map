// @ts-nocheck
/* Карта рынка аналитиков: подложка-растр из SVG, города-пузыри на дальнем
 * зуме, точки вакансий с кластеризацией на близком. Состояние фильтров,
 * выбранная вакансия и шортлист живут в URL и localStorage.
 *
 * Ported verbatim from the pre-Astro `docs/map.js`. Two things changed:
 * asset fetches resolve against `BASE_URL`, and every colour the canvas paints
 * is read from the theme tokens in `tokens.css`, so all three themes redraw.
 *
 * ponytail: untyped port of a 1000-line DOM controller | when: the map grows a
 * module boundary worth typing, this file gets an interface per data row.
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
import {
  MAX_COMPARE,
  MIN_COMPARE,
  buildCohorts,
  compareTable,
  salarySpan,
  toCsv,
} from "../lib/compare";
import { companiesWithContacts } from "../lib/contacts";
import { salaryStats } from "../lib/aggregates";
import {
  captureFiltersApplied,
  captureVacancyCardOpened,
  captureVacancySaved,
} from "./analytics";

const $ = (id) => document.getElementById(id);

/* Гейт рендера читает ровно два атрибута: `data-rendered` — карта дорисована,
 * `data-error` — скрипт упал. Без них пустой canvas и рабочий canvas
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
const fmt = new Intl.NumberFormat("ru-RU");
// Подпись даты рендерит сервер (`snapshotDate`); клиент её только читает.
const snapshotLabel = document.querySelector("[data-snapshot-label]")?.getAttribute("data-snapshot-label") ?? "";
const money = (value) => (value ? fmt.format(Math.round(value)) + "\u00a0₽" : "вилка не указана");
// Валюта приходит в кортеже индексом 15: 1695 EUR не должно печататься как ₽.
const moneyIn = (value, cur) =>
  value ? `${fmt.format(Math.round(value))}\u00a0${cur && cur !== "RUR" ? cur : "₽"}` : "вилка не указана";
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
};

const canvas = $("map");
const ctx = canvas.getContext("2d");
let width = 0;
let height = 0;
let dpr = 1;

/* ---------- палитра из токенов темы ---------- */

const rgb = (hex) => {
  const h = hex.replace("#", "").trim();
  return [
    parseInt(h.slice(0, 2), 16) || 0,
    parseInt(h.slice(2, 4), 16) || 0,
    parseInt(h.slice(4, 6), 16) || 0,
  ];
};

let ink = {
  stops: [rgb("#4ecdc4"), rgb("#5fd3c4"), rgb("#ffb84d")],
  stroke: "rgba(10,0,112,.78)",
  label: "#f8f2da",
  halo: "rgba(20,0,195,.9)",
  ring: "rgba(179,179,186,.34)",
  ringLabel: "rgba(179,179,186,.62)",
};

function readInk() {
  const css = getComputedStyle(document.documentElement);
  const v = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  ink = {
    stops: [
      rgb(v("--data-cool", "#4ecdc4")),
      rgb(v("--data-mid", "#5fd3c4")),
      rgb(v("--data-warm", "#ffb84d")),
    ],
    stroke: v("--map-stroke", "rgba(10,0,112,.78)"),
    label: v("--map-label", "#f8f2da"),
    halo: v("--map-label-halo", "rgba(20,0,195,.9)"),
    ring: v("--map-ring", "rgba(179,179,186,.34)"),
    ringLabel: v("--map-ring-label", "rgba(179,179,186,.62)"),
  };
}

/* ---------- проекция (совпадает с scripts/build_basemap.py) ---------- */

const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

function toWorld(lat, lng) {
  const m = state.meta;
  // Мировая подложка уже в −180…180; сдвиг +360 нужен только старому
  // кадру «Россия целиком», чтобы Чукотка не рвалась (флаг в map-meta.json).
  const lon = m.wrapLon === false ? lng : lng < 0 ? lng + 360 : lng;
  const x = ((lon - m.lonMin) / (m.lonMax - m.lonMin)) * m.width;
  const y = ((m.mercTop - mercator(lat)) / (m.mercTop - m.mercBottom)) * m.height;
  return { x, y };
}

const sx = (wx) => (wx - state.camera.x) * state.camera.scale + width / 2;
const sy = (wy) => (wy - state.camera.y) * state.camera.scale + height / 2;
const worldAt = (px, py) => ({
  x: state.camera.x + (px - width / 2) / state.camera.scale,
  y: state.camera.y + (py - height / 2) / state.camera.scale,
});

/* ---------- цвет по медианной вилке ---------- */

function salaryColor(value) {
  if (!value) return `rgb(${ink.stops[0].join(",")})`;
  const t = Math.max(0, Math.min(1, (value - 80000) / (320000 - 80000)));
  const stops = [
    [0, ink.stops[0]],
    [0.55, ink.stops[1]],
    [1, ink.stops[2]],
  ];
  let a = stops[0];
  let b = stops[stops.length - 1];
  for (let i = 0; i < stops.length - 1; i++) {
    if (t >= stops[i][0] && t <= stops[i + 1][0]) {
      a = stops[i];
      b = stops[i + 1];
      break;
    }
  }
  const k = b[0] === a[0] ? 0 : (t - a[0]) / (b[0] - a[0]);
  const channel = a[1].map((c, i) => Math.round(c + (b[1][i] - c) * k));
  return `rgb(${channel.join(",")})`;
}

/* ---------- камера ---------- */

/* Стартовый кадр — окно фокуса из меты (Россия): мировая подложка сама по
 * себе оставила бы точки кучкой в углу. Мир открывается зум-аутом. */
function fitWorld(animate) {
  const m = state.meta;
  const focus = m.focus;
  if (focus) {
    const a = toWorld(focus.latMin, focus.lonMin);
    const b = toWorld(focus.latMax, focus.lonMax);
    const spanX = Math.abs(b.x - a.x) || 1;
    const spanY = Math.abs(b.y - a.y) || 1;
    const scale = Math.min(width / (spanX * 1.06), height / (spanY * 1.06));
    moveTo({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, scale }, animate);
    return;
  }
  const scale = Math.min(width / m.width, height / m.height) * 0.92;
  moveTo({ x: m.width / 2, y: m.height / 2, scale }, animate);
}

function moveTo(target, animate) {
  if (!animate) {
    state.camera = { ...target };
    requestDraw();
    return;
  }
  const from = { ...state.camera };
  const start = performance.now();
  const duration = 460;
  cancelAnimationFrame(state.animation);
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    state.camera = {
      x: from.x + (target.x - from.x) * eased,
      y: from.y + (target.y - from.y) * eased,
      scale: from.scale * Math.pow(target.scale / from.scale, eased),
    };
    requestDraw();
    if (t < 1) state.animation = requestAnimationFrame(step);
  };
  state.animation = requestAnimationFrame(step);
}

function clampCamera() {
  const m = state.meta;
  // Нижняя граница — кадр «весь мир»: фиксированные 0.6 на узком экране
  // не давали отдалиться до планеты.
  const minScale = Math.max(0.15, Math.min(width / m.width, height / m.height) * 0.9);
  state.camera.scale = Math.max(minScale, Math.min(MAX_ZOOM, state.camera.scale));
  // Камера держит кадр внутри мира, пока зум это позволяет; когда мир уже
  // целиком влезает — центрируем его, а не оставляем пустоту с краю.
  const halfW = width / (2 * state.camera.scale);
  const halfH = height / (2 * state.camera.scale);
  state.camera.x =
    halfW * 2 >= m.width
      ? m.width / 2
      : Math.min(Math.max(state.camera.x, halfW), m.width - halfW);
  state.camera.y =
    halfH * 2 >= m.height
      ? m.height / 2
      : Math.min(Math.max(state.camera.y, halfH), m.height - halfH);
}

function zoomAt(factor, px = width / 2, py = height / 2) {
  const before = worldAt(px, py);
  state.camera.scale *= factor;
  clampCamera();
  const after = worldAt(px, py);
  state.camera.x += before.x - after.x;
  state.camera.y += before.y - after.y;
  clampCamera();
  requestDraw();
}

function zoomToCity(name, animate = true) {
  const city = state.cities.find((item) => item[0] === name);
  if (!city) return;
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
    const point = toWorld(city[1], city[2]);
    moveTo({ x: point.x, y: point.y, scale: Math.max(state.camera.scale, 40) }, animate);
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
    const [meta, data, stats, dynamics, contacts] = await Promise.all([
      fetch(asset("map-meta.json")).then((r) => r.json()),
      fetch(asset("vacancies.json")).then((r) => r.json()),
      fetch(asset("stats.json")).then((r) => r.json()),
      fetch(asset("dynamics.json")).then((r) => r.json()),
      // Необязательный файл: карта без контактов остаётся картой.
      fetch(asset("contacts.json"))
        .then((r) => (r.ok ? r.json() : { companies: {} }))
        .catch(() => ({ companies: {} })),
    ]);
    contactCompanies = companiesWithContacts(contacts);
    state.meta = meta;
    state.stats = stats;
    state.dynamics = dynamics;
    state.cities = data.cities;
    // `prepared` — поисковый индекс вакансии, собранный один раз: скоринг идёт
    // на каждый keystroke и не должен стеммить поля заново.
    state.points = data.vacancies.map((row) => {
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
        world: toWorld(row[3], row[4]),
      };
      point.prepared = prepare(point, {
        title: point.name,
        company: point.company,
        city: data.cities[point.city][0],
        // Подписи интерфейса, а не сырые индексы: «senior», «данные», «удалённо»
        // ищутся по тем словам, которые пользователь видит на чипах и в карточке.
        tags: [
          data.roles[point.role],
          data.experience[point.exp],
          point.workplace,
          point.grade >= 0 ? data.grades[point.grade] : "",
        ].filter(Boolean),
      });
      return point;
    });
    state.experienceMeta = data.experience;
    state.roleNames = data.roles;
    restore();
    buildCitySelect();
    bindUi();
    fillStats();
    renderSlices();
    await loadBasemap();
    resize();
    applyFilters();
    fitWorld(false);
    $("status").hidden = true;
    restoreFromUrl();
    openFromHash();
  } catch (error) {
    console.error(error);
    document.documentElement.dataset.error = error?.message ?? String(error);
    const status = $("status");
    status.textContent = "Не удалось загрузить данные карты";
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "text-button";
    retry.textContent = "Обновить";
    retry.addEventListener("click", () => location.reload());
    status.append(retry);
  }
}

async function loadBasemap() {
  const markup = await fetch(asset("basemap.svg")).then((response) => response.text());
  const layer = $("basemap");
  layer.innerHTML = markup;
  const svg = layer.querySelector("svg");
  if (svg) {
    svg.setAttribute("width", String(state.meta.width));
    svg.setAttribute("height", String(state.meta.height));
  }
}

/* Подложка остаётся вектором: браузер растеризует её под текущий зум,
 * поэтому на любом приближении нет мыла. Canvas над ней — только точки. */
function positionBasemap() {
  const svg = $("basemap").firstElementChild;
  if (!svg) return;
  const scale = state.camera.scale;
  const tx = width / 2 - state.camera.x * scale;
  const ty = height / 2 - state.camera.y * scale;
  svg.style.transform = `translate(${tx}px, ${ty}px) scale(${scale})`;
  // на городском зуме границы регионов только мешают: приглушаем их
  svg.style.opacity = String(Math.max(0.2, Math.min(1, 1 - (scale - 6) / 34)));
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
    .sort((a, b) => a[0].localeCompare(b[0], "ru"))
    .forEach((city) => {
      const option = document.createElement("option");
      option.value = city[0];
      option.textContent = `${city[0]} · ${city[3]}`;
      select.append(option);
    });
}

function fillStats() {
  const s = state.stats;
  $("s-total").textContent = fmt.format(s.total);
  $("s-median").textContent = money(s.median_salary);
  $("s-remote").textContent = s.remote_share + "%";
  $("s-moscow").textContent = s.moscow_share + "%";
  $("s-note").textContent = `Данные за ${snapshotLabel || s.generated}. Вилку указывают ${s.with_salary} из ${s.total} вакансий — медиана считается только по ним.`;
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

  $("slices-sub").textContent =
    `Снимок ${snapshotLabel || dynamics.generated}. Возраст считается по всем открытым вакансиям hh по тем же запросам, ` +
    `что и карта; медианы — по ${state.stats.with_salary} вакансиям, где указана вилка.`;

  const flow = dynamics.flow || [];
  const flowChart = $("flow-chart");
  flowChart.textContent = "";
  const maxShare = Math.max(...flow.map((row) => row.share), 1);
  for (const row of flow) {
    flowChart.append(
      barRow(row.label, `${fmt.format(row.count)} <small>· ${row.share}%</small>`, row.share / maxShare)
    );
  }
  if (flow.length) {
    const week = flow.slice(0, 3).reduce((sum, row) => sum + row.share, 0);
    $("flow-note").textContent =
      `Всего открыто ${fmt.format(dynamics.flowBase)} вакансий. За последнюю неделю опубликовано ${week}%, ` +
      `остальные висят дольше — рынок обновляется медленно.`;
  }

  const maxSalary = Math.max(...(dynamics.roleMedians || []).map((row) => row[2] || 0), 1);
  const roleChart = $("role-chart");
  roleChart.textContent = "";
  for (const [label, count, median] of dynamics.roleMedians || []) {
    if (count < 10) continue;
    roleChart.append(
      barRow(label, median ? money(median) : "нет вилок", median ? median / maxSalary : 0, "amber")
    );
  }

  const expChart = $("exp-chart");
  expChart.textContent = "";
  for (const [label, count, median] of dynamics.expMedians || []) {
    if (!count) continue;
    expChart.append(
      barRow(label, median ? money(median) : "нет вилок", median ? median / maxSalary : 0, "blue")
    );
  }

  const history = dynamics.history || [];
  if (history.length > 1) {
    $("history-block").hidden = false;
    const chart = $("history-chart");
    chart.textContent = "";
    const max = Math.max(...history.map((row) => row[1] || 0), 1);
    for (const [day, count] of history) {
      chart.append(barRow(day, fmt.format(count || 0), (count || 0) / max));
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
  fitWorld(true);
}

function applyFilters() {
  const query = state.query.trim();
  const pool = state.points.filter((point) => {
    if (state.exp.size && !state.exp.has(point.exp)) return false;
    if (state.roles.size && !state.roles.has(point.role)) return false;
    if (state.formats.size && ![...state.formats].some((word) => point.workplace.includes(word)))
      return false;
    if (state.salaryOnly && !point.mid) return false;
    if (!salaryMatches(point.mid, state.salaryMin, state.salaryMax)) return false;
    if (state.shortlistOnly && !state.saved.has(point.id)) return false;
    if (state.city && state.cities[point.city][0] !== state.city) return false;
    return true;
  });

  // Поиск — часть фильтра: в список и на карту попадают только совпадения, и
  // они отсортированы по силе совпадения, а не по порядку строк в JSON.
  state.tokens = [];
  state.corrected = "";
  if (query) {
    const ranked = rank(
      pool.map((point) => point.prepared),
      query,
    );
    state.tokens = ranked.tokens;
    state.corrected = ranked.corrected ?? "";
    state.filtered = ranked.items;
  } else {
    state.filtered = pool;
  }

  // Сортировка не спорит с поиском: «по совпадению» оставляет ранжирование
  // запроса как есть, остальные режимы явно переупорядочивают выборку.
  state.filtered = sortPoints(state.filtered, state.sort, sortContext());

  $("reset").hidden = !hasActiveFilters(state, query);
  $("clear-city").hidden = !state.city;
  $("counter").textContent = `${fmt.format(state.filtered.length)} из ${fmt.format(state.points.length)} вакансий`;
  state.listLimit = 20;
  renderList();
  requestDraw();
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
  appendMarked(sub, state.cities[point.city][0], state.tokens);
  if (state.saved.has(point.id)) sub.append(" · отложено");
  if (contactCompanies.has(point.company)) {
    const hr = document.createElement("span");
    hr.className = "card-hr";
    hr.textContent = "HR";
    hr.title = "У компании есть публичный HR-контакт";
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
    ? `${fmt.format(group.items.length)} · ${money(group.median)}`
    : fmt.format(group.items.length);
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
    note.textContent = `Показали по запросу «${state.corrected}».`;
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
    empty.textContent = state.query.trim()
      ? "Ничего не нашлось. Ищем по названию, компании, городу, роли, опыту и формату — попробуйте короче."
      : "Под эти фильтры не подошла ни одна вакансия.";
    // У пустого состояния должен быть шаг дальше; на мобиле панель с
    // собственным «Сбросить» закрыта, поэтому кнопка нужна здесь.
    if (hasActiveFilters(state, state.query.trim())) {
      const clear = document.createElement("button");
      clear.type = "button";
      clear.className = "text-button";
      clear.textContent = "Сбросить фильтры";
      clear.addEventListener("click", resetFilters);
      empty.append(" ", clear);
    }
    list.append(empty);
  }

  if (keep) list.querySelector(`[data-id="${keep}"]`)?.focus();
  $("result-count").textContent = fmt.format(state.filtered.length);
  if (!state.filtered.length) $("result-count").textContent = "0";
  $("more").hidden = !truncated;
}

/* ---------- подсказка на карте и связка со списком ---------- */

// Курсор над канвасом. Хранится, чтобы после пересборки маркеров (зум,
// панорама) hover можно было пересчитать по новым координатам.
let pointer = null;
let isPanning = false;
let hoverKey = "";
let tipSource = "pointer";
let hotCard = null;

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
  return point.from || point.to || point.mid ? salarySpan(point) : "вилка не указана";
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
  tipSource = "pointer";
  if (marker.type === "point") {
    const point = marker.point;
    fillTip(point.name, `${point.company || "—"} · ${state.cities[point.city][0]}`, tipPay(point));
  } else if (marker.type === "city") {
    fillTip(
      marker.city.name,
      `${fmt.format(marker.city.count)} вакансий`,
      `медиана ${money(marker.city.median)}`
    );
  } else {
    const points = marker.points || [];
    const mids = points
      .map((item) => item.mid)
      .filter(Boolean)
      .sort((a, b) => a - b);
    const median = mids.length ? mids[Math.floor(mids.length / 2)] : null;
    const cityName = points.length ? state.cities[points[0].city][0] : "";
    fillTip(
      `${fmt.format(points.length)} вакансий`,
      `${cityName} · клик приблизит`,
      median ? `медиана ${money(median)}` : ""
    );
  }
  placeTip(px, py);
}

function showPointTip(point) {
  tipSource = "card";
  fillTip(
    point.name,
    `${point.company || "—"} · ${state.cities[point.city][0]}`,
    tipPay(point)
  );
  placeTip(sx(point.world.x), sy(point.world.y));
}

function hideTip() {
  $("map-tip").hidden = true;
}

function applyHover(marker, px, py) {
  const key = markerKey(marker);
  if (key !== hoverKey) {
    hoverKey = key;
    state.hover = marker;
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

let frame = 0;
function requestDraw() {
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    draw();
  });
}

function resize() {
  const rect = $("map-area").getBoundingClientRect();
  width = rect.width;
  height = rect.height;
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  requestDraw();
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
      // рублям. Иначе пузырь города спорил с его же страницей `/city/`.
      const median = salaryStats(bucket.salaries)?.median ?? city[4];
      return {
        index: bucket.index,
        name: city[0],
        count: bucket.count,
        median,
        medianAll: city[4],
        world: toWorld(city[1], city[2]),
      };
    })
    .sort((a, b) => a.count - b.count);
}

/** Кольцо вокруг маркера под курсором или подсвеченного из списка. */
function drawHotRing(x, y, radius) {
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = `rgb(${ink.stops[2].join(",")})`;
  ctx.stroke();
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

function drawCities() {
  const cities = aggregateCities().slice().sort((a, b) => b.count - a.count);
  state.markers = [];

  // сначала кружки, потом подписи — иначе подпись перекроет соседний город
  for (const city of cities) {
    const x = sx(city.world.x);
    const y = sy(city.world.y);
    city.screen = { x, y, r: Math.min(38, 3 + Math.sqrt(city.count) * 1.55) };
    if (x < -80 || y < -80 || x > width + 80 || y > height + 80) continue;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.arc(x, y, city.screen.r, 0, Math.PI * 2);
    ctx.fillStyle = salaryColor(city.median);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = ink.stroke;
    ctx.stroke();
    if (isHotCity(city)) {
      ctx.beginPath();
      ctx.arc(x, y, city.screen.r + 4, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = `rgb(${ink.stops[2].join(",")})`;
      ctx.stroke();
    }
    state.markers.push({ x, y, r: Math.max(city.screen.r, 7), type: "city", city });
  }

  // подписи: сначала крупные города, каждый — в первое свободное место
  const boxes = cities
    .filter((city) => city.screen && city.screen.x > -60 && city.screen.x < width + 60)
    .map((city) => ({
      x1: city.screen.x - city.screen.r,
      y1: city.screen.y - city.screen.r,
      x2: city.screen.x + city.screen.r,
      y2: city.screen.y + city.screen.r,
    }));

  const overlaps = (box) =>
    boxes.some(
      (other) => other.x1 < box.x2 && other.x2 > box.x1 && other.y1 < box.y2 && other.y2 > box.y1
    );

  for (const city of cities) {
    if (!city.screen) continue;
    const { x, y, r } = city.screen;
    const major = city === cities[0] || city.count >= 12 || r >= 13;
    if (!major && r < 9) continue;

    const label = city.count >= 12 ? `${city.name} · ${city.count}` : city.name;
    ctx.font =
      city === cities[0]
        ? "600 12px Rubik, system-ui, sans-serif"
        : "500 11px Rubik, system-ui, sans-serif";
    const half = ctx.measureText(label).width / 2;
    const spots = [
      { dx: 0, dy: -r - 10, align: "center", box: [x - half, y - r - 20, x + half, y - r - 2] },
      { dx: 0, dy: r + 14, align: "center", box: [x - half, y + r + 4, x + half, y + r + 22] },
      { dx: r + 8, dy: 0, align: "left", box: [x + r + 6, y - 9, x + r + 12 + half * 2, y + 9] },
      { dx: -r - 8, dy: 0, align: "right", box: [x - r - 12 - half * 2, y - 9, x - r - 6, y + 9] },
    ];

    let placed = null;
    for (const spot of spots) {
      const box = { x1: spot.box[0], y1: spot.box[1], x2: spot.box[2], y2: spot.box[3] };
      if (box.x1 < 4 || box.x2 > width - 4 || box.y1 < 4 || box.y2 > height - 4) continue;
      if (overlaps(box)) continue;
      placed = { spot, box };
      break;
    }
    if (!placed && city === cities[0]) placed = { spot: spots[0], box: null };

    if (!placed) continue;
    const { spot } = placed;
    if (placed.box) boxes.push(placed.box);
    ctx.textAlign = spot.align;
    ctx.textBaseline = "middle";
    ctx.lineWidth = 3;
    ctx.strokeStyle = ink.halo;
    ctx.strokeText(label, x + spot.dx, y + spot.dy);
    ctx.fillStyle = ink.label;
    ctx.fillText(label, x + spot.dx, y + spot.dy);
  }
}

function drawPoints() {
  const cell = state.camera.scale > POINT_ZOOM ? 0 : 34;
  state.markers = [];

  if (!cell) {
    for (const point of state.filtered) {
      const x = sx(point.world.x);
      const y = sy(point.world.y);
      if (x < -10 || y < -10 || x > width + 10 || y > height + 10) continue;
      const active = state.selected === point;
      ctx.beginPath();
      ctx.arc(x, y, active ? 7 : 4.4, 0, Math.PI * 2);
      ctx.fillStyle = active ? ink.label : point.mid ? ink.stops[2] && `rgb(${ink.stops[2].join(",")})` : `rgb(${ink.stops[0].join(",")})`;
      ctx.fill();
      ctx.lineWidth = active ? 2.5 : 1.4;
      ctx.strokeStyle = active ? `rgb(${ink.stops[2].join(",")})` : ink.stroke;
      ctx.stroke();
      if (!active && isHotPoint(point)) drawHotRing(x, y, 8);
      state.markers.push({ x, y, r: active ? 10 : 6, type: "point", point });
    }
    return;
  }

  const bins = new Map();
  for (const point of state.filtered) {
    if (point === state.selected) continue;
    const x = sx(point.world.x);
    const y = sy(point.world.y);
    if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
    const key = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
    let bin = bins.get(key);
    if (!bin) {
      bin = { x: 0, y: 0, points: [] };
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
      ctx.beginPath();
      ctx.arc(bin.x, bin.y, 4.4, 0, Math.PI * 2);
      ctx.fillStyle = point.mid ? `rgb(${ink.stops[2].join(",")})` : `rgb(${ink.stops[0].join(",")})`;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = ink.stroke;
      ctx.stroke();
      if (isHotPoint(point)) drawHotRing(bin.x, bin.y, 8);
      state.markers.push({ x: bin.x, y: bin.y, r: 7, type: "point", point });
      continue;
    }
    const radius = 9 + Math.sqrt(bin.points.length) * 1.9;
    ctx.beginPath();
    ctx.arc(bin.x, bin.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${ink.stops[1].join(",")},.9)`;
    ctx.fill();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = ink.stroke;
    ctx.stroke();
    ctx.font = "600 11px Rubik, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = ink.halo;
    ctx.fillText(String(bin.points.length), bin.x, bin.y + 0.5);
    const cluster = { x: bin.x, y: bin.y, r: radius + 2, type: "cluster", points: bin.points };
    if (hoverKey === markerKey(cluster)) drawHotRing(bin.x, bin.y, radius + 4);
    state.markers.push(cluster);
  }

  if (state.selected) {
    const point = state.selected;
    const x = sx(point.world.x);
    const y = sy(point.world.y);
    ctx.beginPath();
    ctx.arc(x, y, 7, 0, Math.PI * 2);
    ctx.fillStyle = ink.label;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = `rgb(${ink.stops[2].join(",")})`;
    ctx.stroke();
    state.markers.push({ x, y, r: 10, type: "point", point });
  }
}

function unitsPerKm(lat) {
  const m = state.meta;
  const unitsPerDegree = m.width / (m.lonMax - m.lonMin);
  return unitsPerDegree / (111.32 * Math.cos((lat * Math.PI) / 180));
}

function drawRings() {
  // Средний центр видимых точек города — от него отсчитываем километры.
  let lat = 0;
  let lng = 0;
  let count = 0;
  for (const point of state.filtered) {
    if (!state.city || state.cities[point.city][0] !== state.city) continue;
    lat += point.lat;
    lng += point.lng;
    count += 1;
  }
  if (!count) return;
  lat /= count;
  lng /= count;
  const center = toWorld(lat, lng);
  const unit = unitsPerKm(lat);

  ctx.save();
  ctx.setLineDash([4, 6]);
  ctx.lineWidth = 1;
  ctx.font = "500 10px Rubik, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "bottom";
  for (const km of [5, 15]) {
    const radius = km * unit * state.camera.scale;
    if (radius < 24 || radius > Math.max(width, height)) continue;
    ctx.beginPath();
    ctx.arc(sx(center.x), sy(center.y), radius, 0, Math.PI * 2);
    ctx.strokeStyle = ink.ring;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = ink.ringLabel;
    ctx.fillText(`${km} км`, sx(center.x), sy(center.y) - radius - 3);
    ctx.setLineDash([4, 6]);
  }
  ctx.restore();
}

function draw() {
  if (!state.meta) return;
  ctx.clearRect(0, 0, width, height);
  positionBasemap();
  const showCities = state.camera.scale < CITY_ZOOM;
  $("legend-hint").textContent = showCities
    ? "Кружок — город, размер — число вакансий, цвет — медианная вилка"
    : "Точка — вакансия. Цвет: янтарный — есть вилка, синий — не указана";
  if (showCities) {
    drawCities();
  } else {
    drawRings();
    drawPoints();
  }
  // Маркеры пересобраны — сверяем hover с новыми координатами: после зума
  // или панорамы старый маркер указывал бы уже не туда.
  if (!isPanning) {
    if (pointer) applyHover(hitTest(pointer.x, pointer.y), pointer.x, pointer.y);
    else if (state.cardHover && tipSource === "card") showPointTip(state.cardHover);
  }
  if (!document.documentElement.dataset.rendered) {
    document.documentElement.dataset.rendered = "1";
  }
}

/* ---------- выбор вакансии ---------- */

function select(point, recenter) {
  state.selected = point;
  $("detail").classList.add("open");
  $("d-company").textContent = point.company || "Компания не указана";
  $("d-name").textContent = point.name;
  $("d-grade").textContent = state.experienceMeta[point.exp] || "";
  $("d-city").textContent = state.cities[point.city][0];
  $("d-workplace").textContent = point.workplace;
  $("d-date").textContent = point.published || "";
  $("d-salary").textContent =
    point.from || point.to
      ? `${point.from ? "от " + fmt.format(point.from) : ""}${point.from && point.to ? " " : ""}${point.to ? "до " + fmt.format(point.to) : ""}\u00a0₽`
      : "";
  const outbound = $("d-link");
  outbound.href = point.url || "#";
  // id уезжает в data-атрибут: делегированный обработчик в analytics.ts читает
  // его и привязывает клик к вакансии, ничего не зная о `state`.
  outbound.dataset.vacancyId = String(point.id);
  // Фильтры карты едут в ссылку: иначе возврат «К карте» открывал пустую карту
    // и человек терял срез, к которому шёл (role/city/exp/min/max/sort).
    const from = location.search ? `?from=${encodeURIComponent(location.search)}` : "";
    $("d-note").href = `${base}vacancy/${point.id}/${from}`;
  const saveButton = $("d-save");
  saveButton.setAttribute("aria-pressed", String(state.saved.has(point.id)));
  saveButton.querySelector("span").textContent = state.saved.has(point.id) ? "Отложено" : "Отложить";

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
      ? "любая"
      : `${fmt.format(state.salaryMin)} — ${top ? "500 000+" : fmt.format(state.salaryMax)}`;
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
    role: state.roleNames[point.role] ?? "другое",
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
  button.title = button.disabled ? "Отложите минимум две вакансии" : "Сравнить отложенные";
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
    empty.textContent =
      "Отложенных вакансий нет. Откройте вакансию на карте и нажмите «Отложить» — сравнение собирается из отложенных.";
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
    hint.textContent = `Отметьте минимум ${MIN_COMPARE} вакансии — до ${MAX_COMPARE} в одной таблице.`;
    wrap.append(hint);
    return;
  }

  // Когорта считается по всему снимку, а не по фильтрам карты: перцентиль
  // должен отвечать «относительно рынка», а не «относительно текущей выборки».
  const lines = compareTable(chosen, buildCohorts(state.points.map(toCompareRow)));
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
  corner.textContent = "Метрика";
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
  const blob = new Blob([`﻿${toCsv(compare.rows, compare.lines)}`], {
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

  // Enter открывает лучший результат, стрелка уводит фокус в список, Escape
  // сначала чистит запрос и только потом отпускает поле.
  $("search").addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      const first = $("list").querySelector(".card");
      if (!first) return;
      event.preventDefault();
      first.focus();
    } else if (event.key === "Enter") {
      $("list").querySelector(".card")?.click();
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (state.query) clearQuery();
      else event.target.blur();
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
    else fitWorld(true);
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

  $("clear-city").addEventListener("click", () => {
    state.city = "";
    $("city").value = "";
    applyFilters();
  });

  $("more").addEventListener("click", () => {
    state.listLimit += 30;
    renderList();
  });

  $("detail-close").addEventListener("click", () => {
    clearSelection();
    canvas.focus();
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
      $("d-share").title = "Ссылка скопирована";
    } catch {
      $("d-share").title = "Не удалось скопировать";
    }
  });

  $("zoom-in").addEventListener("click", () => zoomAt(1.6));
  $("zoom-out").addEventListener("click", () => zoomAt(1 / 1.6));
  $("fit").addEventListener("click", () => fitWorld(true));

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
  // site nav on every page. This file only repaints its canvas on `data-theme`.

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
        canvas.focus();
      }
      return;
    }
    if (document.activeElement !== canvas) return;
    const step = 60 / state.camera.scale;
    const moves = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    if (moves[event.key]) {
      state.camera.x += moves[event.key][0];
      state.camera.y += moves[event.key][1];
      clampCamera();
      requestDraw();
      event.preventDefault();
    } else if (event.key === "+" || event.key === "=") {
      zoomAt(1.3);
      event.preventDefault();
    } else if (event.key === "-") {
      zoomAt(1 / 1.3);
      event.preventDefault();
    } else if (event.key === "Home") {
      fitWorld(true);
      event.preventDefault();
    } else if (event.key === "Enter") {
      const marker = state.hover ?? centeredMarker();
      if (marker) {
        activate(marker);
        event.preventDefault();
      }
    }
  });

  /* двойной клик — зум к точке под курсором */
  canvas.addEventListener("dblclick", (event) => {
    const rect = canvas.getBoundingClientRect();
    zoomAt(2.2, event.clientX - rect.left, event.clientY - rect.top);
  });

  mobile.addEventListener("change", () => setPanel(false));
  new ResizeObserver(resize).observe($("map-area"));

  /* колесо: зум к курсору */
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      zoomAt(Math.exp(-event.deltaY * 0.0016), event.clientX - rect.left, event.clientY - rect.top);
    },
    { passive: false }
  );

  /* перетаскивание с инерцией */
  let drag = null;
  let inertia = 0;
  // Слой подложки поднимается только на время жеста и выбега.
  const setPanning = (on) => {
    isPanning = on;
    $("basemap").classList.toggle("panning", on);
    if (on) hideTip();
  };
  canvas.addEventListener("pointerdown", (event) => {
    canvas.setPointerCapture(event.pointerId);
    setPanning(true);
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      vx: 0,
      vy: 0,
      moved: false,
      time: performance.now(),
    };
    cancelAnimationFrame(inertia);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) {
      hoverAt(event);
      return;
    }
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
    state.camera.x -= dx / state.camera.scale;
    state.camera.y -= dy / state.camera.scale;
    clampCamera();
    const now = performance.now();
    const dt = Math.max(1, now - drag.time);
    drag.vx = (dx / dt) * 1000;
    drag.vy = (dy / dt) * 1000;
    drag.time = now;
    drag.x = event.clientX;
    drag.y = event.clientY;
    requestDraw();
  });

  const endDrag = (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const { moved, vx, vy } = drag;
    drag = null;
    if (!moved) {
      setPanning(false);
      hitAt(event);
      return;
    }
    let last = performance.now();
    let velocityX = vx;
    let velocityY = vy;
    const glide = (now) => {
      const dt = Math.min(40, now - last);
      last = now;
      state.camera.x -= (velocityX * dt) / 1000 / state.camera.scale;
      state.camera.y -= (velocityY * dt) / 1000 / state.camera.scale;
      const damping = Math.pow(0.94, dt / 16);
      velocityX *= damping;
      velocityY *= damping;
      if (Math.abs(velocityX) < 4 && Math.abs(velocityY) < 4) {
        clampCamera();
        requestDraw();
        setPanning(false);
        return;
      }
      requestDraw();
      inertia = requestAnimationFrame(glide);
    };
    if (Math.abs(vx) > 40 || Math.abs(vy) > 40) inertia = requestAnimationFrame(glide);
    else setPanning(false);
  };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  canvas.addEventListener("pointerleave", () => {
    canvas.style.cursor = "";
    pointer = null;
    applyHover(null, 0, 0);
  });

  // Смена темы меняет и подложку (CSS-переменные в SVG), и цвета канваса.
  new MutationObserver(() => {
    readInk();
    requestDraw();
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
}

function hitTest(px, py) {
  let best = null;
  let bestDistance = Infinity;
  for (const marker of state.markers) {
    const distance = Math.hypot(px - marker.x, py - marker.y);
    if (distance <= marker.r + 4 && distance < bestDistance) {
      best = marker;
      bestDistance = distance;
    }
  }
  return best;
}

function hoverAt(event) {
  const rect = canvas.getBoundingClientRect();
  pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  const marker = hitTest(pointer.x, pointer.y);
  canvas.style.cursor = marker ? "pointer" : "";
  applyHover(marker, pointer.x, pointer.y);
}

/** Маркер ближе всех к центру карты — для Enter без наведения. */
function centeredMarker() {
  let best = null;
  let bestDistance = Infinity;
  for (const marker of state.markers) {
    const distance = Math.hypot(marker.x - width / 2, marker.y - height / 2);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = marker;
    }
  }
  return bestDistance <= 140 ? best : null;
}

function activate(marker) {
  if (marker.type === "point") {
    captureVacancyCardOpened(
      {
        id: marker.point.id,
        name: marker.point.name,
        company: marker.point.company,
        city: state.cities[marker.point.city]?.[0],
        role: state.roleNames[marker.point.role],
        workplace: marker.point.workplace,
      },
      "marker",
    );
    select(marker.point, false);
  } else if (marker.type === "cluster") {
    zoomAt(2.2, marker.x, marker.y);
  } else if (marker.type === "city") {
    zoomToCity(marker.city.name);
  }
}

function hitAt(event) {
  const rect = canvas.getBoundingClientRect();
  const px = event.clientX - rect.left;
  const py = event.clientY - rect.top;
  const marker = hitTest(px, py);
  if (!marker) {
    if (state.selected) clearSelection();
    return;
  }
  activate(marker);
}

readInk();
boot();
