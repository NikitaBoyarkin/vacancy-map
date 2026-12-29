/**
 * Доски `/vacancy/`: группировки, сортировки и отбор для «Доски» и четырёх
 * разрезов — «Свежие», «Без вилки», «Другие источники», «Закрытые».
 *
 * Модуль чистый: ни DOM, ни `fs`, ни `astro:content` — поэтому и сборка, и
 * браузерный скрипт считают группы одними и теми же функциями, а порядок
 * проверяет bun-тест, а не глаза. Страница только переставляет уже
 * отрендеренные карточки: ссылки, подписи и числа от перегруппировки не
 * пересобираются.
 *
 * Три правила дороже остальных:
 *   - «вилку не назвали» — отдельная полоса, а не ноль и не «до 100 тыс.»:
 *     вакансия без вилки не попадает ни в одну денежную группу (та же логика,
 *     что у «нет медианы» в `CONTEXT.md` и у `salaryStats`);
 *   - не-рублёвые вилки не сравниваются с рублёвыми: сортировка по деньгам
 *     видит только `RUR`, как `rubMids` в агрегатах;
 *   - возраст публикации считается от даты снимка, а не от «сегодня»: снимок —
 *     зафиксированный рынок, и вчерашняя сборка не должна молодеть к утру.
 */
import { ROLES, type Experience, type Role } from "./aggregates";
import { vacanciesWord } from "./plural";
import { prepare, rank, type Prepared } from "./search";
import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { board as boardDict } from "../i18n/dict/board";
import { experienceLabel, cityLabel, roleLabel, workplaceLabel } from "../i18n/vocabulary";

/** Подмножество полей вакансии, нужное доске. */
export interface VacancyItem {
  id: number;
  title: string;
  company: string;
  city: string;
  role: Role;
  experience: Experience;
  workplace: string;
  /**
   * Грейд из карточки («senior», «middle»). В разметке карточки он виден только
   * подписи поиска: колонки по грейду на доске нет, а искать по нему надо так же,
   * как на карте.
   */
  grade?: string | null;
  /** ISO-дата публикации; возраст считается от неё, а не от сборки. */
  published: string;
  salaryFrom: number | null;
  salaryTo: number | null;
  mid: number | null;
  currency: string | null;
  /**
   * Источник объявления — только у «Других источников» (`external.json`), у hh
   * пусто: доска группирует по нему этот разрез («на доске hh» оси источника нет).
   */
  source?: string | null;
}

export type VacancyGroupKey =
  | "role"
  | "experience"
  | "workplace"
  | "salary"
  | "age"
  | "company"
  | "city"
  | "source";

export type VacancySortKey =
  | "published-desc"
  | "published-asc"
  | "salary-desc"
  | "salary-asc"
  | "title"
  | "company";

/**
 * Вид доски: три раскладки одного и того же набора объявлений. `buttons` —
 * компактные кнопки-ссылки (дефолт), `table` и `list` — плотные раскладки для
 * сравнения. Это не второй источник данных: все три строятся из уже
 * отрендеренных узлов и не меняют счётчики.
 */
export type VacancyViewKey = "table" | "buttons" | "list";

/** Дефолт совпадает с серверной разметкой: без JS читатель видит кнопки. */
export const DEFAULT_VACANCY_VIEW: VacancyViewKey = "buttons";

/**
 * Ключ словаря доски. `binder(lang, boardDict)` типизирован объединением ключей
 * русского словаря, поэтому таблица полос ниже не может сослаться на строку,
 * которой нет.
 */
type BoardKey = keyof (typeof boardDict)["ru"] & string;

type GroupRow = { value: VacancyGroupKey; key: BoardKey };

/** Порядок кнопок переключателя — порядок чтения, а не алфавит. */
const VIEW_ROWS: readonly { value: VacancyViewKey; key: BoardKey }[] = [
  { value: "table", key: "view.table" },
  { value: "buttons", key: "view.buttons" },
  { value: "list", key: "view.list" },
];

/** Заголовки таблицы: тот же словарь, что и у кнопок, но своим ключом. */
const TABLE_COLUMNS: readonly { id: string; key: BoardKey }[] = [
  { id: "title", key: "table.col.title" },
  { id: "salary", key: "table.col.salary" },
  { id: "details", key: "table.col.details" },
  { id: "published", key: "table.col.published" },
];

/**
 * Группировки в порядке чтения. Ключ словаря, а не подпись: подпись зависит от
 * языка страницы, а `value` — это ещё и `?g=` в адресе, и `data-key` колонки,
 * поэтому он не переводится и не меняется вместе с языком.
 */
const GROUP_ROWS: readonly GroupRow[] = [
  { value: "role", key: "group.role" },
  { value: "company", key: "group.company" },
  { value: "experience", key: "group.experience" },
  { value: "workplace", key: "group.workplace" },
  { value: "salary", key: "group.salary" },
  { value: "age", key: "group.age" },
];

/**
 * Оси доски-разреза, которых нет на основной доске: город и источник — строки
 * снимка («Career.avito.com»), подпись — данные, а не словарь; ключи словаря
 * ниже нужны только для пустого значения («не указано»). Компания уже есть в
 * `GROUP_ROWS`: по ней группируются и основная доска, и срезы.
 * «Роли» у внешних источников нет: их модель данных не различает роли.
 */
const SLICE_GROUP_ROWS: readonly GroupRow[] = [
  { value: "city", key: "group.city" },
  { value: "source", key: "group.source" },
];

/** Порядки сортировки в том виде, в каком их видит читатель: новые сверху. */
const SORT_ROWS: readonly { value: VacancySortKey; key: BoardKey }[] = [
  { value: "published-desc", key: "sort.publishedDesc" },
  { value: "published-asc", key: "sort.publishedAsc" },
  { value: "salary-desc", key: "sort.salaryDesc" },
  { value: "salary-asc", key: "sort.salaryAsc" },
  { value: "title", key: "sort.title" },
  { value: "company", key: "sort.company" },
];

/** «По роли», «По опыту», … — подписи выпадающего списка, на языке страницы. */
export function vacancyGroups(lang: Lang): { value: VacancyGroupKey; label: string }[] {
  const t = binder(lang, boardDict);
  return GROUP_ROWS.map((row) => ({ value: row.value, label: t(row.key) }));
}

/** «Свежие: сначала новые», … — порядок сортировки, на языке страницы. */
export function vacancySorts(lang: Lang): { value: VacancySortKey; label: string }[] {
  const t = binder(lang, boardDict);
  return SORT_ROWS.map((row) => ({ value: row.value, label: t(row.key) }));
}

/** Разрезы-вкладки `/vacancy/`: доски с теми же инструментами, что у «Доски». */
export type SliceBoardSlice = "fresh" | "no-salary" | "external" | "closed";

/**
 * Оси каждого разреза — то, что у его строк вообще есть. «Без вилки» не
 * предлагает денежные оси: сам разрез — отсутствие вилки, и одна полоса
 * «без рублёвой вилки» ничего не группирует. Внешним источникам недоступны
 * роль, опыт, деньги и возраст — их нет в их модели данных; их оси — компания,
 * город, формат и источник. У архива нет оси свежести: все его записи старше
 * недели, и одна полоса «старше недели» тоже ничего не группирует.
 */
const SLICE_GROUP_SET: Record<SliceBoardSlice, readonly VacancyGroupKey[]> = {
  fresh: ["role", "company", "experience", "workplace", "salary", "age"],
  "no-salary": ["role", "company", "experience", "workplace", "age"],
  external: ["company", "city", "workplace", "source"],
  closed: ["role", "company", "experience", "workplace", "salary"],
};

/** Денежные и календарные сортировки предлагаются только там, где есть данные. */
const SLICE_SORT_SET: Record<SliceBoardSlice, readonly VacancySortKey[]> = {
  fresh: ["published-desc", "published-asc", "salary-desc", "salary-asc", "title", "company"],
  "no-salary": ["published-desc", "published-asc", "title", "company"],
  external: ["title", "company"],
  closed: ["published-desc", "published-asc", "salary-desc", "salary-asc", "title", "company"],
};

/** Дефолт каждого разреза: источник — ось, которая отвечает «кто это». */
const SLICE_DEFAULT_GROUP: Record<SliceBoardSlice, VacancyGroupKey> = {
  fresh: "role",
  "no-salary": "role",
  external: "source",
  closed: "role",
};

const SLICE_DEFAULT_SORT: Record<SliceBoardSlice, VacancySortKey> = {
  fresh: "published-desc",
  "no-salary": "published-desc",
  external: "title",
  closed: "published-desc",
};

type BoardToolOption = { value: string; label: string };

/** Подпись оси: строка снимка у данных, ключ словаря у остальных. */
function groupLabel(lang: Lang, value: VacancyGroupKey): string {
  const row = [...GROUP_ROWS, ...SLICE_GROUP_ROWS].find((item) => item.value === value);
  return row ? binder(lang, boardDict)(row.key) : value;
}

/**
 * Инструменты разреза: свой список групп и сортировок и их дефолт — то, под
 * что собрана серверная разметка вкладки. Клиентский скрипт валидирует
 * `?*-g=` по этим же спискам, поэтому ось нельзя написать руками в адрес,
 * если её на разрезе нет.
 */
export function sliceBoardTools(slice: SliceBoardSlice, lang: Lang): {
  groups: BoardToolOption[];
  sorts: BoardToolOption[];
  defaultGroup: VacancyGroupKey;
  defaultSort: VacancySortKey;
} {
  const t = binder(lang, boardDict);
  const sortLabel = (value: VacancySortKey): string => {
    const row = SORT_ROWS.find((item) => item.value === value);
    return row ? t(row.key) : value;
  };
  return {
    groups: SLICE_GROUP_SET[slice].map((value) => ({ value, label: groupLabel(lang, value) })),
    sorts: SLICE_SORT_SET[slice].map((value) => ({ value, label: sortLabel(value) })),
    defaultGroup: SLICE_DEFAULT_GROUP[slice],
    defaultSort: SLICE_DEFAULT_SORT[slice],
  };
}

const GROUP_KEYS = [...GROUP_ROWS, ...SLICE_GROUP_ROWS].map((row) => row.value);
const SORT_KEYS = SORT_ROWS.map((row) => row.value);

export function isVacancyGroup(value: string): value is VacancyGroupKey {
  return (GROUP_KEYS as string[]).includes(value);
}

export function isVacancySort(value: string): value is VacancySortKey {
  return (SORT_KEYS as string[]).includes(value);
}

const VIEW_KEYS = VIEW_ROWS.map((row) => row.value);

/** `?v=` из адреса проверяется, а не принимается на веру. */
export function isVacancyView(value: string): value is VacancyViewKey {
  return (VIEW_KEYS as string[]).includes(value);
}

/** «Таблица», «Кнопки», «Список» — подписи кнопок на языке страницы. */
export function vacancyViews(lang: Lang): { value: VacancyViewKey; label: string }[] {
  const t = binder(lang, boardDict);
  return VIEW_ROWS.map((row) => ({ value: row.value, label: t(row.key) }));
}

/**
 * Старый ключ `?v=cards` из опубликованных ссылок: вид «Карточки» заменён
 * кнопками, но адрес не должен ломаться и откатываться к дефолту. Возвращает
 * `null` для неизвестного значения — параметр тогда отбрасывается.
 */
export function normalizeVacancyView(value: string): VacancyViewKey | null {
  if (isVacancyView(value)) return value;
  return value === "cards" ? "buttons" : null;
}

/** Подписи колонок таблицы: те же правила, что у групп и сортировок. */
export function vacancyTableColumns(
  lang: Lang,
  { withDate = true }: { withDate?: boolean } = {},
): { id: string; label: string }[] {
  const t = binder(lang, boardDict);
  return TABLE_COLUMNS.filter((column) => withDate || column.id !== "published").map((column) => ({
    id: column.id,
    label: t(column.key),
  }));
}

/**
 * Карточки разреза «Другие источники»: к полям доски добавляется только адрес
 * страницы объявления. Роли, опыта и даты у источника нет — на карточке они
 * пустые, и доска не предлагает оси, которых нет у данных.
 */
export type ExternalSliceItem = VacancyItem & { url: string };

/**
 * Карточки разреза «Закрытые»: доска считает по сырым полям снимка, а подписи
 * (вилка словами, даты «в базе до») считает сборка — они уже на языке страницы.
 */
export type ClosedSliceItem = VacancyItem & {
  url: string;
  salary: string;
  missing: boolean;
  lastSeen: string;
  firstSeen: string;
};

/** Порядок опыта — тот же, что в выпадающем фильтре карты, а не алфавит. */
const EXPERIENCE_ORDER: readonly Experience[] = ["без опыта", "1–3 года", "3–6 лет", "6+ лет"];

/** «Свежие» — три дня до снимка включительно: день снимка, −1 и −2. */
export const FRESH_DAYS = 3;

/** Середина вилки в рублях; не-рублёвые вилки в сравнении не участвуют. */
export function rubMid(item: VacancyItem): number | null {
  if (item.currency !== "RUR") return null;
  return item.mid !== null && Number.isFinite(item.mid) ? item.mid : null;
}

/** Вилку назвали хотя бы с одной стороны — «не назвали» это не ноль. */
export function hasSalary(item: VacancyItem): boolean {
  return item.salaryFrom !== null || item.salaryTo !== null;
}

/** День без времени суток: `2026-12-07` → номер суток UTC. */
function dayNumber(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/** Возраст публикации в сутках на дату снимка; будущее даёт отрицательное. */
export function ageInDays(published: string, snapshot: string): number {
  return dayNumber(snapshot) - dayNumber(published);
}

/** Опубликована ли вакансия за `days` суток до снимка включительно. */
export function isFresh(item: VacancyItem, snapshot: string, days = FRESH_DAYS): boolean {
  const age = ageInDays(item.published, snapshot);
  return age >= 0 && age < days;
}

type Band = { id: string; key: BoardKey; upTo: number };

/**
 * Денежные полосы: верхняя граница строгая — 150 000 ₽ ещё «100–150 тыс.».
 * Вакансия без рублёвой вилки в эти группы не попадает вообще.
 *
 * Подпись — ключ словаря, а не текст: «₽100–150k» на английской странице не
 * должен остаться «100–150 тыс. ₽». Номер полосы при этом в `id`: ключ колонки
 * в разметке один на два языка.
 */
const SALARY_BANDS: readonly Band[] = [
  { id: "salary-lt100", key: "band.salary.lt100", upTo: 100_000 },
  { id: "salary-100-150", key: "band.salary.100to150", upTo: 150_000 },
  { id: "salary-150-200", key: "band.salary.150to200", upTo: 200_000 },
  { id: "salary-200", key: "band.salary.200plus", upTo: Number.POSITIVE_INFINITY },
];

/** Полосы свежести: те же границы, что окна hh (`до суток`, `1–3 дня`, …). */
const AGE_BANDS: readonly Band[] = [
  { id: "age-today", key: "band.age.today", upTo: 1 },
  { id: "age-1-3", key: "band.age.1to3", upTo: 4 },
  { id: "age-4-7", key: "band.age.4to7", upTo: 8 },
  { id: "age-older", key: "band.age.older", upTo: Number.POSITIVE_INFINITY },
];

export type GroupDescriptor = { id: string; label: string; order: number | string };

/**
 * Ключ, подпись и порядок группы для одной вакансии. Формат — не полоса:
 * его группы упорядочиваются по числу вакансий в `vacancyBoard`, потому что
 * у «офис / гибрид» нет естественного места в фиксированной шкале.
 *
 * `id` считается по значению снимка и одинаков на обоих языках; подпись —
 * через `vocabulary.ts` (роль, опыт, формат) или словарь доски (полосы).
 */
export function describeVacancyGroup(
  lang: Lang,
  item: VacancyItem,
  key: VacancyGroupKey,
  snapshot: string,
): GroupDescriptor {
  const t = binder(lang, boardDict);
  switch (key) {
    case "role": {
      const order = ROLES.indexOf(item.role);
      return {
        id: `role-${item.role}`,
        label: roleLabel(lang, item.role),
        order: order === -1 ? 99 : order,
      };
    }
    case "experience": {
      const order = EXPERIENCE_ORDER.indexOf(item.experience);
      return {
        id: `experience-${item.experience}`,
        label: experienceLabel(lang, item.experience),
        order: order === -1 ? 99 : order,
      };
    }
    case "workplace": {
      const value = item.workplace.trim() || "не указан";
      return { id: `workplace-${value}`, label: workplaceLabel(lang, value), order: 0 };
    }
    case "salary": {
      const mid = rubMid(item);
      // Подпись честная: сюда попадают и вакансии без вилки, и те, у кого
      // вилка в другой валюте — рублей нет, сравнивать нечего.
      if (mid === null) return { id: "salary-none", label: t("band.salary.none"), order: 99 };
      const index = SALARY_BANDS.findIndex((band) => mid < band.upTo);
      const at = index === -1 ? SALARY_BANDS.length - 1 : index;
      return { id: SALARY_BANDS[at].id, label: t(SALARY_BANDS[at].key), order: at };
    }
    case "age": {
      const age = ageInDays(item.published, snapshot);
      const index = AGE_BANDS.findIndex((band) => age < band.upTo);
      const at = index === -1 ? AGE_BANDS.length - 1 : index;
      return { id: AGE_BANDS[at].id, label: t(AGE_BANDS[at].key), order: at };
    }
    case "company": {
      const value = item.company.trim();
      // Компания у разреза — данные: группировка по названию работодателя
      // («Авито», «Хабр») и пустое значение, которое всё же одна группа.
      return {
        id: `company-${value || "none"}`,
        label: value || t("card.noCompany"),
        order: 0,
      };
    }
    case "city": {
      const value = item.city.trim();
      // Город — тот же экзоним, что на карточке: на английской странице группы
      // получают переводы, а `id` — значение снимка на обоих языках.
      return {
        id: `city-${value || "none"}`,
        label: value ? cityLabel(lang, value) : t("card.noCity"),
        order: 0,
      };
    }
    case "source": {
      const value = (item.source ?? "").trim();
      return {
        id: `source-${value || "none"}`,
        label: value || t("card.noSource"),
        order: 0,
      };
    }
  }
}

function byTitle(a: VacancyItem, b: VacancyItem): number {
  return a.title.localeCompare(b.title, "ru") || a.id - b.id;
}

/** Пустое число (нет рублёвой вилки) в конце в обе стороны. */
function compareNullable(av: number | null, bv: number | null, dir: 1 | -1): number {
  if (av === null && bv === null) return 0;
  if (av === null) return 1;
  if (bv === null) return -1;
  return (av - bv) * dir;
}

export function compareVacancies(
  key: VacancySortKey,
): (a: VacancyItem, b: VacancyItem) => number {
  switch (key) {
    case "published-desc":
      return (a, b) => b.published.localeCompare(a.published) || byTitle(a, b);
    case "published-asc":
      return (a, b) => a.published.localeCompare(b.published) || byTitle(a, b);
    case "salary-desc":
      return (a, b) => compareNullable(rubMid(a), rubMid(b), -1) || byTitle(a, b);
    case "salary-asc":
      return (a, b) => compareNullable(rubMid(a), rubMid(b), 1) || byTitle(a, b);
    case "title":
      return byTitle;
    case "company":
      return (a, b) => a.company.localeCompare(b.company, "ru") || byTitle(a, b);
  }
}

export type VacancyBoardGroup = {
  key: string;
  label: string;
  items: VacancyItem[];
  vacancies: number;
  order: number | string;
};

/**
 * Оси, упорядоченные числом вакансий, а не шкалой: у «офис / гибрид» и
 * источника («career.avito.com») нет естественного места в фиксированном
 * порядке, поэтому крупная группа идёт первой.
 */
const COUNT_SORTED_GROUPS: ReadonlySet<VacancyGroupKey> = new Set([
  "workplace",
  "company",
  "city",
  "source",
]);

/**
 * Колонки доски: сортировка по всей выборке, затем нарезка на группы.
 * Формат сортируется по числу вакансий (крупные форматы — первыми), деньги и
 * возраст — по своей шкале, потому что там границы означают порядок, а не ранг.
 * Вход не мутируется.
 *
 * `lang` нужен подписям (`roleLabel`, полосы словаря), а не порядку: `id`
 * колонки, по которому скрипт находит уже отрендеренные узлы, от языка не
 * зависит.
 */
export function vacancyBoard(
  list: readonly VacancyItem[],
  group: VacancyGroupKey,
  sort: VacancySortKey,
  snapshot: string,
  lang: Lang,
): VacancyBoardGroup[] {
  const sorted = [...list].sort(compareVacancies(sort));

  const buckets = new Map<string, VacancyBoardGroup>();
  for (const item of sorted) {
    const { id, label, order } = describeVacancyGroup(lang, item, group, snapshot);
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = { key: id, label, items: [], vacancies: 0, order };
      buckets.set(id, bucket);
    }
    bucket.items.push(item);
    bucket.vacancies += 1;
  }

  const groups = [...buckets.values()];
  // Строки-оси без естественного места в шкале (формат, компания, город,
  // источник) упорядочиваются по числу вакансий: крупная группа — первой.
  if (COUNT_SORTED_GROUPS.has(group)) {
    groups.sort((a, b) => b.vacancies - a.vacancies || a.label.localeCompare(b.label, lang));
  } else {
    groups.sort((a, b) => Number(a.order) - Number(b.order));
  }
  return groups;
}

/** «12 вакансий» — подпись колонки; склонение считается здесь, а не в разметке. */
export function boardCountLabel(lang: Lang, count: number): string {
  return `${count} ${vacanciesWord(lang, count)}`;
}

/**
 * Поисковый индекс доски: поля берутся из `VacancyItem`, а подписи — те же, что
 * читатель видит на карточке. Собирается один раз на странице: `prepare`
 * стеммит поля, и делать это на каждый keystroke незачем.
 */
export function vacancySearchIndex(
  list: readonly VacancyItem[],
): Prepared<VacancyItem>[] {
  return list.map((item) =>
    prepare(item, {
      title: item.title,
      company: item.company,
      city: item.city,
      // Роль, опыт, формат и грейд — не служебные индексы, а подписи карточки:
      // «senior» и «удалённо» ищутся по тем словам, которые видны (грейд — в
      // подсказке поиска, остальные — прямо в карточке). Источник — подпись
      // карточки «Других источников»: «авито» и «habr» там видны тоже.
      tags: [item.role, item.experience, item.workplace, item.grade ?? "", item.source ?? ""],
    }),
  );
}

/**
 * Поиск по доске. Раньше здесь стояла подстрока по склеенной строке — на живом
 * снимке это значило «аналитик москва» → ноль, а «спб» → одна вакансия вместо
 * семидесяти петербургских. Теперь отбор идёт тем же ранкером, что и на карте
 * (`search.ts`): несколько слов, синонимы городов, транслит, опечатка.
 * Пустой запрос возвращает весь список.
 */
export function filterVacancies(
  list: readonly VacancyItem[],
  query: string,
): VacancyItem[] {
  if (!query.trim()) return [...list];
  return rank(vacancySearchIndex(list), query).items;
}
