/**
 * Фильтры карты: вилка, чекбоксы, состояние в URL. Всё здесь — чистые
 * функции без DOM и без `state` из `map.ts`, поэтому проверяются тестом, а не
 * только глазами в браузере.
 *
 * Два правила дороже остальных:
 *   - `min`/`max` из URL валидируются, а не принимаются на веру: `?max=0` —
 *     это валидный фильтр, а не «пусто», поэтому восстановление идёт по
 *     наличию ключа, а не по truthiness значения;
 *   - вакансия без вилки проходит вилку только на полном диапазоне. Иначе
 *     «0 — 500 000+» молча выбрасывало бы все вакансии без вилки.
 */

export const SALARY_TOP = 500000;

export type ParseOptions = {
  /** Верх диапазона ползунка; подменяется в тестах, чтобы не зависеть от данных. */
  salaryTop?: number;
};

export type ParsedFilters = {
  query: string;
  city: string;
  exp: number[];
  roles: number[];
  formats: string[];
  salaryMin: number;
  salaryMax: number;
  salaryOnly: boolean;
  shortlistOnly: boolean;
  sort: string;
  group: string;
};

/** Состояние, из которого собирается URL. `Iterable`, чтобы принимать Set из `map.ts`. */
export type QueryState = {
  query: string;
  city: string;
  exp: Iterable<number>;
  roles: Iterable<number>;
  formats: Iterable<string>;
  salaryMin: number;
  salaryMax: number;
  salaryOnly: boolean;
  shortlistOnly: boolean;
  sort: string;
  group: string;
};

export function clampSalary(value: number, top: number = SALARY_TOP): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), top);
}

function listOf(params: URLSearchParams, key: string): string[] {
  return (params.get(key) || "").split(",").filter(Boolean);
}

/**
 * Число из параметра или `null`, если параметра нет либо он не число.
 * Пустая строка (`?min=`) — тот же «нет», что и отсутствие ключа.
 */
function numberParam(params: URLSearchParams, key: string): number | null {
  const raw = params.get(key);
  if (raw === null || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function flagParam(params: URLSearchParams, key: string): boolean {
  const raw = params.get(key);
  return raw !== null && raw !== "" && raw !== "0";
}

/** Мусор в `?min=`/`?max=` не должен ронять фильтр: нечисла отбрасываются. */
function numberList(params: URLSearchParams, key: string): number[] {
  const values = listOf(params, key).map(Number).filter(Number.isInteger);
  return [...new Set(values)];
}

/**
 * Нормализованное состояние фильтров из строки запроса.
 *
 * `min`/`max` восстанавливаются по наличию ключа: `?max=0` — это валидная
 * верхняя граница, а `if (max)` терял бы её после перезагрузки. Нечисла и
 * отрицательные приводятся к границам домена, а перевёрнутый диапазон
 * меняется местами: пользователь прислал `?min=100000&max=50000`, и молча
 * показать пусто хуже, чем починить диапазон.
 */
export function parseFilterParams(
  search: string,
  opts: ParseOptions = {},
): ParsedFilters {
  const top = opts.salaryTop ?? SALARY_TOP;
  const params = new URLSearchParams(search);

  const rawMin = numberParam(params, "min");
  const rawMax = numberParam(params, "max");
  let salaryMin = clampSalary(rawMin ?? 0, top);
  let salaryMax = clampSalary(rawMax ?? top, top);
  if (salaryMin > salaryMax) [salaryMin, salaryMax] = [salaryMax, salaryMin];

  return {
    query: params.get("q") ?? "",
    city: params.get("city") ?? "",
    exp: numberList(params, "exp"),
    roles: numberList(params, "role"),
    formats: [...new Set(listOf(params, "fmt"))],
    salaryMin,
    salaryMax,
    salaryOnly: flagParam(params, "salaryOnly"),
    shortlistOnly: flagParam(params, "shortlistOnly"),
    sort: params.get("sort") || "relevance",
    group: params.get("g") || "none",
  };
}

/**
 * Строка запроса из состояния. Дефолты вычищаются, чтобы `?q=&min=0&max=500000`
 * не висел в адресной строке; `existing` сохраняет чужие параметры (utm и т.п.),
 * поэтому функция не выкидывает то, чего не ставила сама.
 */
export function buildQueryString(state: QueryState, existing = ""): string {
  const params = new URLSearchParams(existing);
  const set = (key: string, value: string) => {
    if (value) params.set(key, value);
    else params.delete(key);
  };
  set("q", state.query.trim());
  set("city", state.city);
  set("exp", Array.from(state.exp).join(","));
  set("role", Array.from(state.roles).join(","));
  set("fmt", Array.from(state.formats).join(","));
  set("min", state.salaryMin > 0 ? String(state.salaryMin) : "");
  set("max", state.salaryMax < SALARY_TOP ? String(state.salaryMax) : "");
  set("salaryOnly", state.salaryOnly ? "1" : "");
  set("shortlistOnly", state.shortlistOnly ? "1" : "");
  set("sort", state.sort === "relevance" ? "" : state.sort);
  set("g", state.group === "none" ? "" : state.group);
  return params.toString();
}

/**
 * Вакансия проходит вилку. Без вилки (`null`/`undefined`) — только когда фильтр
 * не сужен вовсе: полный диапазон означает «показывай всех», а не «показывай
 * тех, у кого вилка есть». Это же правило рисует и медиану.
 */
export function salaryMatches(
  mid: number | null | undefined,
  salaryMin: number,
  salaryMax: number,
): boolean {
  const narrowed = salaryMin > 0 || salaryMax < SALARY_TOP;
  if (!narrowed) return true;
  if (mid === null || mid === undefined) return false;
  return mid >= salaryMin && mid <= salaryMax;
}

/**
 * Компаратор по вилке. Вакансии без вилки — всегда в конце, независимо от
 * направления: иначе зарплатная сортировка начинается с 428 прочерков.
 * Равные вилки дают 0 — сортировка стабильна, исходный порядок не теряется.
 */
export function compareBySalary<T extends { mid?: number | null | undefined }>(
  dir: "asc" | "desc" = "desc",
): (a: T, b: T) => number {
  const sign = dir === "asc" ? 1 : -1;
  return (a: T, b: T): number => {
    const av = a.mid ?? null;
    const bv = b.mid ?? null;
    if (av === null && bv === null) return 0;
    if (av === null) return 1;
    if (bv === null) return -1;
    if (av === bv) return 0;
    return sign * (av - bv);
  };
}

/** Есть ли хоть один активный фильтр — по нему показывается кнопка `#reset`. */
export type FilterPresence = {
  exp: Iterable<number>;
  roles: Iterable<number>;
  formats: Iterable<string>;
  salaryOnly: boolean;
  shortlistOnly: boolean;
  city: string;
  salaryMin: number;
  salaryMax: number;
};

function nonEmpty(values: Iterable<unknown>): boolean {
  for (const _ of values) return true;
  return false;
}

export function hasActiveFilters(state: FilterPresence, query: string): boolean {
  return (
    nonEmpty(state.exp) ||
    nonEmpty(state.roles) ||
    nonEmpty(state.formats) ||
    state.salaryOnly ||
    state.shortlistOnly ||
    !!state.city ||
    state.salaryMin > 0 ||
    state.salaryMax < SALARY_TOP ||
    query.trim() !== ""
  );
}
