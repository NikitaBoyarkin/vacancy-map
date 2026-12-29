/**
 * Словарь: карта — панель фильтров, блоки, легенда, диалоги.
 *
 * Единственный словарь, которым пользуются ДВА слоя: серверная разметка
 * (`MapPage.astro`) и чистый модуль `src/lib/sort.ts` — подписи сортировок и
 * группировок стоят в `<option>` на сервере, но сам `sort.ts` их не рисует и в
 * компонент попасть не может. Поэтому ключи `sort.*` и `group.*` живут здесь же,
 * а не в разметке: две копии подписи разошлись бы на первой правке.
 *
 * Чего здесь нет намеренно:
 *   - подписи значений снимка (роль, опыт, формат) — это данные, а не наш
 *     текст, и они лежат в `src/i18n/vocabulary.ts`;
 *   - существительные при числе — в `dict/units.ts`;
 *   - строки, которые пишет клиентский `map.ts` (статус, счётчики, подсказки
 *     точек, подвал поиска): их переводит тот же файл, что и рисует.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  // Заголовок и описание. Сами числа снимка остаются в компоненте, где рядом
  // `stats()`: словарь держит только рамку фразы, чтобы `<title>` и `<h1>` не
  // разошлись.
  "map.heading": "Карта вакансий аналитиков России: где ищут и сколько платят",
  "map.description":
    "{n} продуктовой и дата-аналитики России: карта, медианные вилки по городам, " +
    "роли, опыт и возраст рынка. Снимок {date}.",

  // Подложка без JS: двадцать статических ссылок вместо пустого холста.
  "nojs.title": "Свежие вакансии снимка",
  "nojs.company.none": "компания не указана",
  "nojs.note.before":
    "Карта и фильтры работают на JavaScript. Список выше — статическая подложка; полный индекс — ",
  "nojs.graph": "граф вакансий",
  "nojs.note.after": ".",

  "search.placeholder": "Вакансия, компания, город, роль",
  "search.list.label": "Совпадения по запросу",

  // Панель фильтров.
  "filters.title": "Фильтры",
  "filters.reset": "Сбросить",
  "filters.experience": "Опыт",
  "filters.role": "Роль",
  "filters.format": "Формат",
  "filters.salaryOnly": "Только с вилкой",
  "filters.salary": "Вилка, ₽",
  "filters.salaryAny": "любая",
  "filters.salaryFrom": "Вилка от",
  "filters.salaryTo": "Вилка до",
  "filters.shortlistOnly": "Только отложенные",
  "filters.compare": "Сравнить отложенные",
  "filters.city": "Город",
  "filters.cityAll": "Все города",
  "filters.cityReset": "Сбросить город",

  // Рынок — сводка под фильтрами.
  "market.title": "Рынок",
  "market.jobs": "Вакансий",
  "market.median": "Медиана вилки",
  "market.remote": "Удалённо или гибрид",
  "market.moscow": "Доля Москвы",

  // Список вакансий.
  "results.title": "Вакансии",
  "results.sort": "Сортировка",
  "results.group": "Группировка",
  "results.more": "Показать ещё",

  // Сортировки: `label` для `<option>`, `value` — контракт URL и состояния.
  "sort.relevance": "По совпадению",
  "sort.fresh": "Свежие",
  "sort.oldest": "Старые",
  "sort.salaryDesc": "Вилка: больше",
  "sort.salaryAsc": "Вилка: меньше",
  "sort.title": "Название: А→Я",
  "sort.company": "Компания: А→Я",
  "sort.city": "Город: А→Я",
  "sort.expAsc": "Опыт: меньше",
  "sort.expDesc": "Опыт: больше",
  "sort.savedFirst": "Отложенные сверху",

  // Группировки.
  "group.none": "Без группировки",
  "group.role": "По роли",
  "group.experience": "По опыту",
  "group.city": "По городу",
  "group.workplace": "По формату",
  "group.company": "По компании",
  "group.day": "По дате публикации",

  // Холст: подписи для чтения с экрана, кнопки камеры, слой-нота.
  "map.aria": "Карта вакансий: города и точки-вакансии",
  "map.globeAria":
    "Трёхмерный глобус: Россия в центре, города и вакансии на поверхности",
  "map.layers": "Слой карты",
  "map.layer.density": "Плотность",
  "map.layer.salary": "Вилка",
  "map.layer.links": "Связи",
  "map.exit.title": "Снять фильтр города и вернуться ко всей России",
  // Между «×» и подписью — неразрывный пробел (как в исходной разметке):
  // иначе крестик остаётся один на строке.
  "map.exit": "×\u00a0Вся Россия",
  "map.note":
    "Слой «плотность»: сетка считает, сколько вакансий попало в ячейку, кольца — города, " +
    "радиус — число вакансий; у Москвы он упирается в предел и помечен пунктиром. " +
    "Слой «вилка»: цвет — медианная вилка города, полый кружок — вилку назвали меньше " +
    "трёх раз, медианы нет. " +
    "Слой «связи»: линии между вакансиями по одной причине с блоком «Похожие» — та же " +
    "компания, город и роль, роль и опыт, роль; на кадре страны пучки между городами, " +
    "при выборе вакансии — её связи. Слои переключаются кнопками «Плотность», «Вилка» и «Связи».",
  "map.loading": "Загружаем карту…",
  "map.zoomIn": "Приблизить",
  "map.zoomOut": "Отдалить",
  "map.fit": "Вся Россия",
  "map.scrim": "Закрыть фильтры",

  // Легенда: раскладки переключаются `data-layer` на контейнере.
  "legend.salary": "Медианная вилка",
  "legend.tick": "{n} тыс. ₽",
  "legend.hollow": "Полый кружок — вилку назвали меньше трёх раз, медианы нет",
  "legend.links": "Причина связи",
  "legend.links.note":
    "На кадре страны — дуги между городами; «рядом» — вакансии в 1,5 км по прямой. Подсказка линии называет дистанцию.",
  "links.reason.company": "та же компания",
  "links.reason.city-role": "тот же город и роль",
  "links.reason.role-experience": "та же роль и опыт",
  "links.reason.role": "та же роль",
  "links.reason.nearby": "рядом · ≤1,5 км",
  "links.distance.m": " · {n} м",
  "links.distance.km": " · {n} км",

  // Раскрывающийся блок «что это за карта».
  "intro.summary": "Что это за карта",
  // Число приходит переменной `n` вместе с формой слова: «729 вакансий».
  // Так порядок слов остаётся своим в каждом языке, а не склеивается из кусков.
  "intro.scope":
    "{n} продуктовой и дата-аналитики России с hh.ru и карьерных сайтов работодателей, снимок {date}.",
  "intro.salary": "Вилку указывают {n} ({share}%) — медианы считаются только по ним.",
  "intro.method": "Метод и ограничения",

  // Панель выбранной вакансии (bento).
  "detail.close": "Закрыть карточку",
  "detail.links": "Связи",
  "detail.links.title": "Связи выбранной вакансии",
  "detail.salary": "Вилка",
  "detail.cityMedian": "Медиана в городе",
  "detail.open": "Открыть на hh",
  "detail.openSource": "Открыть на {source}",
  "detail.page": "Страница вакансии",
  "detail.save": "Отложить",
  "detail.share": "Скопировать ссылку",

  // Диалоги.
  "dialog.close": "Закрыть",
  "slices.title": "Срезы рынка",
  "slices.link": "Полный разбор рынка: вилки, компании, навыки →",
  "slices.age": "Возраст объявления",
  "slices.role": "Медиана по ролям",
  "slices.experience": "Медиана по опыту",
  "slices.history": "Снимки рынка",
  "slices.history.note":
    "Число формулировок запроса между снимками менялось. Столбик — это размер " +
    "выборки hh.ru на дату, а не рост рынка: часть прироста дал сам запрос.",
  "compare.title": "Сравнение отложенных",
  "compare.sub":
    "Отметьте 2–4 вакансии. Перцентиль — место медианы внутри её роли и опыта " +
    "по всему снимку, а не внутри текущих фильтров карты.",
  "compare.csv": "Скачать CSV",
} as const;

const en: Record<keyof typeof ru, string> = {
  "map.heading": "Analyst job market map of Russia: where they hire and what they pay",
  "map.description":
    "Where Russia's product and data analysts are hired and what they are paid: {n}, " +
    "median salary ranges by city, roles, experience and the age of the market. " +
    "Snapshot of {date}.",

  "nojs.title": "Latest jobs in the snapshot",
  "nojs.company.none": "company not stated",
  "nojs.note.before":
    "The map and its filters run on JavaScript. The list above is a static fallback; the full index is the ",
  "nojs.graph": "job graph",
  "nojs.note.after": ".",

  "search.placeholder": "Job, company, city or role",
  "search.list.label": "Matches for your query",

  "filters.title": "Filters",
  "filters.reset": "Reset",
  "filters.experience": "Experience",
  "filters.role": "Role",
  "filters.format": "Work format",
  "filters.salaryOnly": "Salary range only",
  "filters.salary": "Salary range, ₽",
  "filters.salaryAny": "any",
  "filters.salaryFrom": "Range from",
  "filters.salaryTo": "Range to",
  "filters.shortlistOnly": "Saved only",
  "filters.compare": "Compare saved",
  "filters.city": "City",
  "filters.cityAll": "All cities",
  "filters.cityReset": "Clear city",

  "market.title": "Market",
  "market.jobs": "Jobs",
  "market.median": "Median range",
  "market.remote": "Remote or hybrid",
  "market.moscow": "Moscow share",

  "results.title": "Jobs",
  "results.sort": "Sort",
  "results.group": "Group",
  "results.more": "Show more",

  "sort.relevance": "Best match",
  "sort.fresh": "Newest",
  "sort.oldest": "Oldest",
  "sort.salaryDesc": "Salary: high to low",
  "sort.salaryAsc": "Salary: low to high",
  "sort.title": "Title: A→Z",
  "sort.company": "Company: A→Z",
  "sort.city": "City: A→Z",
  "sort.expAsc": "Experience: low to high",
  "sort.expDesc": "Experience: high to low",
  "sort.savedFirst": "Saved first",

  "group.none": "No grouping",
  "group.role": "By role",
  "group.experience": "By experience",
  "group.city": "By city",
  "group.workplace": "By work format",
  "group.company": "By company",
  "group.day": "By publication date",

  "map.aria": "Job map: cities and job dots",
  "map.globeAria":
    "3D globe: Russia at the centre, with cities and jobs on its surface",
  "map.layers": "Map layer",
  "map.layer.density": "Density",
  "map.layer.salary": "Salary",
  "map.layer.links": "Links",
  "map.exit.title": "Clear the city filter and go back to all of Russia",
  "map.exit": "×\u00a0All Russia",
  "map.note":
    "“Density” layer: the grid counts how many jobs fall into a cell, rings are cities, " +
    "the radius is the number of jobs; for Moscow it hits the cap and is drawn dashed. " +
    "“Salary” layer: the colour is the city's median range, a hollow dot means fewer than " +
    "three postings named a range, so there is no median. " +
    "“Links” layer: lines between jobs use the same reasons as the “Similar” block — " +
    "same company, city and role, role and experience, same role; at country zoom they " +
    "bundle by city pair, and selecting a job shows its own links. Switch layers with " +
    "the “Density”, “Salary” and “Links” buttons.",
  "map.loading": "Loading the map…",
  "map.zoomIn": "Zoom in",
  "map.zoomOut": "Zoom out",
  "map.fit": "All Russia",
  "map.scrim": "Close filters",

  "legend.salary": "Median range",
  "legend.tick": "₽{n}k",
  "legend.hollow": "A hollow dot means fewer than three postings named a range, so there is no median",
  "legend.links": "Connection reason",
  "legend.links.note":
    "At country zoom, links arc between city pairs; “nearby” means jobs within 1.5 km straight-line. Line tooltip gives the distance.",
  "links.reason.company": "same company",
  "links.reason.city-role": "same city and role",
  "links.reason.role-experience": "same role and experience",
  "links.reason.role": "same role",
  "links.reason.nearby": "nearby · ≤1.5 km",
  "links.distance.m": " · {n} m",
  "links.distance.km": " · {n} km",

  "intro.summary": "What this map is",
  "intro.scope":
    "{n} product and data analytics postings in Russia from hh.ru and employers' careers sites, snapshot of {date}.",

  "intro.salary": "A salary range is named by {n} ({share}%) — medians are computed over those only.",
  "intro.method": "Method and limitations",

  "detail.close": "Close the card",
  "detail.links": "Connections",
  "detail.links.title": "Connections of the selected job",
  "detail.salary": "Salary range",
  "detail.cityMedian": "Median in the city",
  "detail.open": "Open on hh",
  "detail.openSource": "Open on {source}",
  "detail.page": "Job page",
  "detail.save": "Save",
  "detail.share": "Copy link",

  "dialog.close": "Close",
  "slices.title": "Market slices",
  "slices.link": "The full market breakdown: ranges, companies, skills →",
  "slices.age": "Posting age",
  "slices.role": "Median by role",
  "slices.experience": "Median by experience",
  "slices.history": "Market snapshots",
  "slices.history.note":
    "The number of search phrasings changed between snapshots. A bar is the size of the " +
    "hh.ru sample on that date, not market growth: part of the rise came from the query itself.",
  "compare.title": "Compare saved jobs",
  "compare.sub":
    "Tick 2–4 jobs. A percentile is where the median sits within its role and experience " +
    "across the whole snapshot, not within the map's current filters.",
  "compare.csv": "Download CSV",
};

export const map = { ru, en };
