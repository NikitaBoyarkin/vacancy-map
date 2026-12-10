/**
 * Интерактивные срезы `/eda/`: строки снимка → фильтры → модель всех панелей.
 *
 * Всё здесь — чистые функции: ни DOM, ни `fs`, ни `astro:content`. Один и тот
 * же модуль импортирует страница (серверный рендер) и `src/scripts/eda.ts`
 * (пересчёт в браузере), поэтому «числа до клика» и «числа после клика»
 * считает один код, а не два. Тест `tests/eda-model.test.ts` сверяет модель с
 * закоммиченным `eda.json`: слой не имеет права разойтись с `data/eda.py`.
 *
 * Три правила дороже остальных:
 *   - пороги те же, что в `data/eda.py`: срез меньше пяти вакансий не
 *     показывается, медиана меньше трёх вилок не считается. Иначе один дорогой
 *     «тимлид» рисует график, которого рынок не поддерживает;
 *   - валюта — одна ось: в вилку идёт только `RUR`, иначе `mid` = `null`;
 *   - фильтр вилки не сужает выборку, пока диапазон полный: `0 — 500 000+`
 *     значит «показывай всех», а не «показывай только тех, у кого вилка есть».
 *     Это правило живёт в `salaryMatches`, второй его копии здесь нет.
 *
 * На четвёртом правиле держится перевод. Роль, опыт, формат и город — значения
 * снимка (поиск и фильтры сравнивают их как есть), но читателю они показываются
 * подписями: поэтому `BuildContext.lang` доезжает до подписей срезов и групп, а
 * `applyFilters` по-прежнему получает исходные значения. Название компании и
 * название вакансии не переводятся никогда — это текст работодателя.
 */

import { SALARY_TOP, salaryMatches } from "./filters";
import { prepare, rank } from "./search";
import { fmtDate } from "../i18n/format";
import { binder } from "../i18n/t";
import { eda } from "../i18n/dict/eda";
import { cityLabel, experienceLabel, roleLabel, workplaceLabel } from "../i18n/vocabulary";
import type { Lang } from "../i18n/lang";

/** Срез не публикуется, если в нём меньше вакансий. */
export const MIN_CELL = 5;
/** Медиана не считается по одной-двум вилкам. */
export const MIN_MEDIAN = 3;
/** Шаг гистограммы вилок. */
export const HIST_STEP = 25_000;
/** Потолок шкалы: всё, что выше, — последний бин и оценка снизу. Один и тот же
 *  потолок у ползунка вилки и у гистограммы: две константы разошлись бы молча. */
export const HIST_TOP = SALARY_TOP;

/** Порядок форматов: тот же, что в срезах `data/eda.py`. */
export const FORMATS = ["офис", "удалённо", "гибрид", "не указан"] as const;

/* ------------------------------------------------------------------ */
/* вход                                                                */
/* ------------------------------------------------------------------ */

/**
 * `public/assets/vacancies.json` — компактный каталог: вакансии лежат
 * массивами, а не объектами. Индексы зафиксированы `data/build_web.py`:
 * 0 id, 1 название, 2 город, 5 компания, 8 середина вилки, 10 формат,
 * 11 ссылка, 12 дата, 13 роль, 14 опыт, 15 валюта.
 */
export interface RawPayload {
  generated: string;
  roles: string[];
  experience: string[];
  cities: (readonly unknown[])[];
  vacancies: (readonly unknown[])[];
}

export interface EdaRow {
  id: number;
  name: string;
  city: string;
  cityIndex: number;
  company: string;
  /** Середина вилки в рублях; `null`, если вилки нет или валюта не RUR. */
  mid: number | null;
  /** Индекс роли в `payload.roles`. */
  role: number;
  /** Индекс опыта в `payload.experience`. */
  exp: number;
  /** Канонический формат: «удалённо» / «гибрид» / «офис» / «не указан». */
  format: string;
  published: string;
  url: string;
}

const asText = (value: unknown): string =>
  typeof value === "string" ? value : value == null ? "" : String(value);

const asNumber = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? value : Number.NaN;

/**
 * Формат из поля `workplace`. Смешанное объявление («удалённо / гибрид»)
 * получает один формат по приоритету удалёнки, гибрида, офиса — ровно так же,
 * как это делает `format_of` в `data/eda.py`. Иначе одна вакансия попала бы в
 * два среза и знаменатель разошёлся бы с числителем.
 */
export function formatOf(workplace: string): string {
  const low = workplace.toLowerCase();
  if (low.includes("удалённо")) return "удалённо";
  if (low.includes("гибрид")) return "гибрид";
  if (low.includes("офис")) return "офис";
  return "не указан";
}

export function parseRows(payload: RawPayload): EdaRow[] {
  const rows: EdaRow[] = [];
  for (const raw of payload.vacancies) {
    const cityIndex = asNumber(raw[2]);
    const currency = asText(raw[15]);
    const mid = asNumber(raw[8]);
    const role = asNumber(raw[13]);
    const exp = asNumber(raw[14]);
    rows.push({
      id: asNumber(raw[0]),
      name: asText(raw[1]),
      cityIndex,
      city: asText(payload.cities[cityIndex]?.[0]) || "Не указан",
      company: asText(raw[5]),
      mid: currency === "RUR" && Number.isFinite(mid) && mid > 0 ? mid : null,
      role: Number.isInteger(role) && role >= 0 ? role : 0,
      exp: Number.isInteger(exp) && exp >= 0 ? exp : 0,
      format: formatOf(asText(raw[10])),
      published: asText(raw[12]),
      url: asText(raw[11]),
    });
  }
  return rows;
}

/* ------------------------------------------------------------------ */
/* фильтры                                                             */
/* ------------------------------------------------------------------ */

export interface EdaFilters {
  /** Пустой массив — «все». */
  roles: number[];
  exp: number[];
  formats: string[];
  /** Пустая строка — «все города». */
  city: string;
  /** Пустая строка — «все компании». */
  company: string;
  query: string;
  min: number;
  max: number;
  salaryOnly: boolean;
}

export const EMPTY_FILTERS: EdaFilters = {
  roles: [],
  exp: [],
  formats: [],
  city: "",
  company: "",
  query: "",
  min: 0,
  max: HIST_TOP,
  salaryOnly: false,
};

/** Сколько осей сужено — по этому числу показывается кнопка «Сбросить». */
export function activeFilterCount(filters: EdaFilters): number {
  let count = 0;
  if (filters.roles.length) count += 1;
  if (filters.exp.length) count += 1;
  if (filters.formats.length) count += 1;
  if (filters.city) count += 1;
  if (filters.company) count += 1;
  if (filters.query.trim()) count += 1;
  if (filters.salaryOnly) count += 1;
  if (filters.min > 0 || filters.max < HIST_TOP) count += 1;
  return count;
}

/**
 * Подписи осей для поискового индекса: роль и опыт в строке — индексы, а искать
 * надо по словам карточки. `/eda/` передаёт их из снимка; тест, которому подписи
 * не нужны, может их не передавать.
 */
export type FilterLabels = {
  roles?: readonly string[];
  experience?: readonly string[];
};

/**
 * Кто считает запрос по суженному набору. По умолчанию — `rank` из `search.ts`:
 * так считает сборка страницы, где wasm нет. В браузере `/eda/` подставляет
 * wasm-движок, чтобы не собирать поисковый индекс заново на каждый keystroke.
 */
export type Ranker = (
  rows: readonly EdaRow[],
  keep: (row: EdaRow, index: number) => boolean,
  query: string,
  labels: FilterLabels,
) => readonly EdaRow[];

/** Пресет ранкера по умолчанию: индекс на суженный набор + `rank`. */
const rankRows: Ranker = (rows, keep, query, labels) => {
  const narrowed = rows.filter(keep);
  // Запрос идёт тем же ранкером, что и на карте: подстрока по «название +
  // компания» не находила ни город («москва» — ноль), ни несколько слов
  // («аналитик удалённо»), ни опечатку.
  const index = narrowed.map((row) =>
    prepare(row, {
      title: row.name,
      company: row.company,
      city: row.city,
      tags: [
        labels.roles?.[row.role] ?? "",
        labels.experience?.[row.exp] ?? "",
        row.format,
      ],
    }),
  );
  return rank(index, query).items;
};

/** Предикат сужения: чипы, город, компания, вилка. Запрос сюда не входит. */
function matcher(filters: EdaFilters): (row: EdaRow, index: number) => boolean {
  return (row) => {
    if (filters.roles.length && !filters.roles.includes(row.role)) return false;
    if (filters.exp.length && !filters.exp.includes(row.exp)) return false;
    if (filters.formats.length && !filters.formats.includes(row.format)) return false;
    if (filters.city && row.city !== filters.city) return false;
    if (filters.company && row.company !== filters.company) return false;
    if (filters.salaryOnly && row.mid === null) return false;
    if (!salaryMatches(row.mid, filters.min, filters.max)) return false;
    return true;
  };
}

export function applyFilters(
  rows: readonly EdaRow[],
  filters: EdaFilters,
  labels: FilterLabels = {},
  ranker: Ranker = rankRows,
): readonly EdaRow[] {
  const keep = matcher(filters);
  const query = filters.query.trim();
  // Отбор без запроса — чистое сужение по чипам и ползунку.
  if (!query) return rows.filter(keep);
  return ranker(rows, keep, query, labels);
}

/* ------------------------------------------------------------------ */
/* квантили и распределение                                            */
/* ------------------------------------------------------------------ */

/**
 * Округление как в Python: половина уходит к чётному. `Math.round(2.5)` даёт 3
 * и разводит один и тот же квантиль с `data/eda.py` на единицу.
 */
export function roundHalfEven(value: number): number {
  if (!Number.isFinite(value)) return value;
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

/** Один знак после запятой тем же округлением, что `round(x, 1)` в Python. */
export function round1(value: number): number {
  return roundHalfEven(value * 10) / 10;
}

/** Перцентиль с линейной интерполяцией — та же формула, что `pct` в `eda.py`. */
export function pct(values: readonly number[], share: number): number | null {
  if (!values.length) return null;
  const ordered = [...values].sort((a, b) => a - b);
  const position = (ordered.length - 1) * share;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  const value = ordered[low] + (ordered[high] - ordered[low]) * (position - low);
  return roundHalfEven(value);
}

export interface SalaryBlock {
  n: number;
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
}

export function salaryBlock(values: readonly number[]): SalaryBlock {
  return {
    n: values.length,
    p10: pct(values, 0.1),
    p25: pct(values, 0.25),
    p50: pct(values, 0.5),
    p75: pct(values, 0.75),
    p90: pct(values, 0.9),
  };
}

/** `[начало, конец, число]`; последний бин открыт сверху и держит потолок. */
export type HistBin = [number, number | null, number];

export function histogram(values: readonly number[]): HistBin[] {
  const bins: HistBin[] = [];
  for (let start = 0; start < HIST_TOP; start += HIST_STEP) {
    const end = start + HIST_STEP;
    bins.push([start, end, values.filter((value) => value >= start && value < end).length]);
  }
  bins.push([HIST_TOP, null, values.filter((value) => value >= HIST_TOP).length]);
  return bins;
}

export interface Coverage {
  total: number;
  withFork: number;
  share: number;
  ceiling: number;
  atCeiling: number;
  ceilingShare: number;
  actualMax: number | null;
  medianIsLowerBound: boolean;
}

export function coverageBlock(rows: readonly EdaRow[]): Coverage {
  const forks = rows.filter((row): row is EdaRow & { mid: number } => row.mid !== null);
  const atCeiling = forks.filter((row) => row.mid === HIST_TOP).length;
  return {
    total: rows.length,
    withFork: forks.length,
    share: rows.length ? round1((100 * forks.length) / rows.length) : 0,
    ceiling: HIST_TOP,
    atCeiling,
    ceilingShare: forks.length ? round1((100 * atCeiling) / forks.length) : 0,
    actualMax: forks.length ? Math.max(...forks.map((row) => row.mid)) : null,
    medianIsLowerBound: atCeiling > forks.length / 2,
  };
}

/** Корреляция Пирсона, округлённая до трёх знаков; `null`, если она не определена. */
export function pearson(xs: readonly number[], ys: readonly number[]): number | null {
  if (xs.length < 2 || xs.length !== ys.length) return null;
  const meanX = xs.reduce((sum, value) => sum + value, 0) / xs.length;
  const meanY = ys.reduce((sum, value) => sum + value, 0) / ys.length;
  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let index = 0; index < xs.length; index += 1) {
    const dx = xs[index] - meanX;
    const dy = ys[index] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }
  if (varX === 0 || varY === 0) return null;
  return roundHalfEven((cov / Math.sqrt(varX * varY)) * 1000) / 1000;
}

export interface ExperiencePoint {
  label: string;
  n: number;
  median: number | null;
  atMax: number;
  lowerBound: boolean;
}

export function experienceCurve(
  rows: readonly EdaRow[],
  experience: readonly string[],
  lang: Lang,
): { points: ExperiencePoint[]; r: number | null } {
  const mids = rows.filter((row) => row.mid !== null).map((row) => row.mid as number);
  const top = mids.length ? Math.max(...mids) : null;
  const points = experience.map((label, index) => {
    const values = rows
      .filter((row) => row.exp === index && row.mid !== null)
      .map((row) => row.mid as number);
    const atMax = top === null ? 0 : values.filter((value) => value === top).length;
    return {
      label: experienceLabel(lang, label),
      n: values.length,
      median: values.length >= MIN_MEDIAN ? pct(values, 0.5) : null,
      atMax,
      lowerBound: values.length > 0 && atMax > values.length / 2,
    };
  });
  const paid = rows.filter((row): row is EdaRow & { mid: number } => row.mid !== null);
  return {
    points,
    r: pearson(
      paid.map((row) => row.exp),
      paid.map((row) => row.mid),
    ),
  };
}

/* ------------------------------------------------------------------ */
/* срезы: группы, роли, опыт, формат, компании, города                 */
/* ------------------------------------------------------------------ */

export interface CutRow {
  label: string;
  n: number;
  withSalary: number;
  p25: number | null;
  p50: number | null;
  p75: number | null;
}

/**
 * Срез по ключу: строки короче `MIN_CELL` пропускаются целиком, медианы при
 * `withSalary < MIN_MEDIAN` не считаются (`null`, а не ноль).
 */
export function salaryCut(
  rows: readonly EdaRow[],
  key: (row: EdaRow) => string,
  labels: readonly string[],
): CutRow[] {
  const out: CutRow[] = [];
  for (const label of labels) {
    const group = rows.filter((row) => key(row) === label);
    if (group.length < MIN_CELL) continue;
    const salaries = group
      .filter((row) => row.mid !== null)
      .map((row) => row.mid as number);
    out.push({
      label,
      n: group.length,
      withSalary: salaries.length,
      p25: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.25) : null,
      p50: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.5) : null,
      p75: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.75) : null,
    });
  }
  return out;
}

export type GroupAxis = "role" | "exp" | "format" | "city" | "company" | "day";

/**
 * Оси группировки — только значения: подпись зависит от языка, поэтому живёт
 * в словаре (`AXIS_KEYS` → `dict/eda.ts`), а не рядом с данными. Массив
 * объектов с русской подписью заставлял бы селект и низ таблицы брать строку
 * из двух источников.
 */
export const GROUP_AXES: readonly GroupAxis[] = ["role", "exp", "format", "city", "company", "day"];

/** Ключи словаря для подписей осей: `t(AXIS_KEYS[axis])`. */
export const AXIS_KEYS = {
  role: "axis.role",
  exp: "axis.exp",
  format: "axis.format",
  city: "axis.city",
  company: "axis.company",
  day: "axis.day",
} as const satisfies Record<GroupAxis, keyof typeof eda.ru>;

export function isGroupAxis(value: string): value is GroupAxis {
  return (GROUP_AXES as readonly string[]).includes(value);
}

export type GroupSort = "n" | "median-desc" | "median-asc" | "cover" | "name";

/** Сортировки среза — по тому же правилу: значение здесь, подпись в словаре. */
export const GROUP_SORTS: readonly GroupSort[] = ["n", "median-desc", "median-asc", "cover", "name"];

/** Ключи словаря для подписей сортировок: `t(SORT_KEYS[sort])`. */
export const SORT_KEYS = {
  n: "sort.n",
  "median-desc": "sort.median-desc",
  "median-asc": "sort.median-asc",
  cover: "sort.cover",
  name: "sort.name",
} as const satisfies Record<GroupSort, keyof typeof eda.ru>;

export function isGroupSort(value: string): value is GroupSort {
  return (GROUP_SORTS as readonly string[]).includes(value);
}

export interface GroupRow extends CutRow {
  key: string;
  /** Доля вакансий группы с вилкой, %. */
  cover: number;
  /** Вилок в группе — знаменатель доли топ-работодателя. */
  forks: number;
  /** Концентрация не считается при группировке по компании: топ-работодатель
   *  группы — она сама, и 100% там ничего не значат. */
  concentration: boolean;
  top: string;
  topForks: number;
  topShare: number;
  withoutForks: number;
  medianWithout: number | null;
  /** Топ-работодатель держит больше 30% вилок: разрыв может быть его прайсом. */
  warning: boolean;
  /** Больше половины вилок — один работодатель: медиана не рыночная. */
  majority: boolean;
  /** Медиана без топ-работодателя сдвигается на 10%+ — срез всё равно нельзя
   *  читать как ставку рынка. */
  material: boolean;
  order: number | string;
}

interface GroupContext {
  roles: readonly string[];
  experience: readonly string[];
  /**
   * Язык подписей группы. Роль, опыт, формат и город приходят из данных
   * русскими значениями; на английской странице они обязаны читаться по-английски,
   * а название компании остаётся как написал работодатель.
   */
  lang: Lang;
}

/** Подписи групп, которых нет в данных: их берём из словаря, а не из снимка. */
type GroupLabelKey = "group.other" | "group.noExperience" | "group.noCompany" | "group.noDate";

/** Ключ, подпись и порядок группы для одной вакансии. */
function describeGroup(
  row: EdaRow,
  axis: GroupAxis,
  ctx: GroupContext,
  t: (key: GroupLabelKey) => string,
): { key: string; label: string; order: number | string } {
  switch (axis) {
    case "role": {
      const role = ctx.roles[row.role];
      return {
        key: String(row.role),
        label: role === undefined ? t("group.other") : roleLabel(ctx.lang, role),
        order: row.role,
      };
    }
    case "exp": {
      const experience = ctx.experience[row.exp];
      return {
        key: String(row.exp),
        label:
          experience === undefined ? t("group.noExperience") : experienceLabel(ctx.lang, experience),
        order: row.exp,
      };
    }
    case "format":
      return {
        key: row.format,
        label: workplaceLabel(ctx.lang, row.format),
        order: (FORMATS as readonly string[]).indexOf(row.format),
      };
    case "city":
      return { key: row.city, label: cityLabel(ctx.lang, row.city), order: row.city };
    case "company": {
      const name = row.company || t("group.noCompany");
      return { key: name, label: name, order: name };
    }
    case "day":
      return {
        key: row.published || "unknown",
        label: row.published
          ? /^\d{4}-\d{2}-\d{2}$/.test(row.published)
            ? fmtDate(ctx.lang, row.published)
            : t("group.noDate")
          : t("group.noDate"),
        order: row.published,
      };
  }
}

/**
 * Строки среза по выбранной оси. Работодатель, вилки и медиана «без него» —
 * те же величины, что считает `employer_concentration` в `eda.py`: именно они
 * отвечают на вопрос «не держится ли разрез на одном работодателе».
 */
export function groupRows(
  rows: readonly EdaRow[],
  axis: GroupAxis,
  ctx: GroupContext,
): GroupRow[] {
  const buckets = new Map<string, { label: string; order: number | string; items: EdaRow[] }>();
  // Один словарь на проход, а не на строку: `groupRows` вызывается на каждое
  // движение фильтра и обходит весь срез.
  const t = binder(ctx.lang, eda);
  for (const row of rows) {
    const { key, label, order } = describeGroup(row, axis, ctx, t);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { label, order, items: [] };
      buckets.set(key, bucket);
    }
    bucket.items.push(row);
  }

  const out: GroupRow[] = [];
  // При группировке по компании «топ-работодатель» — сама группа: доля всегда
  // 100%, и предупреждение «больше 30%» срабатывало бы на каждой строке.
  const concentration = axis !== "company";
  for (const [key, bucket] of buckets) {
    const { items } = bucket;
    if (items.length < MIN_CELL) continue;
    const forks = items.filter((row): row is EdaRow & { mid: number } => row.mid !== null);
    const salaries = forks.map((row) => row.mid);
    const counts = new Map<string, number>();
    if (concentration) {
      for (const row of forks) counts.set(row.company, (counts.get(row.company) ?? 0) + 1);
    }
    // Топ-работодатель: чаще всех; при равенстве — тот, кто встретился раньше
    // (тот же порядок, что у `Counter.most_common` в Python).
    let top = "";
    let topForks = 0;
    for (const [company, count] of counts) {
      if (count > topForks) {
        top = company;
        topForks = count;
      }
    }
    const without = concentration
      ? forks.filter((row) => row.company !== top).map((row) => row.mid)
      : [];
    const median = salaries.length >= MIN_MEDIAN ? pct(salaries, 0.5) : null;
    const medianWithout = without.length >= MIN_MEDIAN ? pct(without, 0.5) : null;
    const topShare = forks.length && concentration ? round1((100 * topForks) / forks.length) : 0;
    out.push({
      key,
      label: bucket.label,
      order: bucket.order,
      n: items.length,
      withSalary: salaries.length,
      cover: round1((100 * salaries.length) / items.length),
      p25: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.25) : null,
      p50: median,
      p75: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.75) : null,
      forks: forks.length,
      concentration,
      top,
      topForks,
      topShare,
      withoutForks: without.length,
      medianWithout,
      warning: concentration && topShare > 30,
      majority: concentration && topForks > forks.length / 2,
      material:
        concentration &&
        Boolean(median && medianWithout && Math.abs(medianWithout / median - 1) >= 0.1),
    });
  }
  return orderGroups(out, axis);
}

/**
 * Порядок по умолчанию: роли и опыт — каноническим списком, дата — от свежих,
 * города, компании и форматы — от больших групп к малым. Алфавит здесь читался
 * бы хуже: «Москва» с 380 вакансиями уезжала бы в середину.
 */
function orderGroups(rows: readonly GroupRow[], axis: GroupAxis): GroupRow[] {
  const list = [...rows];
  if (axis === "role" || axis === "exp" || axis === "format") {
    list.sort((a, b) => Number(a.order) - Number(b.order) || a.label.localeCompare(b.label, "ru"));
  } else if (axis === "day") {
    list.sort((a, b) => String(b.order).localeCompare(String(a.order)));
  } else {
    list.sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, "ru"));
  }
  return list;
}

/** Сортировка среза выбранным ключом. Пустая медиана — в конец в обе стороны. */
export function sortGroups(rows: readonly GroupRow[], sort: GroupSort): GroupRow[] {
  const list = [...rows];
  const byName = (a: GroupRow, b: GroupRow) => a.label.localeCompare(b.label, "ru");
  const byMedian = (dir: 1 | -1) => (a: GroupRow, b: GroupRow) => {
    if (a.p50 === null && b.p50 === null) return byName(a, b);
    if (a.p50 === null) return 1;
    if (b.p50 === null) return -1;
    if (a.p50 === b.p50) return byName(a, b);
    return (a.p50 - b.p50) * dir;
  };
  switch (sort) {
    case "n":
      return list.sort((a, b) => b.n - a.n || byName(a, b));
    case "median-desc":
      return list.sort(byMedian(-1));
    case "median-asc":
      return list.sort(byMedian(1));
    case "cover":
      return list.sort((a, b) => b.cover - a.cover || b.n - a.n);
    case "name":
      return list.sort(byName);
  }
}

export interface CompanyRow {
  name: string;
  n: number;
  withSalary: number;
  median: number | null;
}

/**
 * Работодатели и их медианы. `total` — сколько компаний в выборке вообще, а
 * `top10Share` — какая доля вакансий приходится на десять крупнейших: без
 * этого числа топ-таблица выглядит как портрет рынка, хотя описывает его край.
 */
export function companyCuts(rows: readonly EdaRow[], limit = 15): {
  total: number;
  top: CompanyRow[];
  top10Share: number;
} {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.company) continue;
    counts.set(row.company, (counts.get(row.company) ?? 0) + 1);
  }
  const ordered = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const top = ordered.slice(0, limit).map(([name, n]) => {
    const paid = rows
      .filter((row) => row.company === name && row.mid !== null)
      .map((row) => row.mid as number);
    return {
      name,
      n,
      withSalary: paid.length,
      median: paid.length >= MIN_MEDIAN ? pct(paid, 0.5) : null,
    };
  });
  const top10 = ordered.slice(0, 10).reduce((sum, [, n]) => sum + n, 0);
  return {
    total: counts.size,
    top,
    top10Share: rows.length ? round1((100 * top10) / rows.length) : 0,
  };
}

export interface CityRow {
  name: string;
  n: number;
  withSalary: number;
  median: number | null;
}

/** Города с пятью и более вакансиями, от больших к малым. */
export function cityCuts(rows: readonly EdaRow[]): CityRow[] {
  const buckets = new Map<string, EdaRow[]>();
  for (const row of rows) {
    const bucket = buckets.get(row.city);
    if (bucket) bucket.push(row);
    else buckets.set(row.city, [row]);
  }
  const out: CityRow[] = [];
  for (const [name, items] of buckets) {
    if (items.length < MIN_CELL) continue;
    const salaries = items.filter((row) => row.mid !== null).map((row) => row.mid as number);
    out.push({
      name,
      n: items.length,
      withSalary: salaries.length,
      median: salaries.length >= MIN_MEDIAN ? pct(salaries, 0.5) : null,
    });
  }
  return out.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name, "ru"));
}

/** Пары «роль × формат»: ячейка меньше пяти вакансий не показывается. */
export function formatRoleCuts(
  rows: readonly EdaRow[],
  roles: readonly string[],
): { role: string; format: string; n: number }[] {
  const counts = new Map<string, { role: string; format: string; n: number }>();
  for (const row of rows) {
    const role = roles[row.role] ?? "другое";
    const key = `${row.role}\u0000${row.format}`;
    const cell = counts.get(key);
    if (cell) cell.n += 1;
    else counts.set(key, { role, format: row.format, n: 1 });
  }
  return [...counts.values()]
    .filter((cell) => cell.n >= MIN_CELL)
    .sort(
      (a, b) =>
        roles.indexOf(a.role) - roles.indexOf(b.role) || a.format.localeCompare(b.format, "ru"),
    );
}

/* ------------------------------------------------------------------ */
/* навыки                                                              */
/* ------------------------------------------------------------------ */

export type SkillsCache = Record<string, string[]>;

export interface SkillsBlock {
  available: boolean;
  withSkills: number;
  total: number;
  top: { name: string; n: number; share: number }[];
  roles: string[];
  roleTotals: Record<string, number>;
  matrix: { name: string; cells: { role: string; n: number; share: number }[] }[];
}

/**
 * Навыки из карточек. Знаменатель — вакансии с заполненным списком, а не весь
 * снимок: пустая карточка значит «не указали», а не «навык не нужен». Доли
 * внутри роли считаются от заполненных карточек роли — так же, как в
 * `skills_block` (`data/eda.py`). Канонизацию синонимов делает Python и кладёт
 * результат в `public/assets/skills.json`: словарь имён живёт в одном месте.
 */
export function skillsBlock(
  rows: readonly EdaRow[],
  skills: SkillsCache | null,
  roles: readonly string[],
): SkillsBlock {
  const empty: SkillsBlock = {
    available: false,
    withSkills: 0,
    total: rows.length,
    top: [],
    roles: [],
    roleTotals: {},
    matrix: [],
  };
  if (!skills) return empty;

  const overall = new Map<string, number>();
  const roleSkill = new Map<string, Map<string, number>>();
  const roleTotal = new Map<string, number>();
  let tagged = 0;
  for (const row of rows) {
    const names = skills[String(row.id)] ?? [];
    if (!names.length) continue;
    const role = roles[row.role] ?? "другое";
    tagged += 1;
    roleTotal.set(role, (roleTotal.get(role) ?? 0) + 1);
    for (const name of names) {
      overall.set(name, (overall.get(name) ?? 0) + 1);
      let perRole = roleSkill.get(name);
      if (!perRole) {
        perRole = new Map();
        roleSkill.set(name, perRole);
      }
      perRole.set(role, (perRole.get(role) ?? 0) + 1);
    }
  }
  if (!tagged) return empty;

  const matrixRoles = roles.filter((role) => (roleTotal.get(role) ?? 0) >= MIN_CELL);
  const ordered = [...overall.entries()].sort((a, b) => b[1] - a[1]);
  const matrixSkills = ordered.slice(0, 12).map(([name]) => name);
  return {
    available: true,
    withSkills: tagged,
    total: rows.length,
    top: ordered.slice(0, 20).map(([name, n]) => ({
      name,
      n,
      share: round1((100 * n) / tagged),
    })),
    roles: matrixRoles,
    roleTotals: Object.fromEntries(matrixRoles.map((role) => [role, roleTotal.get(role) ?? 0])),
    matrix: matrixSkills.map((name) => ({
      name,
      cells: matrixRoles.map((role) => {
        const n = roleSkill.get(name)?.get(role) ?? 0;
        return {
          role,
          n,
          share: round1((100 * n) / (roleTotal.get(role) ?? 1)),
        };
      }),
    })),
  };
}

/* ------------------------------------------------------------------ */
/* состояние в адресе                                                  */
/* ------------------------------------------------------------------ */

export interface EdaState {
  filters: EdaFilters;
  axis: GroupAxis;
  sort: GroupSort;
}

export const DEFAULT_STATE: EdaState = {
  filters: EMPTY_FILTERS,
  axis: "role",
  sort: "n",
};

function listOf(params: URLSearchParams, key: string): string[] {
  return (params.get(key) || "").split(",").filter(Boolean);
}

function numberList(params: URLSearchParams, key: string): number[] {
  return [...new Set(listOf(params, key).map(Number).filter(Number.isInteger))];
}

function numberParam(params: URLSearchParams, key: string, fallback: number): number {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(Math.max(value, 0), HIST_TOP);
}

/**
 * Состояние из адреса. Мусор не роняет страницу: неизвестная ось откатывается
 * к роли, неизвестная сортировка — к числу вакансий, перевёрнутая вилка
 * меняется местами (пользователь прислал `min=200000&max=100000`).
 */
export function parseEdaParams(search: string): EdaState {
  const params = new URLSearchParams(search);
  let min = numberParam(params, "min", 0);
  let max = numberParam(params, "max", HIST_TOP);
  if (min > max) [min, max] = [max, min];
  return {
    filters: {
      roles: numberList(params, "role"),
      exp: numberList(params, "exp"),
      formats: listOf(params, "fmt").filter((value) => (FORMATS as readonly string[]).includes(value)),
      city: params.get("city") ?? "",
      company: params.get("company") ?? "",
      query: params.get("q") ?? "",
      min,
      max,
      salaryOnly: params.get("salaryOnly") === "1",
    },
    axis: isGroupAxis(params.get("g") ?? "") ? (params.get("g") as GroupAxis) : "role",
    sort: isGroupSort(params.get("sort") ?? "") ? (params.get("sort") as GroupSort) : "n",
  };
}

/**
 * Строка запроса из состояния. Дефолты вычищаются, чтобы адрес не носил
 * `?role=&exp=&min=0`; чужие параметры (utm) сохраняются — функция не выкидывает
 * то, чего сама не ставила.
 */
export function buildEdaQuery(state: EdaState, existing = ""): string {
  const params = new URLSearchParams(existing);
  const set = (key: string, value: string) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  const { filters } = state;
  set("role", filters.roles.join(","));
  set("exp", filters.exp.join(","));
  set("fmt", filters.formats.join(","));
  set("city", filters.city);
  set("company", filters.company);
  set("q", filters.query.trim());
  set("min", filters.min > 0 ? String(filters.min) : "");
  set("max", filters.max < HIST_TOP ? String(filters.max) : "");
  set("salaryOnly", filters.salaryOnly ? "1" : "");
  set("g", state.axis === "role" ? "" : state.axis);
  set("sort", state.sort === "n" ? "" : state.sort);
  return params.toString();
}

/* ------------------------------------------------------------------ */
/* модель панелей                                                      */
/* ------------------------------------------------------------------ */

export interface EdaView {
  state: EdaState;
  /** Все вакансии снимка — знаменатель счётчика «N из M». */
  grandTotal: number;
  total: number;
  roles: readonly string[];
  experience: readonly string[];
  salary: SalaryBlock;
  histogram: HistBin[];
  coverage: Coverage;
  expCurve: { points: ExperiencePoint[]; r: number | null };
  groups: GroupRow[];
  byRole: CutRow[];
  byExp: CutRow[];
  byFormat: CutRow[];
  companies: { total: number; top: CompanyRow[]; top10Share: number };
  formatRole: { role: string; format: string; n: number }[];
  cities: CityRow[];
  skills: SkillsBlock;
  /** Уровни опыта, где медиана держится на одном работодателе. */
  expWarnings: GroupRow[];
}

export interface BuildContext {
  /** Язык подписей: роль, опыт, формат и город — значения снимка, их переводят. */
  lang: Lang;
  roles: readonly string[];
  experience: readonly string[];
  skills: SkillsCache | null;
  /** Не задан — запрос считает `rank`; в браузере приходит wasm-движок. */
  ranker?: Ranker;
}

export function buildView(
  rows: readonly EdaRow[],
  state: EdaState,
  ctx: BuildContext,
): EdaView {
  const t = binder(ctx.lang, eda);
  const filtered = applyFilters(
    rows,
    state.filters,
    { roles: ctx.roles, experience: ctx.experience },
    ctx.ranker,
  );
  const salaries = filtered
    .filter((row) => row.mid !== null)
    .map((row) => row.mid as number);
  const groups = groupRows(filtered, state.axis, ctx);
  const expGroups = state.axis === "exp" ? groups : groupRows(filtered, "exp", ctx);
  // Подписи срезов готовы к печати: `renderCuts` рисует `row.label` как есть и
  // не знает, роль это или формат. Поиск при этом берёт исходные русские
  // значения (`applyFilters` выше): искать надо по словам объявления, а не по
  // подписи интерфейса.
  const roleNames = ctx.roles.map((role) => roleLabel(ctx.lang, role));
  const expNames = ctx.experience.map((experience) => experienceLabel(ctx.lang, experience));
  const formatNames = FORMATS.filter((format) => filtered.some((row) => row.format === format)).map(
    (format) => workplaceLabel(ctx.lang, format),
  );
  return {
    state,
    grandTotal: rows.length,
    total: filtered.length,
    roles: ctx.roles,
    experience: ctx.experience,
    salary: salaryBlock(salaries),
    histogram: histogram(salaries),
    coverage: coverageBlock(filtered),
    expCurve: experienceCurve(filtered, ctx.experience, ctx.lang),
    groups: sortGroups(groups, state.sort),
    byRole: salaryCut(filtered, (row) => roleNames[row.role] ?? t("group.other"), roleNames),
    byExp: salaryCut(
      filtered,
      (row) => expNames[row.exp] ?? t("group.noExperience"),
      expNames,
    ),
    byFormat: salaryCut(filtered, (row) => workplaceLabel(ctx.lang, row.format), formatNames),
    companies: companyCuts(filtered),
    formatRole: formatRoleCuts(filtered, ctx.roles),
    cities: cityCuts(filtered),
    skills: skillsBlock(filtered, ctx.skills, ctx.roles),
    expWarnings: expGroups.filter((row) => row.majority || row.material),
  };
}

/** Города для выпадающего списка: все, от больших к малым. */
export function cityOptions(rows: readonly EdaRow[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.city, (counts.get(row.city) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"))
    .map(([value, count]) => ({ value, count }));
}

/** Компании для выпадающего списка: все, от крупнейших к малым. */
export function companyOptions(rows: readonly EdaRow[]): { value: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    if (!row.company) continue;
    counts.set(row.company, (counts.get(row.company) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ru"))
    .map(([value, count]) => ({ value, count }));
}
