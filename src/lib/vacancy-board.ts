/**
 * Доска вакансий `/vacancy/`: группировки, сортировки и отбор для вкладок.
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
}

export type VacancyGroupKey = "role" | "experience" | "workplace" | "salary" | "age";

export type VacancySortKey =
  | "published-desc"
  | "published-asc"
  | "salary-desc"
  | "salary-asc"
  | "title"
  | "company";

export const VACANCY_GROUPS: readonly { value: VacancyGroupKey; label: string }[] = [
  { value: "role", label: "По роли" },
  { value: "experience", label: "По опыту" },
  { value: "workplace", label: "По формату" },
  { value: "salary", label: "По вилке" },
  { value: "age", label: "По свежести" },
];

export const VACANCY_SORTS: readonly { value: VacancySortKey; label: string }[] = [
  { value: "published-desc", label: "Свежие: сначала новые" },
  { value: "published-asc", label: "Свежие: сначала старые" },
  { value: "salary-desc", label: "Вилка: больше" },
  { value: "salary-asc", label: "Вилка: меньше" },
  { value: "title", label: "Название: А→Я" },
  { value: "company", label: "Компания: А→Я" },
];

const GROUP_KEYS = VACANCY_GROUPS.map((row) => row.value);
const SORT_KEYS = VACANCY_SORTS.map((row) => row.value);

export function isVacancyGroup(value: string): value is VacancyGroupKey {
  return (GROUP_KEYS as string[]).includes(value);
}

export function isVacancySort(value: string): value is VacancySortKey {
  return (SORT_KEYS as string[]).includes(value);
}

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

type Band = { id: string; label: string; upTo: number };

/**
 * Денежные полосы: верхняя граница строгая — 150 000 ₽ ещё «100–150 тыс.».
 * Вакансия без рублёвой вилки в эти группы не попадает вообще.
 */
const SALARY_BANDS: readonly Band[] = [
  { id: "salary-lt100", label: "до 100 тыс. ₽", upTo: 100_000 },
  { id: "salary-100-150", label: "100–150 тыс. ₽", upTo: 150_000 },
  { id: "salary-150-200", label: "150–200 тыс. ₽", upTo: 200_000 },
  { id: "salary-200", label: "200 тыс. ₽ и выше", upTo: Number.POSITIVE_INFINITY },
];

/** Полосы свежести: те же границы, что окна hh (`до суток`, `1–3 дня`, …). */
const AGE_BANDS: readonly Band[] = [
  { id: "age-today", label: "день снимка", upTo: 1 },
  { id: "age-1-3", label: "1–3 дня", upTo: 4 },
  { id: "age-4-7", label: "4–7 дней", upTo: 8 },
  { id: "age-older", label: "старше недели", upTo: Number.POSITIVE_INFINITY },
];

export type GroupDescriptor = { id: string; label: string; order: number | string };

/**
 * Ключ, подпись и порядок группы для одной вакансии. Формат — не полоса:
 * его группы упорядочиваются по числу вакансий в `vacancyBoard`, потому что
 * у «офис / гибрид» нет естественного места в фиксированной шкале.
 */
export function describeVacancyGroup(
  item: VacancyItem,
  key: VacancyGroupKey,
  snapshot: string,
): GroupDescriptor {
  switch (key) {
    case "role": {
      const order = ROLES.indexOf(item.role);
      return { id: `role-${item.role}`, label: item.role, order: order === -1 ? 99 : order };
    }
    case "experience": {
      const order = EXPERIENCE_ORDER.indexOf(item.experience);
      return {
        id: `experience-${item.experience}`,
        label: item.experience,
        order: order === -1 ? 99 : order,
      };
    }
    case "workplace": {
      const label = item.workplace.trim() || "не указан";
      return { id: `workplace-${label}`, label, order: 0 };
    }
    case "salary": {
      const mid = rubMid(item);
      // Подпись честная: сюда попадают и вакансии без вилки, и те, у кого
      // вилка в другой валюте — рублей нет, сравнивать нечего.
      if (mid === null) return { id: "salary-none", label: "без рублёвой вилки", order: 99 };
      const index = SALARY_BANDS.findIndex((band) => mid < band.upTo);
      const at = index === -1 ? SALARY_BANDS.length - 1 : index;
      return { id: SALARY_BANDS[at].id, label: SALARY_BANDS[at].label, order: at };
    }
    case "age": {
      const age = ageInDays(item.published, snapshot);
      const index = AGE_BANDS.findIndex((band) => age < band.upTo);
      const at = index === -1 ? AGE_BANDS.length - 1 : index;
      return { id: AGE_BANDS[at].id, label: AGE_BANDS[at].label, order: at };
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
 * Колонки доски: сортировка по всей выборке, затем нарезка на группы.
 * Формат сортируется по числу вакансий (крупные форматы — первыми), деньги и
 * возраст — по своей шкале, потому что там границы означают порядок, а не ранг.
 * Вход не мутируется.
 */
export function vacancyBoard(
  list: readonly VacancyItem[],
  group: VacancyGroupKey,
  sort: VacancySortKey,
  snapshot: string,
): VacancyBoardGroup[] {
  const sorted = [...list].sort(compareVacancies(sort));

  const buckets = new Map<string, VacancyBoardGroup>();
  for (const item of sorted) {
    const { id, label, order } = describeVacancyGroup(item, group, snapshot);
    let bucket = buckets.get(id);
    if (!bucket) {
      bucket = { key: id, label, items: [], vacancies: 0, order };
      buckets.set(id, bucket);
    }
    bucket.items.push(item);
    bucket.vacancies += 1;
  }

  const groups = [...buckets.values()];
  if (group === "workplace") {
    groups.sort((a, b) => b.vacancies - a.vacancies || a.label.localeCompare(b.label, "ru"));
  } else {
    groups.sort((a, b) => Number(a.order) - Number(b.order));
  }
  return groups;
}

/** «12 вакансий» — подпись колонки; склонение считается здесь, а не в разметке. */
export function boardCountLabel(count: number): string {
  return `${count} ${vacanciesWord(count)}`;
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
      // подсказке поиска, остальные — прямо в карточке).
      tags: [item.role, item.experience, item.workplace, item.grade ?? ""],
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
