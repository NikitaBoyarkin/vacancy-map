/**
 * Хлебные крошки как данные. Компонент `Breadcrumbs.astro` только рисует —
 * поэтому формы маршрутов проверяются bun-тестом, а не глазами в браузере.
 *
 * Правило: крошки строятся из формы маршрута, а не из frontmatter. Исключение
 * одно — `/vacancy/<id>/`: в пути нет родителя, поэтому компания приходит
 * аргументом из той же записи, что рендерит страницу. Второго источника истины
 * нет: `company` берётся из `entry.data`, а не из отдельной коллекции.
 *
 * `href` — путь от корня сайта без `base`: префикс ставит компонент.
 */

export type Crumb = { name: string; href?: string };

const MAP: Crumb = { name: "Карта", href: "/" };

export const roleCrumbs = (role: string, slug: string): Crumb[] => [
  MAP,
  { name: "Роли", href: "/role/" },
  { name: role, href: `/role/${slug}/` },
];

export const companyCrumbs = (company: string, slug: string): Crumb[] => [
  MAP,
  { name: "Компании", href: "/company/" },
  { name: company, href: `/company/${slug}/` },
];

/**
 * `parent` — работодатель, если у него есть страница (`n >= 3`). Без страницы
 * крошка остаётся текстом: ссылка на 404 хуже её отсутствия.
 */
export const vacancyCrumbs = (title: string, parent?: Crumb | null): Crumb[] => [
  MAP,
  { name: "Компании", href: "/company/" },
  ...(parent ? [parent] : []),
  { name: title },
];

export const sectionCrumbs = (name: string, href: string): Crumb[] => [
  MAP,
  { name, href },
];
