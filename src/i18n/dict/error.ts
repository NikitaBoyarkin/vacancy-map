/**
 * Словарь: страница 404.
 *
 * Одна страница на два языка — русский блок сверху, английский под ним (адрес
 * потерянной страницы не говорит, на каком языке её искали). Поэтому здесь два
 * независимых набора подписей, а не только перевод названий: кнопка поиска и
 * подсказка в поле — часть ответа, а не оболочки.
 */

const ru = {
  "title": "Страница не найдена — карта вакансий аналитиков",
  "description": "Такой страницы нет. Найдите роль, компанию или вакансию через карту рынка аналитики.",
  "heading": "Страница не найдена",
  "lead": "Такой страницы нет. Карта на месте.",
  "search.label": "Поиск по карте",
  "search.placeholder": "Роль, компания или вакансия",
  "search.submit": "Найти на карте",
} as const;

const en: Record<keyof typeof ru, string> = {
  "title": "Page not found — analyst job market map",
  "description": "There is no such page. Find a role, a company or a job through the analytics job market map.",
  "heading": "Page not found",
  "lead": "There is no such page. The map is still here.",
  "search.label": "Search the map",
  "search.placeholder": "Role, company or job",
  "search.submit": "Find on the map",
};

export const errorPage = { ru, en };
