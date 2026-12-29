/**
 * Словарь: раздел «Компании» — индекс-доска `/company/` и страница работодателя
 * `/company/<slug>/`.
 *
 * Ключи разведены по маршрутам: `index.` — доска, `page.` — страница одного
 * работодателя. Внутри доски отдельные семейства: `group.` и `sort.` (подписи
 * селектов), `band.` (полосы группировок — ключ совпадает с `id` полосы в
 * `src/lib/company-board.ts`), `index.card.` (подписи кнопки).
 *
 * Название работодателя здесь не лежит: это данные объявления, и на английской
 * странице оно остаётся как написал работодатель (`src/i18n/README.md`).
 * Исключение — заглушка «Без компании»: её ставит `companyIndex()`, когда поле
 * пустое, поэтому она переводится как наша подпись, а не как имя.
 *
 * Модуль попадает и в клиентский бандл: скрипт доски пересобирает колонки и
 * пересчитывает подписи уже в браузере, поэтому строки группы и счётчика
 * обязаны читаться там же, где переставляются карточки.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не пустая строка в разметке.
 */

const ru = {
  // Доска работодателей.
  "index.title": "Компании — кто нанимает аналитиков",
  "index.description":
    "Работодатели рынка аналитиков: доска по числу вакансий, медиане и доле с вилкой, группировки и сортировки. Снимок hh.ru.",
  "index.h1": "Компании",
  "index.back": "К карте",
  "index.lead":
    "{count} {companies} с тремя и более вакансиями. Из {total} вакансий снимка hh.ru от {date}. Медиана — только по рублёвым вилкам, рядом стоит ",
  "index.lead.after": ".",
  "view.label": "Вид доски",
  "view.table": "Таблица",
  "view.buttons": "Кнопки",
  "view.list": "Список",
  "groups.tabs.label": "Разделы доски",
  "tabs.all": "Все компании",
  "index.tools.group": "Группировка",
  "index.tools.sort": "Сортировка",
  "index.tools.search": "Поиск",
  "index.tools.searchPlaceholder": "Название компании",
  "index.tools.searchLabel": "Фильтр по названию компании",
  "index.count": "{shown} из {total}",
  "index.card.noMedian": "медиана не считается",
  "index.card.jobs": "{n} {vacancies}",
  "index.card.coverage": "вилка у {coverage}% вакансий",
  "index.card.label": "с вилкой {withSalary} из {n}",
  "index.empty": "ничего не нашлось",
  // Поле выбора работодателя в начале страницы: навигация, а не фильтр.
  "index.pick.label": "Работодатель",
  "index.pick.placeholder": "Выберите компанию",
  "index.pick.option": "{company} — {jobs}",
  "index.pick.noscript":
    "Выбор компании работает со скриптами. Без них — список работодателей на доске ниже.",

  // Подписи группировок.
  "group.size": "По числу вакансий",
  "group.median": "По медиане вилки",
  "group.coverage": "По доле с вилкой",
  "group.industry": "По отрасли",
  "group.letter": "По первой букве",
  "group.none": "Без группировки",

  // Подписи сортировок.
  "sort.vacanciesDesc": "Вакансий: больше",
  "sort.vacanciesAsc": "Вакансий: меньше",
  "sort.medianDesc": "Медиана: больше",
  "sort.medianAsc": "Медиана: меньше",
  "sort.coverageDesc": "Доля с вилкой: больше",
  "sort.name": "Название: А→Я",

  // Полосы группировок: ключ — `id` полосы из `src/lib/company-board.ts`.
  "band.size-3-5": "3–5 вакансий",
  "band.size-6-10": "6–10 вакансий",
  "band.size-11": "11 и больше",
  "band.median-lt100": "до 100 тыс. ₽",
  "band.median-100-150": "100–150 тыс. ₽",
  "band.median-150-200": "150–200 тыс. ₽",
  "band.median-200": "200 тыс. ₽ и выше",
  "band.median-none": "вилок меньше трёх",
  "band.coverage-lt25": "с вилкой до 25%",
  "band.coverage-25-50": "с вилкой 25–50%",
  "band.coverage-50-75": "с вилкой 50–75%",
  "band.coverage-75": "с вилкой 75% и выше",
  // Отрасли — кураторская карта из `src/data/industries.ts`, не поле снимка.
  "band.industry-finance": "Финансы и страхование",
  "band.industry-it": "IT и интернет",
  "band.industry-retail": "Ритейл и e-commerce",
  "band.industry-telecom": "Телеком",
  "band.industry-industrial": "Промышленность и энергетика",
  "band.industry-public": "Госсектор",
  "band.industry-media": "Медиа, туризм и транспорт",
  "band.industry-other": "Другое",

  // Страница работодателя.
  "page.title": "{company} — вакансии аналитика, снимок {date}",
  "page.description":
    "Вакансии аналитики «{company}»: {count} в снимке hh.ru от {date}, медиана вилки {median} по {withSalary}. Роли, опыт и города.",
  "page.description.noMedian":
    "Вакансии аналитики «{company}»: {count} в снимке hh.ru от {date}. Вилка указана у {withSalary}; медиана не считается, вилок меньше трёх.",
  "page.back": "К карте",
  "page.lead": "{count} вакансий в снимке от {date} — {share}% всех вакансий карты.",
  "page.lead.median": "Вилку указывают {withSalary} из {count}; медиана по ним — {median}.",
  "page.lead.noMedian":
    "Вилку указывают {withSalary} из {count}; медиана не считается — вилок меньше трёх.",
  "page.button": "Показать вакансии на карте",
  "page.card.jobs": "вакансий в снимке",
  "page.card.median": "медиана вилки · вилок {withSalary}",
  "page.card.withSalary": "указывают вилку",
  "page.card.of": "{a} из {b}",
  "page.card.fresh": "свежее 7 дней (с {date})",
  "page.note.noCompany":
    "В карточках этих вакансий работодатель не назван — hh.ru не заполнил поле компании.",

  "page.jobs.title": "Вакансии",
  "page.jobs.note":
    "Все {count} вакансий работодателя, свежие сверху. Ссылка ведёт на карточку с полным описанием.",

  // Вкладки разделов: подпись навигации и короткие имена двух разделов, у
  // которых длинный заголовок панели («Внешний ориентир…», «Похожие
  // работодатели»). Остальные вкладки берут заголовок своей панели.
  "tabs.label": "Разделы работодателя",
  "tab.bench": "Ориентир",
  "tab.peers": "Похожие",

  // Bento-карточка раздела «Вакансии»: мини-граф ролей, легенда, свежесть и
  // список. Ключи разведены по плиткам, а не по разметке.
  "page.graph.label": "Карта вакансий",
  "page.graph.title": "{company}: роли и вакансии",
  "page.graph.summary":
    "В центре — {company}, вокруг — {roles} и {count}. Каждая точка — вакансия со ссылкой на карточку; сектор и цвет — роль.",
  "page.graph.hint": "Сектор — роль, точка — вакансия: наведение читает название, клик открывает карточку.",
  "page.graph.roles": "Роли",
  "page.graph.when": "Когда опубликованы",
  "page.graph.when.d7": "0–6 дней",
  "page.graph.when.d14": "7–13 дней",
  "page.graph.when.d30": "14–29 дней",
  "page.graph.when.older": "30 дней и старше",
  "page.graph.list": "Все вакансии",

  "page.mix.role": "Роли",
  "page.mix.experience": "Опыт",
  "page.mix.city": "Города",
  "page.mix.head.role": "Роль",
  "page.mix.head.experience": "Опыт",
  "page.mix.head.city": "Город",
  "page.mix.empty": "Мало данных: ни один срез не набрал пяти вакансий.",
  "page.money.few": "мало данных",

  "page.peers.title": "Похожие работодатели",
  "page.peers.note":
    "Наниматели из той же роли или города — те, у кого совпадает хотя бы три вакансии. Медиана показана с числом вилок, на которых она посчитана.",
  "page.peers.meta": "{n} вакансий · общих {shared} · медиана {median} ({withSalary})",
  "page.peers.empty":
    "Похожих работодателей не нашлось: общих ролей и городов меньше трёх вакансий.",

  "page.footer.eda": "Аналитика рынка",
  "page.footer.about": "Метод и ограничения",

  // Общая таблица срезов на странице работодателя.
  "table.company": "Компания",
  "table.vacancies": "Вакансий",
  "table.withSalary": "С вилкой",
  "table.median": "Медиана",
  "table.coverage": "{withSalary} из {n}",
  "table.industry": "Отрасль",

  // Внешний ориентир Levels.fyi.
  "bench.title": "Внешний ориентир: сколько платят там же",
  "bench.note":
    "Levels.fyi — самоотчётные годовые пакеты сотрудников (база + акции + бонус), медиана по ступеням. Это не та же шкала, что медиана вилки выше: там месяц из объявления, здесь год со слов самих людей. Две цифры стоят рядом и не складываются.",
  "bench.head.role": "Роль по Levels.fyi",
  "bench.head.comp": "Медиана total comp, за год",
  "bench.head.levels": "Ступени",
  "bench.noLevels": "разбивки по ступеням нет",
  "bench.location": " ({location})",
  "bench.source.before": "Источник:",
  "bench.source.after":
    ", срез {date}. Данные добровольные: где отчётов мало, медиана гуляет на десятки процентов — ориентир, а не оферта.",
  "bench.family.da": "Аналитик данных",
  "bench.family.ds": "Data Scientist",
  "bench.family.pm": "Продакт-менеджер",
  "bench.family.ba": "Бизнес-аналитик",

  // Вилка одной вакансии в списке: те же ключи, что на странице роли.
  "fork.none": "вилка не указана",
  "fork.from": "от {value}",
  "fork.to": "до {value}",
  "fork.net": "на руки",

  // Заглушка данных, а не имя работодателя.
  "label.noCompany": "Без компании",
} as const;

const en: Record<keyof typeof ru, string> = {
  "index.title": "Companies — who hires analysts",
  "index.description":
    "Employers of the analytics market: a board by job count, median and salary-range coverage, with groupings and sorts. hh.ru snapshot.",
  "index.h1": "Companies",
  "index.back": "To the map",
  "index.lead":
    "{count} {companies} with three or more postings. Out of {total} postings in the hh.ru snapshot of {date}. The median covers ruble ranges only, and ",
  "index.lead.after": " next to it is the number of ranges it was computed over.",
  "view.label": "Board view",
  "view.table": "Table",
  "view.buttons": "Buttons",
  "view.list": "List",
  "groups.tabs.label": "Board sections",
  "tabs.all": "All companies",
  "index.tools.group": "Grouping",
  "index.tools.sort": "Sorting",
  "index.tools.search": "Search",
  "index.tools.searchPlaceholder": "Company name",
  "index.tools.searchLabel": "Filter by company name",
  "index.count": "{shown} of {total}",
  "index.card.noMedian": "no median",
  "index.card.jobs": "{n} {vacancies}",
  "index.card.coverage": "a range in {coverage}% of jobs",
  "index.card.label": "with a range: {withSalary} of {n}",
  "index.empty": "nothing found",
  "index.pick.label": "Employer",
  "index.pick.placeholder": "Choose a company",
  "index.pick.option": "{company} — {jobs}",
  "index.pick.noscript":
    "The company picker needs scripts. Without them use the employer board below.",

  "group.size": "By job count",
  "group.median": "By median range",
  "group.coverage": "By salary-range coverage",
  "group.industry": "By industry",
  "group.letter": "By first letter",
  "group.none": "No grouping",

  "sort.vacanciesDesc": "Jobs: most first",
  "sort.vacanciesAsc": "Jobs: fewest first",
  "sort.medianDesc": "Median: highest first",
  "sort.medianAsc": "Median: lowest first",
  "sort.coverageDesc": "Coverage: highest first",
  "sort.name": "Name: A→Z",

  "band.size-3-5": "3–5 jobs",
  "band.size-6-10": "6–10 jobs",
  "band.size-11": "11 or more",
  "band.median-lt100": "under ₽100k",
  "band.median-100-150": "₽100–150k",
  "band.median-150-200": "₽150–200k",
  "band.median-200": "₽200k and above",
  "band.median-none": "fewer than three ranges",
  "band.coverage-lt25": "a range in under 25%",
  "band.coverage-25-50": "a range in 25–50%",
  "band.coverage-50-75": "a range in 50–75%",
  "band.coverage-75": "a range in 75% or more",
  "band.industry-finance": "Finance and insurance",
  "band.industry-it": "IT and internet",
  "band.industry-retail": "Retail and e-commerce",
  "band.industry-telecom": "Telecom",
  "band.industry-industrial": "Industry and energy",
  "band.industry-public": "Public sector",
  "band.industry-media": "Media, travel and transport",
  "band.industry-other": "Other",

  "page.title": "{company} — analytics jobs, snapshot {date}",
  "page.description":
    "Analytics jobs at {company}: {count} in the hh.ru snapshot of {date}, median range {median} over {withSalary} ranges. Roles, experience and cities.",
  "page.description.noMedian":
    "Analytics jobs at {company}: {count} in the hh.ru snapshot of {date}. {withSalary} name a range; no median is published because fewer than three do.",
  "page.back": "To the map",
  "page.lead": "{count} postings in the snapshot of {date} — {share}% of all jobs on the map.",
  "page.lead.median": "{withSalary} of {count} name a range; their median is {median}.",
  "page.lead.noMedian": "{withSalary} of {count} name a range; no median — fewer than three.",
  "page.button": "Show the jobs on the map",
  "page.card.jobs": "postings in the snapshot",
  "page.card.median": "median range · {withSalary} ranges",
  "page.card.withSalary": "name a salary range",
  "page.card.of": "{a} of {b}",
  "page.card.fresh": "newer than 7 days (since {date})",
  "page.note.noCompany":
    "These postings name no employer — hh.ru left the company field empty.",

  "page.jobs.title": "Jobs",
  "page.jobs.note":
    "All {count} postings of this employer, newest first. A link opens the card with the full description.",

  "tabs.label": "Employer sections",
  "tab.bench": "Benchmark",
  "tab.peers": "Similar",

  "page.graph.label": "Job map",
  "page.graph.title": "{company}: roles and jobs",
  "page.graph.summary":
    "At the centre is {company}; around it {roles} and {count}. Every dot is a job that opens its card; the sector and colour mark the role.",
  "page.graph.hint": "A sector is a role, a dot is a job: hover reads the title, a click opens the card.",
  "page.graph.roles": "Roles",
  "page.graph.when": "When posted",
  "page.graph.when.d7": "0–6 days",
  "page.graph.when.d14": "7–13 days",
  "page.graph.when.d30": "14–29 days",
  "page.graph.when.older": "30 days or older",
  "page.graph.list": "All postings",

  "page.mix.role": "Roles",
  "page.mix.experience": "Experience",
  "page.mix.city": "Cities",
  "page.mix.head.role": "Role",
  "page.mix.head.experience": "Experience",
  "page.mix.head.city": "City",
  "page.mix.empty": "Not enough data: no slice reached five postings.",
  "page.money.few": "not enough data",

  "page.peers.title": "Similar employers",
  "page.peers.note":
    "Employers hiring for the same role or in the same city, with at least three matching postings. The median comes with the number of ranges it was computed over.",
  "page.peers.meta": "{n} jobs · {shared} shared · median {median} ({withSalary})",
  "page.peers.empty": "No similar employers: shared roles and cities add up to fewer than three postings.",

  "page.footer.eda": "Market analysis",
  "page.footer.about": "Method and limitations",

  "table.company": "Company",
  "table.vacancies": "Jobs",
  "table.withSalary": "With a range",
  "table.median": "Median",
  "table.coverage": "{withSalary} of {n}",
  "table.industry": "Industry",

  "bench.title": "External benchmark: what the same place pays",
  "bench.note":
    "Levels.fyi collects self-reported annual packages (base + equity + bonus) with a median per level. It is not the same scale as the median range above: that one is a monthly figure from a posting, this one is a year in people's own words. The two numbers sit side by side and do not add up.",
  "bench.head.role": "Role at Levels.fyi",
  "bench.head.comp": "Median total comp, per year",
  "bench.head.levels": "Levels",
  "bench.noLevels": "no breakdown by level",
  "bench.location": " ({location})",
  "bench.source.before": "Source:",
  "bench.source.after":
    ", cut of {date}. The data is voluntary: where reports are sparse the median swings by tens of percent — a benchmark, not an offer.",
  "bench.family.da": "Data analyst",
  "bench.family.ds": "Data Scientist",
  "bench.family.pm": "Product manager",
  "bench.family.ba": "Business analyst",

  "fork.none": "range not specified",
  "fork.from": "from {value}",
  "fork.to": "up to {value}",
  "fork.net": "net",

  "label.noCompany": "No company named",
};

export const company = { ru, en };
