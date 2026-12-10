/**
 * Сортировки и группировки списка вакансий. Всё здесь — чистые функции без DOM:
 * порядок проверяется bun-тестом, а не глазами в браузере.
 *
 * Три правила дороже остальных:
 *   - «По совпадению» не сортирует вовсе: порядок задал `rank` из `search.ts`,
 *     и любая пересортировка молча ломала бы релевантность поиска;
 *   - зарплатные режимы отправляют вакансии без вилки в конец в обе стороны
 *     (`compareBySalary`), иначе список открывают 428 прочерков;
 *   - группировка не спорит с сортировкой: она режет уже отсортированный
 *     массив и сохраняет порядок внутри каждой группы.
 */

import { compareBySalary } from "./filters";
import { salaryStats } from "./aggregates";
import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { map } from "../i18n/dict/map";

export type SortKey =
  | "relevance"
  | "fresh"
  | "oldest"
  | "salary-desc"
  | "salary-asc"
  | "title"
  | "company"
  | "city"
  | "exp-asc"
  | "exp-desc"
  | "saved-first";

export type GroupKey = "none" | "role" | "exp" | "city" | "workplace" | "company" | "day";

/**
 * Подписи списка — по языку страницы, значения — общие.
 *
 * `value` не переводится: это контракт URL (`?sort=fresh&g=city`) и состояния
 * карты, и английский `?sort=best-match` сломал бы ссылку на русской версии.
 * Переводится только то, что читает человек в `<option>`.
 *
 * Ключи словаря — из `src/i18n/dict/map.ts`: подписи нужны и серверной
 * разметке карты, и этому модулю, а две копии строки разошлись бы на первой
 * правке. Порядок здесь — порядок в списке, он же порядок `<option>`.
 */
const SORT_ORDER: readonly { value: SortKey; key: keyof typeof map.ru }[] = [
  { value: "relevance", key: "sort.relevance" },
  { value: "fresh", key: "sort.fresh" },
  { value: "oldest", key: "sort.oldest" },
  { value: "salary-desc", key: "sort.salaryDesc" },
  { value: "salary-asc", key: "sort.salaryAsc" },
  { value: "title", key: "sort.title" },
  { value: "company", key: "sort.company" },
  { value: "city", key: "sort.city" },
  { value: "exp-asc", key: "sort.expAsc" },
  { value: "exp-desc", key: "sort.expDesc" },
  { value: "saved-first", key: "sort.savedFirst" },
];

const GROUP_ORDER: readonly { value: GroupKey; key: keyof typeof map.ru }[] = [
  { value: "none", key: "group.none" },
  { value: "role", key: "group.role" },
  { value: "exp", key: "group.experience" },
  { value: "city", key: "group.city" },
  { value: "workplace", key: "group.workplace" },
  { value: "company", key: "group.company" },
  { value: "day", key: "group.day" },
];

export function sorts(lang: Lang): readonly { value: SortKey; label: string }[] {
  const t = binder(lang, map);
  return SORT_ORDER.map((row) => ({ value: row.value, label: t(row.key) }));
}

export function groups(lang: Lang): readonly { value: GroupKey; label: string }[] {
  const t = binder(lang, map);
  return GROUP_ORDER.map((row) => ({ value: row.value, label: t(row.key) }));
}

/**
 * Русские подписи — для того, кто ещё не передаёт язык: клиентский `map.ts`
 * перестраивает список сам и берёт подпись из разметки. Экспорт держит его
 * компилируемым, пока он не научится читать язык страницы.
 */
export const SORTS = sorts("ru");
export const GROUPS = groups("ru");

const SORT_KEYS = SORT_ORDER.map((row) => row.value);
const GROUP_KEYS = GROUP_ORDER.map((row) => row.value);

export function isSortKey(value: string): value is SortKey {
  return (SORT_KEYS as string[]).includes(value);
}

export function isGroupKey(value: string): value is GroupKey {
  return (GROUP_KEYS as string[]).includes(value);
}

/** Минимум полей, который нужен сортировке и группировке. */
export type SortPoint = {
  id: number;
  name: string;
  city: number;
  company?: string | null;
  mid?: number | null;
  role?: number;
  exp?: number;
  workplace?: string;
  published?: string;
};

export type SortContext = {
  /** Имя города по индексу: в данных город — число, а не строка. */
  cityName: (index: number) => string;
  roles?: readonly string[];
  experience?: readonly string[];
  saved?: ReadonlySet<number>;
};

const UNKNOWN_EXP = Number.POSITIVE_INFINITY;

function text(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function byName(a: SortPoint, b: SortPoint): number {
  return text(a.name).localeCompare(text(b.name), "ru");
}

/** Опыт без значения уезжает в конец в обе стороны, как и вилка без числа. */
function compareByExp(dir: "asc" | "desc"): (a: SortPoint, b: SortPoint) => number {
  return (a, b) => {
    const av = typeof a.exp === "number" && a.exp >= 0 ? a.exp : UNKNOWN_EXP;
    const bv = typeof b.exp === "number" && b.exp >= 0 ? b.exp : UNKNOWN_EXP;
    if (av === bv) return byName(a, b);
    if (av === UNKNOWN_EXP) return 1;
    if (bv === UNKNOWN_EXP) return -1;
    return dir === "asc" ? av - bv : bv - av;
  };
}

function compareByCity(ctx: SortContext): (a: SortPoint, b: SortPoint) => number {
  return (a, b) => {
    const byCity = text(ctx.cityName(a.city)).localeCompare(text(ctx.cityName(b.city)), "ru");
    return byCity || byName(a, b);
  };
}

/** Отложенные наверх, дальше — свежие: шортлист открывают, чтобы работать с ним. */
function compareBySaved(ctx: SortContext): (a: SortPoint, b: SortPoint) => number {
  const saved = ctx.saved;
  return (a, b) => {
    const av = saved?.has(a.id) ? 0 : 1;
    const bv = saved?.has(b.id) ? 0 : 1;
    if (av !== bv) return av - bv;
    const byDate = text(b.published).localeCompare(text(a.published));
    return byDate || byName(a, b);
  };
}

/**
 * Компаратор для ключа сортировки. `relevance` компаратора не имеет — этот
 * режим отдаётся порядку поиска, поэтому `compareBy` для него возвращает `null`.
 */
export function compareBy(key: SortKey, ctx: SortContext): ((a: SortPoint, b: SortPoint) => number) | null {
  switch (key) {
    case "relevance":
      return null;
    case "fresh":
      return (a, b) => text(b.published).localeCompare(text(a.published)) || byName(a, b);
    case "oldest":
      return (a, b) => text(a.published).localeCompare(text(b.published)) || byName(a, b);
    case "salary-desc":
      return compareBySalary<SortPoint>("desc");
    case "salary-asc":
      return compareBySalary<SortPoint>("asc");
    case "title":
      return byName;
    case "company":
      return (a, b) => {
        const av = text(a.company);
        const bv = text(b.company);
        if (!av && !bv) return byName(a, b);
        if (!av) return 1;
        if (!bv) return -1;
        return av.localeCompare(bv, "ru") || byName(a, b);
      };
    case "city":
      return compareByCity(ctx);
    case "exp-asc":
      return compareByExp("asc");
    case "exp-desc":
      return compareByExp("desc");
    case "saved-first":
      return compareBySaved(ctx);
  }
}

export function sortPoints<T extends SortPoint>(
  items: readonly T[],
  key: SortKey,
  ctx: SortContext,
): T[] {
  const copy = [...items];
  const compare = compareBy(key, ctx);
  return compare ? copy.sort(compare) : copy;
}

export type Group<T> = {
  key: string;
  label: string;
  items: T[];
  /** Медиана вилки по группе; `null`, если вилок в группе нет. */
  median: number | null;
};

export function medianSalary(
  items: readonly { mid?: number | null; cur?: string | null }[],
): number | null {
  // То же правило, что на страницах: рубль, только настоящие числа, и медиана
  // не считается по двум значениям. Своя копия здесь была третьим ответом на
  // вопрос «что такое медиана» — и карта показывала другие числа, чем `/city/`.
  const values = items
    .filter((item) => !item.cur || item.cur === "RUR")
    .map((item) => item.mid)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return salaryStats(values)?.median ?? null;
}

const MONTHS = [
  "января",
  "февраля",
  "марта",
  "апреля",
  "мая",
  "июня",
  "июля",
  "августа",
  "сентября",
  "октября",
  "ноября",
  "декабря",
];

/** «2026-11-28» → «28 ноября 2026». Ручной формат: Intl зависит от ICU сборки. */
export function formatDay(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return "Без даты";
  const [, year, month, day] = match;
  return `${Number(day)} ${MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/**
 * Сортировка ячеек таблицы `/eda/`: числа и текст. Пустая ячейка («—», нет
 * медианы) остаётся в конце в обе стороны — тот же принцип, что у вилки.
 */
export function compareTableCells(
  a: string,
  b: string,
  type: "number" | "text",
  dir: 1 | -1 = 1,
): number {
  if (type === "text") return a.localeCompare(b, "ru") * dir;
  const numbers = [a, b].map((raw) => (raw.trim() === "" ? null : Number(raw)));
  const [av, bv] = numbers;
  const empty = numbers.map((value) => value === null || Number.isNaN(value));
  if (empty[0] && empty[1]) return 0;
  if (empty[0]) return 1;
  if (empty[1]) return -1;
  return ((av as number) - (bv as number)) * dir;
}

type Bucket<T> = { id: string; label: string; order: number | string; items: T[] };

/** Ключ, подпись и порядок группы для одной вакансии. */
function describe<T extends SortPoint>(
  point: T,
  key: Exclude<GroupKey, "none">,
  ctx: SortContext,
): { id: string; label: string; order: number | string } {
  switch (key) {
    case "role": {
      const index = typeof point.role === "number" && point.role >= 0 ? point.role : -1;
      return {
        id: String(index),
        label: (index >= 0 ? ctx.roles?.[index] : "") || "другое",
        order: index >= 0 ? index : 999,
      };
    }
    case "exp": {
      const index = typeof point.exp === "number" && point.exp >= 0 ? point.exp : -1;
      return {
        id: String(index),
        label: (index >= 0 ? ctx.experience?.[index] : "") || "не указан",
        order: index >= 0 ? index : 999,
      };
    }
    case "city": {
      const name = text(ctx.cityName(point.city)) || "Без города";
      return { id: String(point.city), label: name, order: name };
    }
    case "workplace": {
      const name = text(point.workplace) || "не указан";
      return { id: name, label: name, order: name };
    }
    case "company": {
      const name = text(point.company) || "Без компании";
      return { id: name, label: name, order: name };
    }
    case "day": {
      const iso = text(point.published);
      return { id: iso || "unknown", label: formatDay(iso), order: iso };
    }
  }
}

/**
 * Группы в порядке отображения. Роль и опыт идут каноническим порядком чипов;
 * дата — от свежих; город, формат и компания — от больших групп к малым,
 * иначе «Москва» с 380 вакансиями уезжала бы в середину алфавитного списка.
 */
export function groupPoints<T extends SortPoint>(
  items: readonly T[],
  key: GroupKey,
  ctx: SortContext,
): Group<T>[] {
  if (key === "none") {
    return [{ key: "", label: "", items: [...items], median: medianSalary(items) }];
  }

  const buckets = new Map<string, Bucket<T>>();
  for (const point of items) {
    const { id, label, order } = describe(point, key, ctx);
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = { id, label, order, items: [] };
      buckets.set(id, bucket);
    }
    bucket.items.push(point);
  }

  const list = [...buckets.values()];
  if (key === "role" || key === "exp") {
    list.sort((a, b) => Number(a.order) - Number(b.order) || a.label.localeCompare(b.label, "ru"));
  } else if (key === "day") {
    list.sort((a, b) => String(b.order).localeCompare(String(a.order)));
  } else {
    list.sort(
      (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label, "ru"),
    );
  }

  return list.map((bucket) => ({
    key: bucket.id,
    label: bucket.label,
    items: bucket.items,
    median: medianSalary(bucket.items),
  }));
}
