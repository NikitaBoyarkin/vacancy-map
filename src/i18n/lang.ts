/**
 * Языки сайта и адресация.
 *
 * Русский живёт в корне (`/about/`), английский — под префиксом `/en/`
 * (`/en/about/`). Дефолтный язык не переезжает: старые ссылки, sitemap и
 * поисковая выдача остаются на месте, а второй язык — надстройка.
 *
 * Модуль чистый и браузерный: его импортируют и `.astro`-страницы, и
 * клиентские скрипты (`map.ts`, `eda.ts`). Поэтому здесь нет `node:fs` и нет
 * чтения файлов — только строки и `BASE_URL`.
 */

export const LANGS = ["ru", "en"] as const;

export type Lang = (typeof LANGS)[number];

export const DEFAULT_LANG: Lang = "ru";

/** Языки для переключателя: подпись — та, которой этот язык называет себя. */
export const LANG_LABELS: Record<Lang, { short: string; name: string; htmlLang: string }> = {
  ru: { short: "RU", name: "Русский", htmlLang: "ru" },
  en: { short: "EN", name: "English", htmlLang: "en" },
};

export function isLang(value: unknown): value is Lang {
  return value === "ru" || value === "en";
}

/**
 * `lang` из адреса: всё, что не `en`, — русский. Так опечатка в адресе
 * (`/de/about/`) не создаёт третьего языка, а отдаёт дефолтный.
 */
export function langFromPath(pathname: string): Lang {
  return /^\/en(\/|$)/.test(stripBase(pathname)) ? "en" : "ru";
}

/**
 * `BASE_URL` без хвостового слэша: `/vacancy-map` (в dev — пустая строка).
 *
 * `try` — не перестраховка: модуль импортируют bun-тесты (`tests/nav-active`),
 * а там `import.meta.env` нет вовсе. Vite подставляет литерал на сборке, поэтому
 * в браузере и на сервере значение настоящее, а в тесте остаётся пустая база —
 * ровно то, что нужно проверкам путей.
 */
const BASE = ((): string => {
  try {
    return import.meta.env.BASE_URL.replace(/\/+$/, "");
  } catch {
    return "";
  }
})();

/** `BASE_URL` с хвостовым слэшем — для склейки с относительным путём. */
export const BASE_SLASH = `${BASE}/`;

/** Путь без `base`: `/vacancy-map/en/about/` → `/en/about/`. */
export function stripBase(pathname: string): string {
  if (!BASE) return pathname;
  if (pathname === BASE) return "/";
  return pathname.startsWith(`${BASE}/`) ? pathname.slice(BASE.length) : pathname;
}

/** Путь без `base` и без языка: `/en/city/x/` → `/city/x/`. */
export function stripLang(pathname: string): string {
  const path = stripBase(pathname).replace(/^\/en(?=\/|$)/, "");
  return path === "" ? "/" : path;
}

/** Префикс языка в адресе: пустая строка для русского, `en/` для английского. */
export function langPrefix(lang: Lang): string {
  return lang === "en" ? "en/" : "";
}

/**
 * Ссылка от корня сайта с учётом базы и языка.
 * `href("en", "about/")` → `/vacancy-map/en/about/`.
 */
export function href(lang: Lang, path = ""): string {
  return `${BASE}/${langPrefix(lang)}${path.replace(/^\/+/, "")}`;
}

/**
 * Тот же адрес на другом языке — для переключателя в меню.
 *
 * Ведёт на ту же страницу, а не на главную: читатель, стоящий на вакансии,
 * после смены языка обязан остаться на ней. Параметр `from` обязателен, чтобы
 * не угадывать язык по адресу дважды и не терять `/en/` в пути без базы.
 */
export function counterpartHref(pathname: string, to: Lang): string {
  const path = stripLang(pathname);
  // У 404 нет пары: страница ошибки существует один раз, в дефолтном языке, и
  // `/en/404/` сборка не создаёт. Ссылка «та же страница на английском» вела бы
  // в никуда ровно на той странице, куда попадает потерянный читатель.
  if (/^\/404(?:\.html)?\/?$/.test(path)) return `${BASE}/${langPrefix(to)}`;
  return `${BASE}/${langPrefix(to)}${path.replace(/^\/+/, "")}`;
}

/**
 * Абсолютный адрес страницы: канонический `<link>` и hreflang-альтернативы.
 * `canonicalUrl(site, "/en/about/")`.
 */
export function canonicalUrl(site: URL | string, path: string): string {
  const origin = String(site).replace(/\/+$/, "");
  const clean = path.startsWith("/") ? path : `/${path}`;
  return new URL(`${BASE}${clean}`, origin).href.replace(/([^:])\/{2,}/g, "$1/");
}
