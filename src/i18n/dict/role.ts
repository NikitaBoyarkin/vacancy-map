/**
 * Словарь: раздел «Роли» — индекс `/role/` и страница роли `/role/<slug>/`.
 *
 * `index.` — пять карточек индекса, `page.` — страница одной роли. Заголовки
 * ролей (`title.*`) лежат здесь, а не в `vocabulary.ts`: «продуктовый» — это тег
 * среза в данных, а «Продуктовые аналитики» — заголовок страницы, то есть наш
 * текст. Подпись значения в фильтре и в таблицах берётся из `roleLabel()`.
 *
 * Ключ `title.*` соответствует роли в данных через карту в компоненте: значение
 * снимка в ключ словаря не превращается, иначе `astro check` перестал бы видеть
 * опечатку.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  // Индекс ролей.
  "index.title": "Роли аналитиков — сколько платят по каждой",
  "index.description":
    "Пять ролей рынка аналитиков: число вакансий, доля с вилкой, медиана роли рядом с медианой рынка. Снимок hh.ru.",
  "index.h1": "Роли",
  "index.back": "К карте",
  "index.lead":
    "Пять ролей снимка от {date}. Медиана считается только по рублёвым вилкам, поэтому рядом стоит ",
  "index.lead.after":
    " — по скольким вилкам она посчитана. Вторая цифра — медиана всего рынка ({median}, n = {marketN}): разница с ней и есть положение роли.",
  "index.card.withSalary": "с вилкой",
  "index.card.roleMedian": "медиана роли",
  "index.card.marketMedian": "медиана рынка",
  "index.card.level": "на уровне рынка",
  "index.card.delta": "{sign}{value}% к рынку",
  "index.nav.aria": "Соседние разделы",
  "index.nav.company": "Компании — кто нанимает",
  "index.nav.changes": "Изменения между снимками",

  // Заголовки ролей: значение снимка → наш текст.
  "title.product": "Продуктовые аналитики",
  "title.data": "Аналитики данных",
  "title.bi": "BI- и веб-аналитики",
  "title.system": "Системные аналитики",
  "title.other": "Другие аналитики",

  // Страница роли.
  "page.title": "{role}: вилки, опыт и города",
  "page.description":
    "{count} вакансий этой роли в снимке hh.ru от {date}: медиана вилки {median} по {withSalary} вакансиям, p25–p75 — {p25}–{p75}. Опыт, города и работодатели.",
  "page.description.noMedian":
    "{count} вакансий этой роли в снимке hh.ru от {date}: вилка в рублях указана у {withSalary}, медиана не считается — вилок меньше трёх. Опыт, города и работодатели.",
  "page.back": "К карте",
  "page.lead":
    "{count} {vacancies} этой роли в снимке от {date}. Вилку в рублях указывают {withSalary} из {count} ({share}%) — медианы и квантили считаются только по ним.",
  "page.mapLink": "Открыть карту с фильтром роли «{role}»",
  "page.footer.eda": "Аналитика рынка",
  "page.footer.about": "Метод и ограничения",

  // Квантили вилки.
  "quantiles.title": "Квантили вилки",
  "quantiles.text":
    "p25 — четверть вилок ниже этого значения, p75 — четверть выше. В основе — {n} {ranges} роли; валютные вакансии в квантили не входят.",
  "quantiles.p25": "p25 · n = {n}",
  "quantiles.median": "медиана · n = {n}",
  "quantiles.p75": "p75 · n = {n}",
  "quantiles.aria":
    "Вилка роли {role}: p25 {p25}, медиана {median}, p75 {p75}, вилок {n}",
  "quantiles.label.p25": "p25 — {value}",
  "quantiles.label.median": "медиана — {value}",
  "quantiles.label.p75": "p75 — {value}",
  "quantiles.note":
    "Медиана не считается: рублёвых вилок меньше трёх. Покрытие вилками указано в таблицах рядом с каждым срезом.",
  "quantiles.few": "мало данных",

  // Опыт.
  "exp.title": "Опыт",
  "exp.text":
    "Срезы по опыту из карточки. Медиана считается при трёх и более рублёвых вилках; срезы меньше пяти вакансий не показываются.",
  "exp.note":
    "Ни один уровень опыта не набрал пяти вакансий — показывать срез было бы шумом.",

  // Города.
  "cities.title": "Города",
  "cities.text":
    "Пять городов с наибольшим числом вакансий роли. Город в таблице — ссылка на карту с уже выставленными фильтрами роли и города.",
  "cities.note": "Ни один город не набрал пяти вакансий роли.",

  // Работодатели.
  "employers.title": "Работодатели",
  "employers.text":
    "Пять работодателей с наибольшим числом вакансий роли. Доля считается от всех вакансий роли, включая тех, кто не попал в топ.",
  "employers.note": "Ни у одного работодателя нет трёх вакансий роли.",

  // Свежие вакансии.
  "fresh.title": "Свежие вакансии",
  "fresh.text":
    "Десять последних по дате публикации; ссылка ведёт на карточку с полным описанием.",
  "fresh.note": "Вакансий роли в снимке нет.",
  "fresh.noCompany": "компания не указана",

  // Таблицы срезов.
  "table.experience": "Опыт",
  "table.vacancies": "Вакансий",
  "table.withSalary": "С вилкой",
  "table.coverage": "Покрытие",
  "table.median": "Медиана",
  "table.city": "Город",
  "table.employer": "Работодатель",
  "table.share": "Доля роли",
  "row.covered": "{a} из {b} ({percent}%)",

  // Вилка одной вакансии в списке: те же ключи, что на странице работодателя.
  "fork.none": "вилка не указана",
  "fork.from": "от {value}",
  "fork.to": "до {value}",
  "fork.net": "на руки",
} as const;

const en: Record<keyof typeof ru, string> = {
  "index.title": "Analyst roles — what each one pays",
  "index.description":
    "The five roles of the analytics market: job counts, salary-range coverage, and each role's median next to the market median. hh.ru snapshot.",
  "index.h1": "Roles",
  "index.back": "To the map",
  "index.lead":
    "The five roles of the snapshot of {date}. A median is computed over ruble ranges only, so ",
  "index.lead.after":
    " next to it is the number of ranges it was computed over. The second figure is the median of the whole market ({median}, n = {marketN}): the gap to it is where the role stands.",
  "index.card.withSalary": "with a range",
  "index.card.roleMedian": "role median",
  "index.card.marketMedian": "market median",
  "index.card.level": "in line with the market",
  "index.card.delta": "{sign}{value}% vs the market",
  "index.nav.aria": "Neighbouring sections",
  "index.nav.company": "Companies — who hires",
  "index.nav.changes": "Changes between snapshots",

  "title.product": "Product analysts",
  "title.data": "Data analysts",
  "title.bi": "BI & web analysts",
  "title.system": "Systems analysts",
  "title.other": "Other analysts",

  "page.title": "{role}: ranges, experience and cities",
  "page.description":
    "{count} postings for this role in the hh.ru snapshot of {date}: median range {median} over {withSalary} postings, p25–p75 {p25}–{p75}. Experience, cities and employers.",
  "page.description.noMedian":
    "{count} postings for this role in the hh.ru snapshot of {date}: {withSalary} name a ruble range, so no median is published — fewer than three do. Experience, cities and employers.",
  "page.back": "To the map",
  "page.lead":
    "{count} {vacancies} for this role in the snapshot of {date}. {withSalary} of {count} ({share}%) name a ruble range — medians and quantiles are computed over those only.",
  "page.mapLink": "Open the map filtered to the role “{role}”",
  "page.footer.eda": "Market analysis",
  "page.footer.about": "Method and limitations",

  "quantiles.title": "Salary quantiles",
  "quantiles.text":
    "p25 — a quarter of the ranges sit below it, p75 — a quarter above. The base is {n} {ranges} of the role; non-ruble postings are not in the quantiles.",
  "quantiles.p25": "p25 · n = {n}",
  "quantiles.median": "median · n = {n}",
  "quantiles.p75": "p75 · n = {n}",
  "quantiles.aria":
    "Range of the {role} role: p25 {p25}, median {median}, p75 {p75}, {n} ranges",
  "quantiles.label.p25": "p25 — {value}",
  "quantiles.label.median": "median — {value}",
  "quantiles.label.p75": "p75 — {value}",
  "quantiles.note":
    "No median: fewer than three ruble ranges. Coverage by range is shown in the tables next to each slice.",
  "quantiles.few": "not enough data",

  "exp.title": "Experience",
  "exp.text":
    "Slices by the experience field from the posting. A median needs at least three ruble ranges; slices under five postings are not shown.",
  "exp.note": "No experience level reached five postings — a slice would only be noise.",

  "cities.title": "Cities",
  "cities.text":
    "The five cities with the most postings for the role. A city in the table links to the map with the role and city filters already set.",
  "cities.note": "No city reached five postings for the role.",

  "employers.title": "Employers",
  "employers.text":
    "The five employers with the most postings for the role. The share is taken over all postings of the role, including those outside the top.",
  "employers.note": "No employer has three postings for the role.",

  "fresh.title": "Latest jobs",
  "fresh.text":
    "The ten most recent by publication date; a link opens the card with the full description.",
  "fresh.note": "There are no postings for this role in the snapshot.",
  "fresh.noCompany": "company not named",

  "table.experience": "Experience",
  "table.vacancies": "Jobs",
  "table.withSalary": "With a range",
  "table.coverage": "Coverage",
  "table.median": "Median",
  "table.city": "City",
  "table.employer": "Employer",
  "table.share": "Share of the role",
  "row.covered": "{a} of {b} ({percent}%)",

  "fork.none": "range not specified",
  "fork.from": "from {value}",
  "fork.to": "up to {value}",
  "fork.net": "net",
};

export const role = { ru, en };
