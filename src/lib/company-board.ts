/**
 * Доска работодателей `/company/`: группировки и сортировки индекса компаний.
 * Чистые функции без DOM и без `fs` — порядок и границы групп проверяются
 * bun-тестом, а не глазами в браузере.
 *
 * Три правила дороже остальных:
 *   - границы групп фиксированы и подписаны ими же (`3–5`, `100–150 тыс.`):
 *     компания попадает в группу по числу, а не по ранжиру, иначе соседние
 *     группы перетекают друг в друга при каждой замене снимка;
 *   - медиана `null` (вилок меньше трёх) уезжает в конец в обе стороны
 *     сортировки — тот же принцип, что у вилки в `sort.ts`;
 *   - группировка не спорит с сортировкой: группы режут уже отсортированный
 *     список и сохраняют порядок внутри себя.
 *
 * Подписи групп и сортировок приходят из словаря `src/i18n/dict/company.ts` и
 * зависят от языка, поэтому функции, которые их возвращают, принимают `lang`.
 * Сам `id` полосы от языка не зависит: он и есть ключ словаря (`band.size-3-5`),
 * так что подпись нельзя рассинхронизировать с границей — они лежат в одной
 * строке словаря и в одной полосе данных.
 */

import type { CompanyEntry } from "./aggregates";
import type { IndustryId } from "../data/industries";
import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { company as companyDict } from "../i18n/dict/company";
import { companiesWord, vacanciesWord } from "./plural";
import { prepare, rank, type Prepared } from "./search";

/** Ключ словаря раздела: опечатка в имени полосы падает `astro check`. */
type CompanyKey = keyof (typeof companyDict)["ru"];

/** Реэкспорт: страница импортирует тип из этого модуля, чтобы не тянуть агрегаты. */
export type { CompanyEntry };
/** Склонения живут в `plural.ts`: те же формы нужны доске вакансий. */
export { companiesWord, vacanciesWord };

export type CompanyGroupKey = "size" | "median" | "coverage" | "industry" | "letter" | "none";

export type CompanySortKey =
  | "vacancies-desc"
  | "vacancies-asc"
  | "median-desc"
  | "median-asc"
  | "coverage-desc"
  | "name";

export const COMPANY_GROUPS: readonly { value: CompanyGroupKey; key: CompanyKey }[] = [
  { value: "size", key: "group.size" },
  { value: "median", key: "group.median" },
  { value: "coverage", key: "group.coverage" },
  { value: "industry", key: "group.industry" },
  { value: "letter", key: "group.letter" },
  { value: "none", key: "group.none" },
];

export const COMPANY_SORTS: readonly { value: CompanySortKey; key: CompanyKey }[] = [
  { value: "vacancies-desc", key: "sort.vacanciesDesc" },
  { value: "vacancies-asc", key: "sort.vacanciesAsc" },
  { value: "median-desc", key: "sort.medianDesc" },
  { value: "median-asc", key: "sort.medianAsc" },
  { value: "coverage-desc", key: "sort.coverageDesc" },
  { value: "name", key: "sort.name" },
];

/** Подписи группировок на языке страницы — для селекта доски. */
export function companyGroups(lang: Lang = "ru"): readonly { value: CompanyGroupKey; label: string }[] {
  const t = binder(lang, companyDict);
  return COMPANY_GROUPS.map((row) => ({ value: row.value, label: t(row.key) }));
}

/** Подписи сортировок на языке страницы — для селекта доски. */
export function companySorts(lang: Lang = "ru"): readonly { value: CompanySortKey; label: string }[] {
  const t = binder(lang, companyDict);
  return COMPANY_SORTS.map((row) => ({ value: row.value, label: t(row.key) }));
}

const GROUP_KEYS = COMPANY_GROUPS.map((row) => row.value);
const SORT_KEYS = COMPANY_SORTS.map((row) => row.value);

export function isCompanyGroup(value: string): value is CompanyGroupKey {
  return (GROUP_KEYS as string[]).includes(value);
}

export function isCompanySort(value: string): value is CompanySortKey {
  return (SORT_KEYS as string[]).includes(value);
}

export type CompanyViewKey = "table" | "buttons" | "list";

/** Дефолт — серверные кнопки: без JS читатель видит тот же вид. */
export const DEFAULT_COMPANY_VIEW: CompanyViewKey = "buttons";

/** Порядок кнопок переключателя — порядок чтения, а не алфавит. */
const VIEW_ROWS: readonly { value: CompanyViewKey; key: CompanyKey }[] = [
  { value: "table", key: "view.table" },
  { value: "buttons", key: "view.buttons" },
  { value: "list", key: "view.list" },
];

const VIEW_KEYS = VIEW_ROWS.map((row) => row.value);

export function isCompanyView(value: string): value is CompanyViewKey {
  return (VIEW_KEYS as string[]).includes(value);
}

/** «Таблица», «Кнопки», «Список» — подписи кнопок на языке страницы. */
export function companyViews(lang: Lang): { value: CompanyViewKey; label: string }[] {
  const t = binder(lang, companyDict);
  return VIEW_ROWS.map((row) => ({ value: row.value, label: t(row.key) }));
}

/**
 * Старый ключ `?v=cards` из опубликованных ссылок: вид «Карточки» заменён
 * кнопками, но адрес не должен ломаться. `null` — значение неизвестно.
 */
export function normalizeCompanyView(value: string): CompanyViewKey | null {
  if (isCompanyView(value)) return value;
  return value === "cards" ? "buttons" : null;
}

/** Заголовки таблицы доски работодателей. */
const TABLE_COLUMNS: readonly { id: string; key: CompanyKey }[] = [
  { id: "company", key: "table.company" },
  { id: "vacancies", key: "table.vacancies" },
  { id: "median", key: "table.median" },
  { id: "coverage", key: "table.withSalary" },
  { id: "industry", key: "table.industry" },
];

export function companyTableColumns(lang: Lang): { id: string; label: string }[] {
  const t = binder(lang, companyDict);
  return TABLE_COLUMNS.map((column) => ({ id: column.id, label: t(column.key) }));
}

/** Название компании без учёта регистра и «ё» — как в фильтре таблицы. */
function byName(a: CompanyEntry, b: CompanyEntry): number {
  return a.company.localeCompare(b.company, "ru") || a.slug.localeCompare(b.slug);
}

/** Пустое число (нет медианы) в конце в обе стороны. */
function compareNullable(av: number | null, bv: number | null, dir: 1 | -1): number {
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  return (av - bv) * dir;
}

/** Доля вакансий с вилкой: 0..1, деления на ноль нет — компании без вакансий не доходят. */
function coverageOf(entry: CompanyEntry): number {
  return entry.n > 0 ? entry.withSalary / entry.n : 0;
}

export function compareCompanies(
  key: CompanySortKey,
): (a: CompanyEntry, b: CompanyEntry) => number {
  switch (key) {
    case "vacancies-desc":
      return (a, b) => b.n - a.n || byName(a, b);
    case "vacancies-asc":
      return (a, b) => a.n - b.n || byName(a, b);
    case "median-desc":
      return (a, b) => compareNullable(a.median, b.median, -1) || byName(a, b);
    case "median-asc":
      return (a, b) => compareNullable(a.median, b.median, 1) || byName(a, b);
    case "coverage-desc":
      return (a, b) => coverageOf(b) - coverageOf(a) || byName(a, b);
    case "name":
      return byName;
  }
}

type Band = { id: string; upTo: number };

/**
 * Полосы снимка. `upTo` — верхняя граница включительно для числа вакансий и
 * строгая для медианы и доли: 150 000 ₽ ещё «100–150 тыс.», а ровно 25%
 * уже «25–50%». Подпись полосы — не здесь, а в словаре под ключом `band.<id>`:
 * текст на двух языках в массиве данных разошёлся бы с `id` на первой правке.
 */
const SIZE_BANDS: readonly Band[] = [
  { id: "size-3-5", upTo: 5 },
  { id: "size-6-10", upTo: 10 },
  { id: "size-11", upTo: Number.POSITIVE_INFINITY },
];

const MEDIAN_BANDS: readonly Band[] = [
  { id: "median-lt100", upTo: 100_000 },
  { id: "median-100-150", upTo: 150_000 },
  { id: "median-150-200", upTo: 200_000 },
  { id: "median-200", upTo: Number.POSITIVE_INFINITY },
];

const COVERAGE_BANDS: readonly Band[] = [
  { id: "coverage-lt25", upTo: 0.25 },
  { id: "coverage-25-50", upTo: 0.5 },
  { id: "coverage-50-75", upTo: 0.75 },
  { id: "coverage-75", upTo: Number.POSITIVE_INFINITY },
];

/**
 * Порядок колонок отрасли. Тип взят из кураторской карты, поэтому новую
 * отрасль нельзя забыть здесь: `astro check` укажет на пропущенный id.
 * Неизвестный id (старый снимок) уходит в конец, а не ломает доску.
 */
const INDUSTRY_ORDER: readonly IndustryId[] = [
  "finance",
  "it",
  "retail",
  "telecom",
  "industrial",
  "public",
  "media",
  "other",
];

/** Подпись полосы по её `id`: `band.median-100-150`. */
function bandLabel(lang: Lang, id: string): string {
  return binder(lang, companyDict)(`band.${id}` as CompanyKey);
}

/** Подпись отрасли работодателя — тот же словарь, что у полос группировки. */
export function companyIndustryLabel(lang: Lang, industry: IndustryId): string {
  return bandLabel(lang, `industry-${industry}`);
}

export type GroupDescriptor = { id: string; label: string; order: number | string };

function bandOf(
  bands: readonly Band[],
  value: number,
  inclusive = false,
): { band: Band; order: number } {
  const index = bands.findIndex((band) => (inclusive ? value <= band.upTo : value < band.upTo));
  const at = index === -1 ? bands.length - 1 : index;
  return { band: bands[at], order: at };
}

/**
 * Ключ, подпись и порядок группы для одной компании. `median` без медианы
 * получает свою группу в конце, а не попадает в «до 100 тыс.» по нулю.
 *
 * `lang` — последним и с дефолтом: подпись группы нужна странице, но порядок и
 * границы от языка не зависят, поэтому прежний двухаргументный вызов остаётся
 * рабочим и не может случайно получить английскую подпись в тесте.
 */
export function describeCompanyGroup(
  entry: CompanyEntry,
  key: CompanyGroupKey,
  lang: Lang = "ru",
): GroupDescriptor {
  switch (key) {
    case "none":
      return { id: "all", label: "", order: 0 };
    case "size": {
      const { band, order } = bandOf(SIZE_BANDS, entry.n, true);
      return { id: band.id, label: bandLabel(lang, band.id), order };
    }
    case "median": {
      if (entry.median === null) {
        return { id: "median-none", label: bandLabel(lang, "median-none"), order: 99 };
      }
      const { band, order } = bandOf(MEDIAN_BANDS, entry.median);
      return { id: band.id, label: bandLabel(lang, band.id), order };
    }
    case "coverage": {
      const { band, order } = bandOf(COVERAGE_BANDS, coverageOf(entry));
      return { id: band.id, label: bandLabel(lang, band.id), order };
    }
    case "industry": {
      // Отрасль проставлена на сборке в `companyIndex()`; карточка несёт её в
      // `data-industry`, чтобы клиентский скрипт переставлял те же узлы.
      const at = INDUSTRY_ORDER.indexOf(entry.industry);
      const bandId = at === -1 ? "industry-other" : `industry-${entry.industry}`;
      return {
        id: bandId,
        label: bandLabel(lang, bandId),
        order: at === -1 ? INDUSTRY_ORDER.length : at,
      };
    }
    case "letter": {
      const first = entry.company.trim().charAt(0).toLocaleUpperCase("ru");
      const label = /^[A-ZА-ЯЁ]$/.test(first) ? first : "#";
      // «#» — не буква: в алфавитном порядке она последняя.
      return { id: label, label, order: label === "#" ? "яяя" : label };
    }
  }
}

export type CompanyBoardGroup = {
  key: string;
  label: string;
  items: CompanyEntry[];
  companies: number;
  vacancies: number;
  order: number | string;
};

/**
 * Колонки доски: сортировка по всей выборке, затем нарезка на группы в
 * порядке первого появления ключа. Группы упорядочены по полосе (для букв —
 * по алфавиту), а не по размеру: «11 и больше» обязана стоять после `3–5`
 * даже когда в ней меньше компаний. Вход не мутируется.
 *
 * `lang` — последним и с дефолтом: подпись колонки нужна странице и
 * клиентскому скрипту, а порядок групп один и тот же на обоих языках.
 */
export function companyBoard(
  list: readonly CompanyEntry[],
  group: CompanyGroupKey,
  sort: CompanySortKey,
  lang: Lang = "ru",
): CompanyBoardGroup[] {
  const sorted = [...list].sort(compareCompanies(sort));

  const buckets = new Map<string, CompanyBoardGroup>();
  for (const entry of sorted) {
    const { id, label, order } = describeCompanyGroup(entry, group, lang);
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = { key: id, label, items: [], companies: 0, vacancies: 0, order };
      buckets.set(id, bucket);
    }
    bucket.items.push(entry);
    bucket.companies += 1;
    bucket.vacancies += entry.n;
  }

  const groups = [...buckets.values()];
  if (group === "letter") {
    groups.sort((a, b) => String(a.order).localeCompare(String(b.order), "ru"));
  } else {
    groups.sort((a, b) => Number(a.order) - Number(b.order));
  }
  return groups;
}

/** «3 компании · 12 вакансий» — подпись колонки; склонение считается здесь. */
export function boardCountLabel(lang: Lang, companies: number, vacancies: number): string {
  return `${companies} ${companiesWord(lang, companies)} · ${vacancies} ${vacanciesWord(lang, vacancies)}`;
}

/**
 * Поисковый индекс доски: только название работодателя — других полей у
 * карточки компании нет. Собирается один раз на странице.
 */
export function companySearchIndex(
  list: readonly CompanyEntry[],
): Prepared<CompanyEntry>[] {
  return list.map((entry) =>
    prepare(entry, { title: entry.company, company: "", city: "", tags: [] }),
  );
}

/**
 * Поиск по работодателям. Подстрока по названию ловила только точное написание
 * («тинькофф» не находил «Т-Банк», «альфа» — «Альфа-Банк» с дефисом не всегда),
 * поэтому отбор идёт тем же ранкером, что и на карте.
 */
export function filterCompanies(
  list: readonly CompanyEntry[],
  query: string,
): CompanyEntry[] {
  if (!query.trim()) return [...list];
  return rank(companySearchIndex(list), query).items;
}
