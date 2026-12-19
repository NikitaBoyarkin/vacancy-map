/**
 * `/eda/` как дашборд: фильтры, группировка и сортировка пересчитывают все панели.
 *
 * Правила, которые важнее кода:
 *
 * 1. **Без JS страница остаётся отчётом.** HTML уже собран на сервере из того же
 *    `eda-model.ts`/`eda-render.ts`, поэтому скрипт не «включает» страницу, а
 *    заменяет её содержимое на срез по фильтру. Панель фильтров спрятана до
 *    этого момента: кнопки, которые ничего не делают, обещать нельзя.
 * 2. **Разрез живёт в адресе.** `?role=1&g=city&sort=median-desc` открывает ту
 *    же картину у другого человека. Пишем через `replaceState`: каждая галочка
 *    не должна становиться шагом истории.
 * 3. **Данные — те же файлы, что у карты.** `vacancies.json` — выборка,
 *    `skills.json` — канонические навыки из Python. Второй копии правил
 *    «что такое SQL» в браузере нет.
 */

import {
  DEFAULT_STATE,
  EMPTY_FILTERS,
  HIST_TOP,
  activeFilterCount,
  buildEdaQuery,
  buildView,
  isGroupAxis,
  isGroupSort,
  parseEdaParams,
  parseRows,
  type EdaRow,
  type EdaState,
  type EdaView,
  type Ranker,
  type RawPayload,
  type SkillsCache,
} from "../lib/eda-model";
import {
  renderCities,
  renderCompanies,
  renderCoverage,
  renderCuts,
  renderEmptyNotice,
  renderExperienceChart,
  renderExperienceNote,
  renderFilterCount,
  renderGroupsNote,
  renderGroupsTable,
  renderKpi,
  renderRoleFormatTable,
  renderSalaryChart,
  renderSkillsLead,
  renderSkillsMatrix,
  renderSkillsTop,
} from "../lib/eda-render";
import { compareTableCells } from "../lib/sort";
import { loadSearchEngine, orderOf } from "../lib/search-engine";
import { langFromPath } from "../i18n/lang";
import { fmtNumber } from "../i18n/format";
import { binder } from "../i18n/t";
import { edaClient } from "../i18n/dict/edaClient";
import { captureFiltersApplied } from "./analytics";

const base = import.meta.env.BASE_URL.replace(/\/?$/, "/");
const asset = (name: string) => `${base}assets/${name}`;

/**
 * Язык берётся из адреса, а не из разметки: один и тот же бандл обслуживает
 * `/eda/` и `/en/eda/`. `langFromPath` сам снимает `BASE_URL`, поэтому
 * поддиректория GitHub Pages ничего не ломает.
 */
const lang = langFromPath(window.location.pathname);
const t = binder(lang, edaClient);

const panel = document.querySelector<HTMLElement>("[data-eda-filters]");
const part = (name: string) => document.querySelector<HTMLElement>(`[data-eda-part="${name}"]`);

async function loadJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return (await response.json()) as T;
}

function pick<T extends Element>(selector: string): T | null {
  return panel?.querySelector<T>(selector) ?? null;
}

/* ---------- элементы управления ---------- */

const chips = {
  roles: [...(panel?.querySelectorAll<HTMLButtonElement>("[data-eda-role]") ?? [])],
  exp: [...(panel?.querySelectorAll<HTMLButtonElement>("[data-eda-exp]") ?? [])],
  formats: [...(panel?.querySelectorAll<HTMLButtonElement>("[data-eda-format]") ?? [])],
};
const citySelect = pick<HTMLSelectElement>("[data-eda-city]");
const companySelect = pick<HTMLSelectElement>("[data-eda-company]");
const queryInput = pick<HTMLInputElement>("[data-eda-query]");
const minInput = pick<HTMLInputElement>("[data-eda-min]");
const maxInput = pick<HTMLInputElement>("[data-eda-max]");
const salaryOnlyInput = pick<HTMLInputElement>("[data-eda-salary-only]");
const groupSelect = pick<HTMLSelectElement>("[data-eda-group]");
const sortSelect = pick<HTMLSelectElement>("[data-eda-sort]");
const resetButton = pick<HTMLButtonElement>("[data-eda-reset]");
const salaryLabel = pick<HTMLElement>("[data-eda-salary]");
const countLabel = pick<HTMLElement>("[data-eda-count]");
const emptyNotice = document.querySelector<HTMLElement>("[data-eda-empty]");

/* ---------- состояние ---------- */

let state: EdaState = parseEdaParams(location.search);
let rows: EdaRow[] = [];
let skills: SkillsCache | null = null;
/** Навыки перерисовываются, только когда их файл действительно пришёл. */
let skillsLoaded = false;
let roles: readonly string[] = [];
let experience: readonly string[] = [];
/** Запрос считает wasm-движок, когда он поднялся; до этого — `rank` в `eda-model`. */
let ranker: Ranker | undefined;

function setPart(name: string, html: string): void {
  const node = part(name);
  if (node) node.innerHTML = html;
}

function syncControls(): void {
  const { filters } = state;
  chips.roles.forEach((chip) => {
    chip.setAttribute("aria-pressed", String(filters.roles.includes(Number(chip.dataset.edaRole))));
  });
  chips.exp.forEach((chip) => {
    chip.setAttribute("aria-pressed", String(filters.exp.includes(Number(chip.dataset.edaExp))));
  });
  chips.formats.forEach((chip) => {
    chip.setAttribute("aria-pressed", String(filters.formats.includes(chip.dataset.edaFormat ?? "")));
  });
  // Кнопки поповера Base UI не хранят своё состояние: они читают aria-pressed
  // нативных chip-кнопок по этому сигналу (сброс, переход по URL, клик).
  panel?.dispatchEvent(new Event("eda:chip-sync"));
  // Нативный селект остаётся источником истины. Combobox-островки слушают
  // это событие: без него сброс и переход по URL меняли бы селект, но не поле
  // поиска Base UI. Обычный `change` здесь не годится — он применил бы фильтр
  // ещё раз и зациклил бы пересчёт.
  if (citySelect) {
    citySelect.value = filters.city;
    citySelect.dispatchEvent(new Event("eda:select-sync"));
  }
  if (companySelect) {
    companySelect.value = filters.company;
    companySelect.dispatchEvent(new Event("eda:select-sync"));
  }
  if (queryInput) queryInput.value = filters.query;
  if (minInput) minInput.value = String(filters.min);
  if (maxInput) maxInput.value = String(filters.max);
  if (salaryOnlyInput) salaryOnlyInput.checked = filters.salaryOnly;
  if (groupSelect) groupSelect.value = state.axis;
  if (sortSelect) sortSelect.value = state.sort;
  if (resetButton) resetButton.hidden = !filtered();

  if (salaryLabel) {
    const top = filters.max >= HIST_TOP;
    salaryLabel.textContent =
      !filters.min && top
        ? t("salary.any")
        : `${filters.min ? fmtNumber(lang, filters.min) : "0"} — ${
            top
              ? t("salary.andUp", { amount: fmtNumber(lang, HIST_TOP) })
              : fmtNumber(lang, filters.max)
          }`;
  }
}

/** Есть ли хоть один суженный фильтр — по нему показывается «Сбросить». */
function filtered(): boolean {
  return activeFilterCount(state.filters) > 0;
}

/* ---------- рендер ---------- */

function draw(): EdaView {
  const view = buildView(rows, state, { lang, roles, experience, skills, ranker });

  setPart("kpi", renderKpi(lang, view));
  setPart("salary", renderSalaryChart(lang, view));
  setPart("coverage", renderCoverage(lang, view));
  setPart("groups", renderGroupsTable(lang, view));
  setPart("groups-note", renderGroupsNote(lang, view));
  setPart("exp", renderExperienceChart(lang, view));
  setPart("exp-note", renderExperienceNote(lang, view));
  setPart("cuts", renderCuts(lang, view));
  setPart("format-role", renderRoleFormatTable(lang, view));
  setPart("companies", renderCompanies(lang, view));
  setPart("cities", renderCities(lang, view));

  // Навыки — единственная панель, которой нужен второй файл. Если он не
  // пришёл (старая сборка без `skills.json`), оставляем серверный HTML, а не
  // объявляем навыки отсутствующими.
  if (skillsLoaded) {
    setPart("skills-lead", renderSkillsLead(lang, view));
    setPart("skills-top", renderSkillsTop(lang, view));
    setPart("skills-matrix", renderSkillsMatrix(lang, view));
  }

  if (countLabel) countLabel.textContent = renderFilterCount(lang, view);
  if (emptyNotice) {
    const notice = renderEmptyNotice(lang, view);
    emptyNotice.textContent = notice;
    emptyNotice.hidden = !notice;
  }
  if (resetButton) resetButton.hidden = !filtered();

  bindTableSort();
  syncScrollHints();
  return view;
}

/**
 * Тень у края таблицы нужна только там, где есть куда скроллить. `.table-scroll`
 * рисует её всегда, и на широком экране, где таблица влезла целиком, она
 * выглядит обрезанным последним столбцом.
 */
function syncScrollHints(): void {
  for (const wrap of document.querySelectorAll<HTMLElement>(".page.eda .table-scroll")) {
    wrap.dataset.scrollable = wrap.scrollWidth > wrap.clientWidth + 1 ? "1" : "0";
  }
}

/**
 * Сортировка таблиц кликом по заголовку — прогрессивное улучшение поверх
 * серверного порядка. Слушатели вешаются заново после каждой перерисовки:
 * `innerHTML` создаёт новые узлы, и старые обработчики умирают вместе с ними.
 */
function bindTableSort(): void {
  for (const table of document.querySelectorAll<HTMLTableElement>(".page.eda table")) {
    const head = [...table.querySelectorAll<HTMLTableCellElement>("thead th")];
    const body = table.tBodies[0];
    if (!head.length || !body) continue;

    head.forEach((cell, index) => {
      const button = cell.querySelector<HTMLButtonElement>(".sort-btn");
      if (!button) return;
      button.addEventListener("click", () => {
        const type = cell.dataset.type === "number" ? "number" : "text";
        const dir = cell.getAttribute("aria-sort") === "ascending" ? -1 : 1;
        head.forEach((other) => other.removeAttribute("aria-sort"));
        cell.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
        const sorted = [...body.rows].sort((a, b) =>
          compareTableCells(
            a.cells[index]?.dataset.v ?? "",
            b.cells[index]?.dataset.v ?? "",
            type,
            dir,
          ),
        );
        body.append(...sorted);
      });
    });
  }
}

/* ---------- адрес и аналитика ---------- */

function syncUrl(): void {
  const query = buildEdaQuery(state, location.search);
  history.replaceState(null, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
}

function report(cause: string, view: EdaView): void {
  captureFiltersApplied({
    cause,
    city: state.filters.city,
    roles: state.filters.roles.map((index) => roles[index]),
    experience: state.filters.exp.map((index) => experience[index]),
    formats: state.filters.formats,
    salary_min: state.filters.min,
    salary_max: state.filters.max,
    salary_only: state.filters.salaryOnly,
    sort: state.sort,
    group: state.axis,
    query: state.filters.query.trim().slice(0, 80),
    results: view.total,
    total: view.grandTotal,
  });
}

function commit(cause: string): void {
  const view = draw();
  syncUrl();
  report(cause, view);
}

/**
 * Группировка и сортировка меняют только таблицу «Срез по группам», а она
 * живёт в разделе «Срезы». Если читатель нажал на селект, стоя на «Вилках»,
 * без этого видимая панель не менялась бы вовсе: таблица пересчиталась бы в
 * скрытой вкладке. Открываем раздел через его же ссылку — поведение вкладок
 * остаётся в одном месте (`section-tabs.ts`), а не дублируется здесь.
 */
function revealSlices(): void {
  const panel = part("groups")?.closest<HTMLElement>("[data-tab-panel]");
  if (!panel || !panel.hidden) return;
  document.querySelector<HTMLAnchorElement>('[data-tab="cuts"]')?.click();
}

/* ---------- события ---------- */

function toggle(list: number[], value: number): number[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function toggleText(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

/** Один путь переключения оси и для нативных кнопок, и для кнопок поповера. */
function applyChip(button: HTMLElement): void {
  if (button.dataset.edaRole !== undefined) {
    state.filters.roles = toggle(state.filters.roles, Number(button.dataset.edaRole));
  } else if (button.dataset.edaExp !== undefined) {
    state.filters.exp = toggle(state.filters.exp, Number(button.dataset.edaExp));
  } else if (button.dataset.edaFormat !== undefined) {
    state.filters.formats = toggleText(state.filters.formats, button.dataset.edaFormat ?? "");
  } else {
    return;
  }
  syncControls();
  commit("chip");
}

[...chips.roles, ...chips.exp, ...chips.formats].forEach((chip) => {
  chip.addEventListener("click", () => applyChip(chip));
});

/* Кнопки Base UI-поповера не вызывают `.click()` на нативных чипах: Base UI
   счёл бы такой клик «вне поповера» и закрыл его. Вместо этого они шлют своё
   событие, и состояние меняется тем же `applyChip`. */
panel?.addEventListener("eda:choice", (event) => {
  if (event.target instanceof HTMLElement) applyChip(event.target);
});

citySelect?.addEventListener("change", () => {
  state.filters.city = citySelect.value;
  commit("city");
});

companySelect?.addEventListener("change", () => {
  state.filters.company = companySelect.value;
  commit("company");
});

groupSelect?.addEventListener("change", () => {
  if (isGroupAxis(groupSelect.value)) state.axis = groupSelect.value;
  commit("group");
  revealSlices();
});

sortSelect?.addEventListener("change", () => {
  if (isGroupSort(sortSelect.value)) state.sort = sortSelect.value;
  commit("sort");
  revealSlices();
});

salaryOnlyInput?.addEventListener("change", () => {
  state.filters.salaryOnly = salaryOnlyInput.checked;
  commit("salary_only");
});

// Печать и ползунок — непрерывные действия: одно событие на паузу, а не на
// каждую букву и каждый пиксель.
let queryTimer: ReturnType<typeof setTimeout> | undefined;
queryInput?.addEventListener("input", () => {
  if (queryTimer) clearTimeout(queryTimer);
  queryTimer = setTimeout(() => {
    state.filters.query = queryInput.value;
    commit("search");
  }, 250);
});

let rangeTimer: ReturnType<typeof setTimeout> | undefined;
function onRange(): void {
  if (!minInput || !maxInput) return;
  let min = Number(minInput.value);
  let max = Number(maxInput.value);
  if (min > max) [min, max] = [max, min];
  state.filters.min = min;
  state.filters.max = max;
  if (rangeTimer) clearTimeout(rangeTimer);
  rangeTimer = setTimeout(() => {
    syncControls();
    commit("salary");
  }, 150);
}
minInput?.addEventListener("input", onRange);
maxInput?.addEventListener("input", onRange);

resetButton?.addEventListener("click", () => {
  state = {
    filters: { ...EMPTY_FILTERS, roles: [], exp: [], formats: [] },
    axis: DEFAULT_STATE.axis,
    sort: DEFAULT_STATE.sort,
  };
  syncControls();
  commit("reset");
});

/* ---------- старт ---------- */

// Ширина таблицы зависит от вьюпорта и вкладки: при смене размера или раздела
// подсказку о прокрутке пересчитываем, иначе она остаётся с прошлой ширины.
let resizeFrame = 0;
window.addEventListener("resize", () => {
  if (resizeFrame) cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    syncScrollHints();
  });
});

document.addEventListener("click", (event) => {
  const target = event.target;
  if (target instanceof Element && target.closest(".section-tab")) {
    requestAnimationFrame(syncScrollHints);
  }
});

async function start(): Promise<void> {
  const payload = await loadJson<RawPayload>(asset("vacancies.json"));
  rows = parseRows(payload);
  roles = payload.roles;
  experience = payload.experience;

  try {
    const cache = await loadJson<{ skills: SkillsCache }>(asset("skills.json"));
    skills = cache.skills;
    skillsLoaded = true;
  } catch {
    // Старая сборка без `skills.json`: панель навыков остаётся серверной.
    skills = null;
  }

  if (!rows.length) return;

  if (panel) {
    panel.hidden = false;
    const details = panel.querySelector<HTMLDetailsElement>("details");
    const wide = window.matchMedia("(min-width: 861px)");
    const syncOpen = () => {
      if (details) details.open = wide.matches;
    };
    wide.addEventListener("change", syncOpen);
    syncOpen();
  }

  syncControls();
  draw();

  // Движок поднимается после первого отчёта: пока его нет, запрос считает `rank`
  // (сборка индекса на каждый keystroke — 18 мс), после — тот же порядок из wasm.
  const engine = await loadSearchEngine(
    rows.map((row) => [
      row.name,
      row.company,
      row.city,
      [roles[row.role] ?? "", experience[row.exp] ?? "", row.format],
    ]),
  );
  if (!engine) return;
  ranker = (allRows, keep, query) =>
    orderOf(engine, allRows.length, (index) => keep(allRows[index], index), query).order.map(
      (index) => allRows[index],
    );
  draw();
}

void start().catch((error: unknown) => {
  // Данные не пришли — страница остаётся собранным отчётом, а не пустым экраном.
  console.debug(t("debug.off"), error);
});
