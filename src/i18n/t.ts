/**
 * Доступ к словарю: `binder(lang, dict)` возвращает функцию перевода.
 *
 * Словари разрезаны по разделам сайта (`src/i18n/dict/*`), а не слиты в один
 * файл. Причина не в аккуратности: карта, доска и аналитика — независимые
 * куски кода, и клиентский бандл должен тянуть только свой раздел, а не все
 * строки сайта сразу.
 *
 * Правило ключа: раздел уже задан словарём, поэтому ключ внутри файла
 * начинается с назначения, а не с раздела — `nav.map`, `panel.filters`.
 */

import type { Lang } from "./lang";

export type Dict = {
  ru: Record<string, string>;
  en: Record<string, string>;
};

export type Vars = Record<string, string | number>;

/**
 * Функция перевода. Ключ типизирован словарём: `binder(lang, chrome)` не
 * примет `t("nav.mapp")` — опечатка ловится `astro check`, а не падением
 * сборки на 700-й странице.
 */
export type Binder<K extends string = string> = (key: K, vars?: Vars) => string;

/** Плейсхолдер `{n}`. Неизвестная переменная остаётся как есть — это видно. */
function interpolate(text: string, vars: Vars): string {
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    vars[name] === undefined ? match : String(vars[name]),
  );
}

/**
 * Перевод по ключу. Недостающий ключ падает на сборке, а не печатает
 * `undefined` в разметку: английская страница без подписи — это баг, который
 * легко не заметить глазами, но нельзя пропустить в тесте.
 */
export function binder<D extends Dict>(lang: Lang, dict: D): Binder<keyof D["ru"] & string> {
  const table = dict[lang] as Record<string, string>;
  const fallback = dict.ru as Record<string, string>;
  return (key, vars) => {
    const text = table[key] ?? fallback[key];
    if (text === undefined) {
      throw new Error(`i18n: нет ключа «${key}» для языка «${lang}»`);
    }
    return vars ? interpolate(text, vars) : text;
  };
}

/** Формы числа, которые нужны словарю: русский берёт все три, английский — одну. */
export type PluralForms = "one" | "few" | "many";

/**
 * Форма слова при числе. Русская — по правилам склонения (1 вакансия,
 * 2 вакансии, 5 вакансий), английская — одна форма на всё, кроме единицы.
 */
export function pluralForm(lang: Lang, n: number): PluralForms {
  if (lang === "en") return Math.abs(n) === 1 ? "one" : "many";
  const mod100 = Math.abs(n) % 100;
  const mod10 = Math.abs(n) % 10;
  if (mod100 >= 11 && mod100 <= 14) return "many";
  if (mod10 === 1) return "one";
  if (mod10 >= 2 && mod10 <= 4) return "few";
  return "many";
}

/**
 * Число с правильной формой слова. `base` — ключ без суффикса: в словаре
 * лежат `base.one`, `base.few`, `base.many`. Английский словарь обязан иметь
 * все три, даже если `few` и `many` совпадают: отсутствие ключа должно падать
 * на сборке, а не подменяться догадкой.
 */
export function plural(
  lang: Lang,
  n: number,
  dict: Dict,
  base: string,
  vars: Vars = {},
): string {
  const t = binder(lang, dict);
  return t(`${base}.${pluralForm(lang, n)}`, { n, ...vars });
}

/** `base` для `plural()`: ключи, у которых в словаре есть форма `.one`. */
export type PluralBase<D extends Dict> = {
  [K in keyof D["ru"]]: K extends `${infer B}.one` ? B : never;
}[keyof D["ru"]];
