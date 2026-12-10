/**
 * Хлебные крошки как данные. Компонент `Breadcrumbs.astro` только рисует —
 * поэтому формы маршрутов проверяются bun-тестом, а не глазами в браузере.
 *
 * Правило: крошки строятся из формы маршрута, а не из frontmatter. Исключение
 * одно — `/vacancy/<id>/`: в пути нет родителя, поэтому компания приходит
 * аргументом из той же записи, что рендерит страницу. Второго источника истины
 * нет: `company` берётся из `entry.data`, а не из отдельной коллекции.
 *
 * `href` — путь от корня сайта **без** `base` и без языка: префикс ставит
 * компонент, который знает текущий язык. Подписи уровней берутся из словаря
 * оболочки: «Карта» на английской странице — это «Map», а не русское слово с
 * переведённым адресом.
 */

import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { chrome } from "../i18n/dict/chrome";

export type Crumb = { name: string; href?: string };

/**
 * Последняя крошка — текущая страница, поэтому без `href`: компонент рисует её
 * `<span aria-current="page">`, а `breadcrumbList` — без `item` (так требует
 * schema.org). Ссылка страницы на саму себя в разметке — шум.
 */
const mapCrumb = (name: string): Crumb => ({ name, href: "/" });

export const roleCrumbs = (lang: Lang, role: string): Crumb[] => {
  const t = binder(lang, chrome);
  return [mapCrumb(t("nav.map")), { name: t("nav.role"), href: "/role/" }, { name: role }];
};

export const companyCrumbs = (lang: Lang, company: string): Crumb[] => {
  const t = binder(lang, chrome);
  return [mapCrumb(t("nav.map")), { name: t("nav.company"), href: "/company/" }, { name: company }];
};

export const cityCrumbs = (lang: Lang, city: string): Crumb[] => {
  const t = binder(lang, chrome);
  return [mapCrumb(t("nav.map")), { name: t("nav.city"), href: "/city/" }, { name: city }];
};

/**
 * `parent` — работодатель, если у него есть страница (`n >= 3`). Без страницы
 * крошка остаётся текстом: ссылка на 404 хуже её отсутствия.
 */
export const vacancyCrumbs = (lang: Lang, title: string, parent?: Crumb | null): Crumb[] => {
  const t = binder(lang, chrome);
  return [
    mapCrumb(t("nav.map")),
    { name: t("nav.company"), href: "/company/" },
    ...(parent ? [parent] : []),
    { name: title },
  ];
};

/** Раздел верхнего уровня: крошка текущая, поэтому без `href`. */
export const sectionCrumbs = (lang: Lang, name: string): Crumb[] => [
  mapCrumb(binder(lang, chrome)("nav.map")),
  { name },
];
