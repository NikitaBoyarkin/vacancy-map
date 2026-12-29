/**
 * Build-time site facts: the snapshot numbers, its date, and the nav list.
 *
 * Frontmatter-only. It imports `node:fs`, so a client script must never import
 * it — the browser cannot resolve it and the build would fail. Client code
 * reads `public/assets/stats.json` over the network instead (`src/scripts/map.ts`).
 *
 * Why read the file instead of hardcoding: `/about/` shipped "Вилка у 23%" and
 * the map panel "133 вакансии" while `stats.json` said 22% and 119. Numbers
 * copied into prose drift; numbers read from the snapshot cannot.
 *
 * Язык приходит аргументом, а не читается из адреса: одна и та же страница
 * собирается дважды, и «какой сейчас язык» знает только вызвавший. Форматы
 * (`fmtDate`, `fmtMoney`) живут в `src/i18n/format.ts` — они нужны и
 * клиентским скриптам, а `node:fs` туда попасть не может.
 */

import fs from "node:fs";
import path from "node:path";
import { fmtDate, fmtMoney } from "../i18n/format";
import { binder } from "../i18n/t";
import { langPrefix, type Lang } from "../i18n/lang";
import { chrome } from "../i18n/dict/chrome";

export type CityRow = [name: string, vacancies: number, median: number | null, withSalary: number];

export interface Stats {
  generated: string;
  /** Все вакансии сайта: снимок hh и другие источники. */
  total: number;
  hh_total: number;
  external_total: number;
  by_source: Record<string, number>;
  cities: number;
  with_salary: number;
  median_salary: number;
  salary_source: string;
  remote_share: number;
  moscow_share: number;
  grades: [string, number][];
  roles: [string, number][];
  top_companies: [string, number][];
  top_cities: CityRow[];
}

let cached: Stats | undefined;

/** The current snapshot, parsed once per build. */
export function stats(): Stats {
  cached ??= JSON.parse(
    fs.readFileSync(path.join(process.cwd(), "public/assets/stats.json"), "utf-8"),
  ) as Stats;
  return cached;
}

let cachedFlowBase: number | undefined;

/** Знаменатель возрастного среза: `flowBase` из `dynamics.json`; 0, если поля нет. */
export function flowBase(): number {
  cachedFlowBase ??= (() => {
    try {
      const file = path.join(process.cwd(), "public/assets/dynamics.json");
      const data = JSON.parse(fs.readFileSync(file, "utf-8")) as { flowBase?: number };
      return typeof data.flowBase === "number" ? data.flowBase : 0;
    } catch {
      return 0;
    }
  })();
  return cachedFlowBase;
}

/** `2026-11-29` → `29 ноября 2026` / `29 November 2026`. */
export function snapshotDate(lang: Lang, iso: string = stats().generated): string {
  return fmtDate(lang, iso);
}

/** Вилка в рублях в формате языка: `212 000 ₽` / `₽212,000`. */
export function money(lang: Lang, value: number | null | undefined): string {
  return fmtMoney(lang, value);
}

/** Whole percent of the snapshot; the default denominator is the snapshot total. */
export function percent(part: number, total: number = stats().total): number {
  return Math.round((part / total) * 100);
}

/**
 * Salary coverage: the one number every page must state next to a median,
 * because a median over 22% of postings is not a median over the market.
 */
export function salaryCoverage(): { withSalary: number; share: number } {
  const current = stats();
  return { withSalary: current.with_salary, share: percent(current.with_salary, current.total) };
}

/** Форма слова при числе — общий модуль `src/lib/plural.ts` (браузерный, без `fs`). */

export interface TopVacancy {
  id: number;
  title: string;
  company: string;
  city: string;
}

/**
 * Первые N вакансий снимка по дате публикации — для `<noscript>` на главной.
 *
 * Карта рисует список скриптом, поэтому у входа на сайт не было ни одной
 * статической ссылки на страницы вакансий: ни краулер, ни читатель без JS
 * не могли пройти дальше. Двадцать ссылок — минимальная подложка, а не дубль
 * списка.
 */
export function topVacancies(limit = 20): TopVacancy[] {
  const file = path.join(process.cwd(), "public/assets/vacancies.json");
  const data = JSON.parse(fs.readFileSync(file, "utf-8")) as {
    vacancies: (number | string | null)[][];
    cities: [string, ...unknown[]][];
  };
  return [...data.vacancies]
    .sort((a, b) => String(b[12] ?? "").localeCompare(String(a[12] ?? "")))
    .slice(0, limit)
    .map((row) => ({
      id: row[0] as number,
      title: String(row[1] ?? ""),
      company: String(row[5] ?? ""),
      city: String(data.cities[row[2] as number]?.[0] ?? ""),
    }));
}

export interface ClosedVacancy {
  id: number;
  title: string;
  company: string;
  city: string;
  role: string;
  experience: string;
  workplace: string;
  salary_from: number | null;
  salary_to: number | null;
  currency: string | null;
  mid: number | null;
  published: string;
  url: string;
  first_seen: string;
  last_seen: string;
}

export interface ClosedHistory {
  generated: string;
  total: number;
  first_snapshot: string | null;
  last_snapshot?: string | null;
  /** Даты снимков, где реально лежат страницы выдачи: дни без `raw/` — не «пусто». */
  snapshots?: string[];
  items: ClosedVacancy[];
}

/**
 * Архив снимков: вакансии прошлых сборок, которых нет в текущем рынке.
 *
 * Отдельный ассет, а не вырезка из `vacancies.json`: медианы и счётчики
 * считаются только по живому снимку, а архив — по собранному корпусу. Файла
 * может не быть (свежий клон без сборки) — тогда архива нет, а не пустая полка.
 */
export function closedVacancies(): ClosedHistory | null {
  const file = path.join(process.cwd(), "public/assets/history.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as ClosedHistory;
  } catch {
    return null;
  }
}

export type SourceBlock =
  | { kind: "p"; text: string }
  | { kind: "ul"; items: string[] };

export interface SourceSection {
  title: string;
  blocks: SourceBlock[];
}

export interface ExternalVacancy {
  id: number;
  title: string;
  company: string;
  city: string;
  /** Первый город строки для счётчиков: источник умеет перечислять несколько. */
  city_primary?: string;
  workplace: string;
  location?: string;
  url: string;
  source: string;
  /** Разделы объявления словами работодателя; пусто — источник их не отдал. */
  description?: SourceSection[];
  description_state?: "ok" | "unavailable";
  published?: string | null;
  collected?: string;
  role?: string;
  grade?: string;
}

export interface ExternalSource {
  generated: string;
  source: string;
  total: number;
  items: ExternalVacancy[];
  /** По блоку на источник: своя дата съёмки и своё число строк. */
  sources?: { source: string; generated: string; total: number }[];
}

/**
 * Другие источники — карьерные сайты работодателей и импорт из Z-core (Авито,
 * Хабр, GeekJob, Telegram, Циан, Getmatch). Входят в общие счётчики сайта
 * (`src/lib/catalog.ts`), но вилку не публикуют, поэтому медианы считаются
 * только по строкам с вилкой — по снимку hh.
 */
export function externalVacancies(): ExternalSource | null {
  const file = path.join(process.cwd(), "public/assets/external.json");
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as ExternalSource;
  } catch {
    return null;
  }
}

export interface NavItem {
  /** Path relative to the site base; `""` is the map itself. */
  href: string;
  label: string;
  /** Ключ словаря — по нему же подпись в `<noscript>` и в меню. */
  key: string;
}

/**
 * Активен ли пункт меню на странице `pathname`. `base` — `BASE_URL` с хвостовым
 * слэшем: карта живёт в `/vacancy-map/`, и адрес, собранный без базы, не совпадёт
 * ни с одним пунктом.
 *
 * Язык входит в цель: на `/en/role/` пункт «Roles» ведёт на `/en/role/`, и без
 * префикса ни один пункт английского меню не был бы активен.
 *
 * Живёт здесь, а не в `SiteNav.astro`, потому что пункты рисуют два файла —
 * полоса в шапке (`<noscript>`) и само меню, — и две копии сравнения путей
 * разошлись бы на первом же составном разделе вроде `/role/` и `/role/<slug>/`.
 */
export function isNavActive(
  href: string,
  pathname: string,
  base: string,
  lang: Lang = "ru",
): boolean {
  const target = `${base}${langPrefix(lang)}${href}`;
  return href === "" ? pathname === target : pathname.startsWith(target);
}

/**
 * Top-level sections. A route appears here only once the build produces it:
 * the nav is the list of real pages, not a wish list of 404s.
 *
 * `/changes/` is conditional for the same reason: it is generated only while
 * the snapshot history has two points, so linking it unconditionally would
 * ship a 404 the day a snapshot is pruned.
 */
export function navItems(lang: Lang = "ru"): NavItem[] {
  const t = binder(lang, chrome);
  const items: NavItem[] = [
    { href: "", label: t("nav.map"), key: "nav.map" },
    { href: "vacancy/", label: t("nav.vacancy"), key: "nav.vacancy" },
    { href: "eda/", label: t("nav.eda"), key: "nav.eda" },
    { href: "role/", label: t("nav.role"), key: "nav.role" },
    { href: "city/", label: t("nav.city"), key: "nav.city" },
    { href: "company/", label: t("nav.company"), key: "nav.company" },
    { href: "graph/", label: t("nav.graph"), key: "nav.graph" },
  ];
  if (hasSnapshotPair()) items.push({ href: "changes/", label: t("nav.changes"), key: "nav.changes" });
  items.push({ href: "about/", label: t("nav.about"), key: "nav.about" });
  return items;
}

let cachedPair: boolean | undefined;

// True while two snapshots exist to diff — both the history entry and the raw
// pages the page reads. data/snapshots/*/raw/ is gitignored, so a fresh clone
// has the history but not the source; without the second check the changes
// page would ship an empty, valid-looking diff.
export function hasSnapshotPair(): boolean {
  cachedPair ??= (() => {
    const file = path.join(process.cwd(), "public/assets/dynamics.json");
    const data = JSON.parse(fs.readFileSync(file, "utf-8")) as { history?: [string, number][] };
    if (!Array.isArray(data.history) || data.history.length < 2) return false;
    return data.history
      .slice(-2)
      .every(([iso]) => fs.existsSync(path.join(process.cwd(), "data/snapshots", iso, "raw")));
  })();
  return cachedPair;
}
