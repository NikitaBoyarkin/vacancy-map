import { industryOf, type IndustryId } from "../data/industries";

/**
 * Агрегаты для страниц `/role/`, `/company/`, `/changes/`. Здесь только чистые
 * функции поверх массива записей: ни DOM, ни `fs`, ни `astro:content` — поэтому
 * все числа проверяются bun-тестом, а не глазами на странице.
 *
 * Три правила дороже остальных:
 *   - валюта — одна ось. `rubMids` — единственное место, где отбираются вилки:
 *     рубль и непустой `mid`. Смешать валюты в одной медиане нельзя;
 *   - маленькая выборка не получает медиану: `salaryStats` возвращает `null`
 *     при `n < 3`, а `cellFor` честно отдаёт `source` и `n` той ступени, из
 *     которой число взято;
 *   - `withSalary` возвращается всегда, чтобы страница печатала «n из N», а не
 *     выдавала покрытие за всю выборку.
 */

/** Канонический список ролей. Он же — тип: раньше массив был скопирован
 *  восемь раз, и добавить шестую роль значило не забыть восемь файлов. */
export const ROLES = ["продуктовый", "данные", "BI и веб", "системный", "другое"] as const;

export type Role = (typeof ROLES)[number];

export type Experience =
  | "без опыта"
  | "1–3 года"
  | "3–6 лет"
  | "6+ лет"
  | "не указан";

/** ISO-4217: список открыт намеренно. Закрытый союз означал, что первая же
 *  вакансия в BYN или AMD роняет `astro sync` и вместе с ним всю сборку.
 *  В медианы по-прежнему попадает только `"RUR"` — это решает `rubMids`. */
export type Currency = string;

/** Подмножество полей frontmatter вакансии, нужное агрегатам. */
export interface Row {
  id: number;
  company: string;
  city: string;
  role: Role;
  grade: "стажёр" | "junior" | "middle" | "senior" | "lead" | null;
  experience: Experience;
  workplace: string;
  salaryFrom: number | null;
  salaryTo: number | null;
  mid: number | null;
  currency: Currency | null;
  gross: boolean | null;
  published: string; // YYYY-MM-DD; у источника без даты — пустая строка
  /** Источник строки (`hh.ru` или домен карьерного сайта); у снимка hh не задан. */
  source?: string;
  /** Адрес страницы объявления у источника (для ссылки с карточки). */
  url?: string;
}

/** Адрес страницы вакансии без префикса языка: у других источников — `/vacancy/source/<id>/`. */
export function vacancyUrl(row: { id: number; source?: string | null }): string {
  return row.source ? `vacancy/source/${row.id}/` : `vacancy/${row.id}/`;
}

export type SalaryStats = {
  n: number;
  p25: number;
  median: number;
  p75: number;
};

/** Линейная интерполяция по уже отсортированному массиву. Тип 7 (R по умолчанию). */
function quantile(sorted: readonly number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Процентили вилки. `null`, если значений меньше трёх: медиана по двум числам
 * выглядит как факт, но фактом не является. Вход не мутируется.
 */
export function salaryStats(mids: number[]): SalaryStats | null {
  const values = mids.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  const n = values.length;
  if (n < 3) return null;
  return {
    n,
    p25: quantile(values, 0.25),
    median: quantile(values, 0.5),
    p75: quantile(values, 0.75),
  };
}

/**
 * Вилки в рублях — единственный источник чисел для медиан. Не-рублёвые
 * валюты и пустой `mid` отбрасываются здесь и только здесь.
 */
export function rubMids(rows: Row[]): number[] {
  const values: number[] = [];
  for (const row of rows) {
    if (row.currency === "RUR" && row.mid !== null && Number.isFinite(row.mid)) {
      values.push(row.mid);
    }
  }
  return values;
}

export type CellSource = "роль и опыт" | "роль" | "опыт" | "весь рынок";

export type Cell = {
  n: number;
  median: number | null;
  withSalary: number;
  source: CellSource;
};

/** Ячейка роль×опыт: выборка, медиана и честное покрытие вилкой. */
function cellOf(rows: Row[], source: CellSource): Cell {
  const mids = rubMids(rows);
  return {
    n: rows.length,
    // Медиана идёт через `salaryStats`, поэтому `null` и при < 3 вилках:
    // ступень может выиграть по n, но не иметь достаточной зарплатной выборки.
    median: salaryStats(mids)?.median ?? null,
    withSalary: mids.length,
    source,
  };
}

/**
 * Fallback-цепочка: роль×опыт → роль → опыт → вся выборка. Первая ступень с
 * `n >= 3` побеждает; если таких нет — `null`. `n` и `source` всегда относятся
 * к одной и той же выборке, а не к запрошенной ячейке.
 */
export function cellFor(
  rows: Row[],
  opts: { role?: string; experience?: string } = {},
): Cell | null {
  const { role, experience } = opts;
  const steps: { rows: Row[]; source: CellSource }[] = [];

  if (role !== undefined && experience !== undefined) {
    steps.push({
      rows: rows.filter((row) => row.role === role && row.experience === experience),
      source: "роль и опыт",
    });
  }
  if (role !== undefined) {
    steps.push({
      rows: rows.filter((row) => row.role === role),
      source: "роль",
    });
  }
  if (experience !== undefined) {
    steps.push({
      rows: rows.filter((row) => row.experience === experience),
      source: "опыт",
    });
  }
  steps.push({ rows, source: "весь рынок" });

  for (const step of steps) {
    if (step.rows.length >= 3) return cellOf(step.rows, step.source);
  }
  return null;
}

export type Group = {
  key: string;
  rows: Row[];
  n: number;
  median: number | null;
  withSalary: number;
};

/**
 * Группы по произвольному ключу. Группы меньше пяти вакансий отбрасываются:
 * по трём записям медиана — шум. Порядок — по `n` по убыванию, при равенстве
 * по ключу, чтобы результат не зависел от порядка входа.
 */
export function groupBy(list: Row[], keyFn: (row: Row) => string): Group[] {
  const buckets = new Map<string, Row[]>();
  for (const row of list) {
    const key = keyFn(row);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(row);
    else buckets.set(key, [row]);
  }

  const groups: Group[] = [];
  for (const [key, rows] of buckets) {
    if (rows.length < 5) continue;
    const mids = rubMids(rows);
    groups.push({
      key,
      rows,
      n: rows.length,
      median: salaryStats(mids)?.median ?? null,
      withSalary: mids.length,
    });
  }

  groups.sort((a, b) => b.n - a.n || a.key.localeCompare(b.key, "ru"));
  return groups;
}

/** Транслит кириллицы — ручная таблица, без зависимостей и без `Intl`. */
const TRANSLIT: Record<string, string> = {
  а: "a",
  б: "b",
  в: "v",
  г: "g",
  д: "d",
  е: "e",
  ё: "e",
  ж: "zh",
  з: "z",
  и: "i",
  й: "y",
  к: "k",
  л: "l",
  м: "m",
  н: "n",
  о: "o",
  п: "p",
  р: "r",
  с: "s",
  т: "t",
  у: "u",
  ф: "f",
  х: "kh",
  ц: "ts",
  ч: "ch",
  ш: "sh",
  щ: "shch",
  ъ: "",
  ы: "y",
  ь: "",
  э: "e",
  ю: "yu",
  я: "ya",
};

/**
 * Слаг работодателя: строчная латиница, цифры и дефис. Один и тот же слаг для
 * «Яндекс» и «Yandex» — ожидаемо; разводит их `uniqueSlugs`.
 */
export function slugify(company: string): string {
  let out = "";
  for (const char of company.trim().toLowerCase()) {
    if (/[a-z0-9]/.test(char)) out += char;
    else if (TRANSLIT[char] !== undefined) out += TRANSLIT[char];
    else out += "-";
  }
  const slug = out
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
  return slug || "company";
}

/** djb2: быстрый детерминированный хеш, 4 hex-символа в суффиксе слага. */
function djb2(value: string): number {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) >>> 0;
  }
  return hash >>> 0;
}

function shortHash(value: string): string {
  return djb2(value).toString(16).padStart(8, "0").slice(-4);
}

/**
 * Уникальные слаги для набора имён. Если базовый слаг один у нескольких
 * разных написаний, суффикс `-<4 hex>` получают все участники коллизии:
 * результат не зависит от порядка входа и одинаков между сборками.
 * Повтор одного и того же имени даёт одну запись в `Map`.
 */
export function uniqueSlugs(names: string[]): Map<string, string> {
  const holders = new Map<string, Set<string>>();
  for (const name of names) {
    const base = slugify(name);
    const set = holders.get(base);
    if (set) set.add(name);
    else holders.set(base, new Set([name]));
  }

  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const name of names) {
    if (out.has(name)) continue;
    const base = slugify(name);
    let slug = (holders.get(base)?.size ?? 0) > 1 ? `${base}-${shortHash(name)}` : base;
    // Совпадение хешей у разных имён — почти невозможно, но слаг обязан быть
    // уникальным; счётчик детерминирован порядком первого появления.
    let attempt = 2;
    while (used.has(slug)) {
      slug = `${base}-${shortHash(name)}-${attempt}`;
      attempt += 1;
    }
    used.add(slug);
    out.set(name, slug);
  }
  return out;
}

export type CompanyEntry = {
  slug: string;
  company: string;
  n: number;
  median: number | null;
  withSalary: number;
  /** Доля от переданного массива, 0..1 (не проценты). */
  share: number;
  /** Кураторская отрасль из `src/data/industries.ts`, не поле снимка. */
  industry: IndustryId;
};

/**
 * Топ работодателей по числу вакансий. Работодатели с `n < 3` отбрасываются;
 * `share` считается от всего переданного массива, включая отброшенных, иначе
 * доли не складывались бы с общим числом.
 */
export function companyIndex(rows: Row[], limit = 60): CompanyEntry[] {
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const company = row.company.trim() || "Без компании";
    const bucket = buckets.get(company);
    if (bucket) bucket.push(row);
    else buckets.set(company, [row]);
  }

  const kept = [...buckets].filter(([, list]) => list.length >= 3);
  kept.sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ru"));
  const top = kept.slice(0, Math.max(0, limit));
  const slugs = uniqueSlugs(top.map(([company]) => company));
  const total = rows.length;

  return top.map(([company, list]) => {
    const mids = rubMids(list);
    return {
      slug: slugs.get(company) ?? slugify(company),
      company,
      n: list.length,
      median: salaryStats(mids)?.median ?? null,
      withSalary: mids.length,
      share: total > 0 ? list.length / total : 0,
      industry: industryOf(company),
    };
  });
}

export type CityEntry = {
  slug: string;
  city: string;
  n: number;
  median: number | null;
  withSalary: number;
};

/**
 * Города-хабы: те, где вакансий хотя бы три. Порог тот же, что у `salaryStats`:
 * по одной-двум вилкам медиана — шум, а страница города без медианы была бы
 * пустой оболочкой. Слаг разводит `uniqueSlugs`, как у компаний: `city` —
 * свободная строка, и ручной `slugify` дал бы коллизии.
 */
export function cityIndex(rows: Row[], min = 3): CityEntry[] {
  const buckets = new Map<string, Row[]>();
  for (const row of rows) {
    const city = row.city.trim() || "Без города";
    const bucket = buckets.get(city);
    if (bucket) bucket.push(row);
    else buckets.set(city, [row]);
  }

  const kept = [...buckets]
    .filter(([, list]) => list.length >= min)
    .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], "ru"));

  const slugs = uniqueSlugs(kept.map(([city]) => city));

  return kept.map(([city, list]) => {
    const mids = rubMids(list);
    return {
      slug: slugs.get(city) ?? slugify(city),
      city,
      n: list.length,
      median: salaryStats(mids)?.median ?? null,
      withSalary: mids.length,
    };
  });
}
