/**
 * Словарь: раздел «Города» — индекс `/city/` и страница города `/city/<slug>/`.
 *
 * Два маршрута в одном словаре, потому что это один раздел: `index.` — всё, что
 * видит читатель на списке городов, `page.` — на странице одного города. Общий
 * заголовок таблицы («Вакансий», «Медиана») стоит один раз на раздел, а не
 * копией на каждый маршрут.
 *
 * Название города в тексте не лежит: это данные снимка, их переводит
 * `cityLabel()` из `src/i18n/vocabulary.ts` (Москва → Moscow). Здесь только наш
 * текст и плейсхолдер `{city}`, в который страница подставляет подпись.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  // Список городов.
  "index.title": "Города — где ищут аналитиков",
  "index.description":
    "Города рынка аналитиков: число вакансий, покрытие вилками и медиана по каждому. Города с тремя и более вакансиями снимка hh.ru.",
  "index.h1": "Города",
  "index.back": "К карте",
  "index.lead":
    "{count} {cities} с тремя и более вакансиями снимка от {date}. Порог в три вакансии — тот же, по которому считается медиана: по одной-двум вилкам это шум. Остальные города видны на карте и в фильтре, но отдельной страницы не получают.",
  "index.table.city": "Город",
  "index.table.vacancies": "Вакансий",
  "index.table.withSalary": "С вилкой",
  "index.table.coverage": "Покрытие",
  "index.table.median": "Медиана",
  "index.note.before":
    "Медиана считается только по рублёвым вилкам, поэтому рядом стоит покрытие: у города из трёх вакансий она может быть «мало данных». Карта с фильтром города —",
  "index.note.link": "на главной",
  "index.note.after": ".",

  // Страница города.
  "page.title": "Вакансии аналитиков: {city} — медиана вилки и роли",
  "page.description":
    "{city}: {count} {vacancies} в снимке hh.ru от {date}: медиана вилки {median}, вилок {withSalary}. Роли, опыт и работодатели.",
  "page.description.noMedian":
    "{city}: {count} {vacancies} в снимке hh.ru от {date}: рублёвых вилок {withSalary}, медиана не считается. Роли, опыт и работодатели.",
  "page.back": "Все города",
  "page.lead":
    "{count} {vacancies} снимка от {date} — это {share}% рынка. Рублёвую вилку указывают {withSalary} из {count}; медиана и квантили считаются только по ним.",
  "page.mapLink": "Открыть карту с фильтром «{city}»",

  "salary.title": "Вилка",
  "salary.p25": "p25 · n = {n}",
  "salary.median": "медиана · n = {n}",
  "salary.p75": "p75 · n = {n}",
  "salary.note":
    "Медиана не считается: рублёвых вилок меньше трёх. Это не ошибка города — это честное «данных мало».",

  "roles.title": "Роли",
  "experience.title": "Опыт",
  "table.role": "Роль",
  "table.experience": "Опыт",
  "table.vacancies": "Вакансий",
  "table.withSalary": "С вилкой",
  "table.median": "Медиана",

  "employers.title": "Работодатели",
  "employers.empty": "Работодателей с вакансиями в этом городе нет.",

  "fresh.title": "Свежие вакансии",
  "fresh.noCompany": "компания не указана",

  "similar.title": "Другие города",
  "similar.note.before":
    "Хаб города существует при трёх и более вакансиях. Меньшие города видны на карте и в фильтре. Вернуться к связям рынка —",
  "similar.note.link": "граф",
  "similar.note.after": ".",

  // Заглушки данных, а не имя работодателя.
  "label.noCity": "Без города",
  "label.few": "мало данных",
} as const;

const en: Record<keyof typeof ru, string> = {
  "index.title": "Cities — where analysts are hired",
  "index.description":
    "The analytics market by city: job counts, salary-range coverage and a median for each. Cities with three or more postings in the hh.ru snapshot.",
  "index.h1": "Cities",
  "index.back": "To the map",
  "index.lead":
    "{count} {cities} with three or more postings in the snapshot of {date}. The threshold of three is the same one the median uses: one or two ranges is noise. The other cities are visible on the map and in the filter, but they do not get a page of their own.",
  "index.table.city": "City",
  "index.table.vacancies": "Jobs",
  "index.table.withSalary": "With a range",
  "index.table.coverage": "Coverage",
  "index.table.median": "Median",
  "index.note.before":
    "A median is computed over ruble ranges only, so coverage stands next to it: for a city with three postings it may read “not enough data”. A map filtered to one city is",
  "index.note.link": "on the main page",
  "index.note.after": ".",

  "page.title": "Analytics jobs: {city} — median range and roles",
  "page.description":
    "{city}: {count} {vacancies} in the hh.ru snapshot of {date}, median range {median} over {withSalary} ranges. Roles, experience and employers.",
  "page.description.noMedian":
    "{city}: {count} {vacancies} in the hh.ru snapshot of {date}: {withSalary} ruble ranges, so no median is published. Roles, experience and employers.",
  "page.back": "All cities",
  "page.lead":
    "{count} {vacancies} in the snapshot of {date} — {share}% of the market. {withSalary} of {count} name a ruble range; medians and quantiles are computed over those only.",
  "page.mapLink": "Open the map filtered to “{city}”",

  "salary.title": "Salary range",
  "salary.p25": "p25 · n = {n}",
  "salary.median": "median · n = {n}",
  "salary.p75": "p75 · n = {n}",
  "salary.note":
    "No median: fewer than three ruble ranges. That is not a fault of the city — it is an honest “not enough data”.",

  "roles.title": "Roles",
  "experience.title": "Experience",
  "table.role": "Role",
  "table.experience": "Experience",
  "table.vacancies": "Jobs",
  "table.withSalary": "With a range",
  "table.median": "Median",

  "employers.title": "Employers",
  "employers.empty": "No employer has postings in this city.",

  "fresh.title": "Latest jobs",
  "fresh.noCompany": "company not named",

  "similar.title": "Other cities",
  "similar.note.before":
    "A city gets a page at three or more postings. Smaller cities are visible on the map and in the filter. Back to how the market connects —",
  "similar.note.link": "the graph",
  "similar.note.after": ".",

  "label.noCity": "No city named",
  "label.few": "not enough data",
};

export const city = { ru, en };
