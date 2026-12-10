/**
 * Словарь: раздел «Изменения» (`/changes/` и `/en/changes/`).
 *
 * Здесь лежит вся проза диффа двух снимков: подписи вкладок и колонок, лид
 * страницы, пояснения к таблицам и строки вкладки «Источник». Данные — названия
 * компаний, заголовки вакансий, города — остаются данными и в словарь не
 * попадают: их переводит `vocabulary.ts` (город — экзоним) или не переводит
 * никто (текст объявления).
 *
 * Цифры приходят плейсхолдерами `{prev}`, `{n}`, `{in}` — их подставляет
 * страница из снимка. Число, вписанное в словарь, пережило бы следующую замену
 * снимка и разошлось бы со `stats.json`.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  // Заголовок вкладки браузера и описания для поиска и соцсетей.
  "meta.title": "Что изменилось: {prev} — {curr}",
  "meta.titleFallback": "Что изменилось",
  "meta.description":
    "Снимки hh.ru за {prev} и {curr}: новые и выпавшие вакансии, дрейф медиан, вход и выход работодателей.",
  "meta.descriptionFallback": "Сравнение двух снимков рынка аналитиков.",

  "page.back": "К карте",
  "page.h1": "Сравниваем {prev} и {curr}",
  "page.lead":
    "Два снимка hh.ru. Это не тренд: двух точек мало для линии, поэтому ниже — разница между двумя датами. Число формулировок запроса между снимками менялось, так что разница в объёме выборки — это в первую очередь сам запрос, а не рынок. В каждом зарплатном числе рядом стоит n — сколько вакансий с вилкой его держит; медиана по меньшему числу вилок не считается.",
  "page.note":
    "Вакансий в снимке: {a} → {b}. Счётчик hh за 30 дней за те же даты — {hhA} → {hhB}: разница — объявления без координат и вакансии вне рынка (Data Scientist, AI Engineer), которые запрос находит по слову «данные».",
  "page.tooFew": "Нужно минимум два снимка — страница появится после следующего сбора.",

  // Карточки над вкладками.
  "card.sample": "вакансий в выборке",
  "card.new": "новых вакансий",
  "card.gone": "выпавших вакансий",
  "card.median": "медиана вилки: {a} → {b} · n {nA} → {nB}",

  // Вкладки разделов: `id` панели совпадает с ключом `tab.*`.
  "tabs.label": "Разделы изменений",
  "tab.vacancies": "Вакансии",
  "tab.roles": "Роли",
  "tab.cities": "Города",
  "tab.employers": "Работодатели",
  "tab.source": "Источник",

  // Вкладка «Вакансии».
  "vacancies.title": "Новые и выпавшие вакансии",
  "vacancies.lead":
    "Снимки сопоставлены по id вакансии hh. Новые есть во втором снимке и отсутствуют в первом; выпавшие — наоборот. Выпавшая вакансия не значит закрытая: она могла уйти за окно поиска, быть снята с выдачи или переопубликована под новым id.",
  "list.new": "Новые вакансии",
  "list.gone": "Выпавшие вакансии",

  // Колонки таблиц. Одна подпись на все таблицы раздела: «Вакансия» в списке
  // и «Вакансий» в срезе — разные слова, поэтому и ключи разные.
  "col.vacancy": "Вакансия",
  "col.employer": "Работодатель",
  "col.city": "Город",
  "col.role": "Роль",
  "col.vacancies": "Вакансий",
  "col.ranges": "Вилок (n)",
  "col.median": "Медиана",
  "col.delta": "Дельта",
  "col.metric": "Показатель",
  "col.compare": "Что сравниваем",
  "col.origin": "Откуда цифра",

  // Срез по ролям.
  "roles.title": "Медиана по ролям",
  "roles.lead":
    "Медиана середины вилки в рублях, «до НДФЛ». «Вакансий» — весь срез, «Вилок» — n за медианой; меньше трёх вилок медиану не получают.",

  // Срез по городам.
  "cities.title": "Медиана по городам",
  "cities.lead":
    "Города с пятью и более вакансиями хотя бы в одном снимке, топ-8 по сумме. Прочерк в дельте — в одном из снимков вилок не хватило.",

  // Вкладка «Работодатели».
  "employers.title": "Работодатели: вход и выход",
  "employers.lead":
    "Работодатель «вошёл», если он есть во втором снимке и его нет в первом; «вышел» — наоборот. Считаются только вакансии с указанной компанией. Вошло {in}, вышло {out}; почти все новички — с одной вакансией.",
  "employers.in": "Вошли",
  "employers.out": "Вышли",

  // Вкладка «Источник».
  "source.title": "Источник",
  "source.roles":
    "data/snapshots/{prev}/raw и {curr}/raw, salary_from/salary_to → середина; gross=false ×1.13; только RUR.",
  "source.cities": "data/snapshots/{prev}/raw и {curr}/raw, поле area_name и вилка.",
  "source.note": "Источник: {source}",
  "src.dates": "Даты пары",
  "src.datesOrigin": "public/assets/dynamics.json → history",
  "src.sample": "Вакансий в выборке",
  "src.sampleOrigin":
    "raw/*.json — уникальные id, название отвечает рынку (аналитик, BI-разработчик, analytics)",
  "src.hhTotal": "Всего у hh за 30 дней",
  "src.hhTotalOrigin": 'meta.json → periodTotals["30"]',
  "src.moved": "Новые / выпавшие",
  "src.movedOrigin": "raw/*.json — разность множеств id двух снимков",
  "src.medians": "Медиана по роли, городу",
  "src.mediansValue": "см. таблицы выше",
  "src.mediansOrigin":
    "raw/*.json — salary_from/salary_to → середина, ×1.13 при gross=false, только RUR",
  "src.employers": "Работодатели",
  "src.employersValue": "{in} вошло / {out} вышло",
  "src.employersOrigin": "raw/*.json — поле company",

  // Ссылки внизу вкладки «Источник» и подписи данных.
  "link.market": "Аналитика рынка",
  "link.method": "Метод и ограничения",
  "cell.lowData": "мало данных",
  "row.cityMissing": "Не указан",
} as const;

const en: Record<keyof typeof ru, string> = {
  "meta.title": "What changed: {prev} — {curr}",
  "meta.titleFallback": "What changed",
  "meta.description":
    "hh.ru snapshots for {prev} and {curr}: new and dropped jobs, median drift, employers in and out.",
  "meta.descriptionFallback": "A comparison of two snapshots of the analyst job market.",

  "page.back": "To the map",
  "page.h1": "Comparing {prev} and {curr}",
  "page.lead":
    "Two hh.ru snapshots. This is not a trend: two points do not make a line, so what follows is the difference between two dates. The number of query phrasings changed between the snapshots, so a difference in sample size is first of all the query itself, not the market. Every salary figure carries an n beside it — how many jobs with a range hold it up; a median over fewer ranges is not computed.",
  "page.note":
    "Jobs in the snapshot: {a} → {b}. The hh counter for 30 days over the same dates is {hhA} → {hhB}: the gap is postings without coordinates and jobs outside the market (Data Scientist, AI Engineer) that the query catches on the word “data”.",
  "page.tooFew": "Two snapshots are needed — the page appears after the next collection.",

  "card.sample": "jobs in the sample",
  "card.new": "new jobs",
  "card.gone": "dropped jobs",
  "card.median": "median range: {a} → {b} · n {nA} → {nB}",

  "tabs.label": "Change sections",
  "tab.vacancies": "Jobs",
  "tab.roles": "Roles",
  "tab.cities": "Cities",
  "tab.employers": "Employers",
  "tab.source": "Source",

  "vacancies.title": "New and dropped jobs",
  "vacancies.lead":
    "Snapshots are matched by hh job id. New jobs are in the second snapshot and missing from the first; dropped jobs are the reverse. A dropped job is not a closed one: it may have fallen out of the search window, been taken off the results or reposted under a new id.",
  "list.new": "New jobs",
  "list.gone": "Dropped jobs",

  "col.vacancy": "Job",
  "col.employer": "Employer",
  "col.city": "City",
  "col.role": "Role",
  "col.vacancies": "Jobs",
  "col.ranges": "Ranges (n)",
  "col.median": "Median",
  "col.delta": "Delta",
  "col.metric": "Metric",
  "col.compare": "What we compare",
  "col.origin": "Where the number comes from",

  "roles.title": "Median by role",
  "roles.lead":
    "Median of the range midpoint in rubles, gross. “Jobs” is the whole slice, “Ranges” is the n behind the median; fewer than three ranges get no median.",

  "cities.title": "Median by city",
  "cities.lead":
    "Cities with five or more jobs in at least one snapshot, top 8 by the sum over both. A dash in the delta means one of the snapshots had too few ranges.",

  "employers.title": "Employers: in and out",
  "employers.lead":
    "An employer “entered” if it is in the second snapshot and not in the first; “left” is the reverse. Only jobs with a named company count. {in} came in, {out} went out; almost all newcomers have a single job.",
  "employers.in": "Entered",
  "employers.out": "Left",

  "source.title": "Source",
  "source.roles":
    "data/snapshots/{prev}/raw and {curr}/raw, salary_from/salary_to → midpoint; gross=false ×1.13; RUR only.",
  "source.cities": "data/snapshots/{prev}/raw and {curr}/raw, the area_name field and the range.",
  "source.note": "Source: {source}",
  "src.dates": "Dates of the pair",
  "src.datesOrigin": "public/assets/dynamics.json → history",
  "src.sample": "Jobs in the sample",
  "src.sampleOrigin":
    "raw/*.json — unique ids whose title answers the market (“аналитик”, “BI-разработчик”, “analytics”)",
  "src.hhTotal": "hh total over 30 days",
  "src.hhTotalOrigin": 'meta.json → periodTotals["30"]',
  "src.moved": "New / dropped",
  "src.movedOrigin": "raw/*.json — set difference of the two snapshots' ids",
  "src.medians": "Median by role, by city",
  "src.mediansValue": "see the tables above",
  "src.mediansOrigin":
    "raw/*.json — salary_from/salary_to → midpoint, ×1.13 when gross=false, RUR only",
  "src.employers": "Employers",
  "src.employersValue": "{in} entered / {out} left",
  "src.employersOrigin": "raw/*.json — the company field",

  "link.market": "Market analysis",
  "link.method": "Method and limitations",
  "cell.lowData": "too few ranges",
  "row.cityMissing": "Not specified",
};

export const changes = { ru, en };
