/**
 * Словарь: оболочка сайта — шапка, меню, подвал, переключатель языка.
 *
 * Ключ начинается с назначения строки (`nav.`, `sidebar.`, `footer.`), а не с
 * имени компонента: один и тот же пункт рисуют шапка, боковое меню и `<noscript>`,
 * и три разные копии подписи разошлись бы на первой же правке.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  "brand.name": "Аналитики",
  "brand.sub": "карта рынка",
  "brand.title": "Карта вакансий аналитиков России",
  "dataset.name": "Карта вакансий продуктовой и дата-аналитики России",
  "nav.map": "Карта",
  "nav.vacancy": "Вакансии",
  "nav.eda": "Аналитика",
  "nav.role": "Роли",
  "nav.city": "Города",
  "nav.company": "Компании",
  "nav.graph": "Граф",
  "nav.changes": "Изменения",
  "nav.about": "Метод",

  "nav.menu": "Меню разделов",
  "nav.sections": "Разделы сайта",
  "nav.quick": "Основные разделы",

  "search.label": "Поиск по вакансиям",
  "search.placeholder": "Найти",

  "saved.compare": "Сравнить отложенные",

  "theme.toggle": "Сменить тему",
  "theme.dark": "Тёмная",
  "theme.light": "Светлая",
  "theme.cyberpunk": "Киберпанк",

  "sidebar.title": "Разделы",
  "sidebar.close": "Закрыть меню",
  "sidebar.snapshot": "hh.ru и другие источники, {date}",
  "sidebar.ago": "назад",
  "sidebar.today": "снят сегодня",
  "sidebar.stale": "снимок устарел: сборка не проходит",
  "sidebar.scrim": "Закрыть меню",

  "lang.switch": "Язык сайта",
  "lang.toEn": "Читать эту страницу по-английски",
  "lang.toRu": "Читать эту страницу по-русски",
  "lang.current": "Текущий язык",

  "out.label": "Ссылки автора",
  "out.title": "Автор",
  "out.community": "Комьюнити",
  "out.portfolio": "Портфолио",
  "out.telegram": "Написать в Telegram",
  "out.newTab": "(откроется в новой вкладке)",

  "crumbs.label": "Хлебные крошки",

  "skip.link": "К содержимому",

  "footer.data": "Данные hh.ru и карьерных сайтов, снимок {date}. Проект не аффилирован с hh.ru.",
  "footer.method": "Метод и ограничения",

  "og.alt": "NBxHammer — карта рынка труда аналитиков",

  "updated.title": "Не нашли страницу — ищите вакансию",
} as const;

const en: Record<keyof typeof ru, string> = {
  "brand.name": "Analysts",
  "brand.sub": "market map",
  "brand.title": "Analyst job market map of Russia",
  "dataset.name": "Product and data analyst job market map of Russia",

  "nav.map": "Map",
  "nav.vacancy": "Jobs",
  "nav.eda": "Analysis",
  "nav.role": "Roles",
  "nav.city": "Cities",
  "nav.company": "Companies",
  "nav.graph": "Graph",
  "nav.changes": "Changes",
  "nav.about": "Method",

  "nav.menu": "Section menu",
  "nav.sections": "Site sections",
  "nav.quick": "Main sections",

  "search.label": "Search jobs",
  "search.placeholder": "Search",

  "saved.compare": "Compare saved jobs",

  "theme.toggle": "Change theme",
  "theme.dark": "Dark",
  "theme.light": "Light",
  "theme.cyberpunk": "Cyberpunk",

  "sidebar.title": "Sections",
  "sidebar.close": "Close menu",
  "sidebar.snapshot": "hh.ru and other sources, {date}",
  "sidebar.ago": "ago",
  "sidebar.today": "taken today",
  "sidebar.stale": "snapshot is stale: the build is not running",
  "sidebar.scrim": "Close menu",

  "lang.switch": "Site language",
  "lang.toEn": "Read this page in English",
  "lang.toRu": "Read this page in Russian",
  "lang.current": "Current language",

  "out.label": "Author links",
  "out.title": "Author",
  "out.community": "Community",
  "out.portfolio": "Portfolio",
  "out.telegram": "Message on Telegram",
  "out.newTab": "(opens in a new tab)",

  "crumbs.label": "Breadcrumbs",

  "skip.link": "Skip to content",

  "footer.data": "Data from hh.ru and careers sites, snapshot {date}. This project is not affiliated with hh.ru.",
  "footer.method": "Method and limitations",

  "og.alt": "NBxHammer — analyst job market map",

  "updated.title": "Page not found — try a job search",
};

export const chrome = { ru, en };
