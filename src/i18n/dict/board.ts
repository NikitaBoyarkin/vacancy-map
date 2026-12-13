/**
 * Словарь: доска вакансий `/vacancy/` — вкладки, группы, сортировки, полосы.
 *
 * Здесь только наш текст. Заголовок вакансии, название компании и описание
 * остаются русскими на обоих языках: это данные объявления, а не подпись сайта
 * (`src/i18n/README.md`, «Что остаётся по-русски»). Роль, опыт и формат работы
 * приходят из `vocabulary.ts` — они тоже значения снимка, а не текст раздела.
 *
 * Модуль попадает в клиентский бандл: скрипт доски пересобирает колонки и
 * подпись счётчика уже в браузере, поэтому строка «12 вакансий» и «12 of 729»
 * считаются там же, где переставляются карточки.
 *
 * Ключ начинается с назначения строки (`tab.`, `board.`, `band.`), а не с
 * имени компонента: подписи полос видит и доска, и тест, и клиентский скрипт.
 */

const ru = {
  "meta.title": "Вакансии — доска снимка hh.ru",
  "meta.description":
    "{count} {unit} продуктовой и дата-аналитики России: доска по роли, опыту, формату, вилке и свежести, свежие выпуски и вакансии без вилки. Снимок {date}.",
  "meta.archive": " Архив — {count} {unit} прошлых снимков.",

  "link.toMap": "К карте",
  "link.marketAnalysis": "Аналитика рынка",
  "link.companies": "Компании",
  "link.changes": "Изменения",

  "page.heading": "Вакансии",
  // Лид отвечает только на «что это за страница». Числа архива и второго
  // источника стоят счётчиком на своих вкладках, а оговорки «это не рынок» —
  // в лидах этих вкладок: в одном абзаце три счёта читатель не разводил, а
  // два хвоста дословно повторяли то, что он увидит одним кликом.
  "page.lead":
    "Снимок hh.ru {date}: {count} {unit} продуктовой и дата-аналитики. Это те же объявления, что на карте и в аналитике, только разложенные по группам — роль, опыт, формат, вилка и свежесть.",

  "tabs.label": "Разделы вакансий",
  "tab.board": "Доска",
  "tab.fresh": "Свежие",
  "tab.noSalary": "Без вилки",
  "tab.external": "Другие источники",
  "tab.closed": "Закрытые",

  "tools.group": "Группировка",
  "tools.sort": "Сортировка",
  "tools.search": "Поиск",
  "tools.searchPlaceholder": "Название, компания",
  "tools.searchLabel": "Поиск по названию, компании или городу",
  "tools.count": "{shown} из {total}",

  // Вид доски — переключатель раскладки, а не ещё один разрез данных: все три
  // вида показывают те же карточки, поэтому строки счётчика не меняются.
  "view.label": "Вид доски",
  "groups.tabs.label": "Разделы доски",
  "view.table": "Таблица",
  "view.cards": "Карточки",
  "view.list": "Список",
  "table.col.title": "Вакансия",
  "table.col.salary": "Вилка",
  "table.col.details": "Компания · город · роль · опыт",
  "table.col.published": "Опубликована",

  "board.heading": "Доска вакансий",
  "board.lead":
    "Колонки — группы, карточки — объявления, и каждая карточка ведёт на страницу вакансии. Группировка и сортировка меняют раскладку, а не состав: подпись колонки считает вакансии в ней, поиск сужает доску, ничего не удаляя из страницы.",
  "board.empty": "ничего не нашлось",

  "fresh.heading": "Свежие вакансии",
  "fresh.lead":
    "Опубликованы за {days} дня до снимка включительно — день снимка и два предыдущих. {count} {unit}.",
  "fresh.rest": "Остальные объявления — на доске и в",
  "fresh.link": "аналитике",
  "fresh.empty": "в этом снимке таких вакансий нет",

  "noSalary.heading": "Вакансии без вилки",
  "noSalary.lead":
    "Вилку не назвали {count} из {total} объявлений. Это не ноль и не «дёшево»: работодатель не указал вилку, поэтому такие вакансии не попадают ни в одну рублёвую полосу доски и не участвуют в медианах — так же, как город, где вилку назвали меньше трёх раз, не получает медиану.",
  "noSalary.otherCurrency":
    "Ещё {count} {unit} с вилкой в другой валюте: она тоже не входит в медианы, и на доске такие карточки стоят в полосе «без рублёвой вилки».",
  "noSalary.empty": "в этом снимке вилку назвали все",

  "external.heading": "Другие источники",
  "external.lead":
    "{count} {unit} с карьерных сайтов работодателей, снято {date}. Это не снимок hh и не рынок: у источников своя модель данных и своя вилка — или её нет, поэтому эти строки не входят ни в медианы, ни в денежные полосы доски. Каждая карточка ведёт на свою страницу с фактами, текстом объявления и ссылкой на оригинал.",
  "external.noSalary": "вилка — у источника",

  "closed.heading": "Закрытые вакансии",
  "closed.lead":
    "{count} {unit} из снимков {first} — {last}: они были в собранных снимках и больше не появляются в выдаче hh. Это не рынок и не медиана — это собранный корпус, у которого иначе не осталось бы следа. Дата — последний снимок с собранной выдачей, где объявление ещё было; дни без страниц в счёт не идут. Ссылка ведёт на карточку hh, где объявление помечено архивным.",
  "closed.seen": "в базе до {last} · впервые {first}",

  "card.missingSalary": "вилку не назвали",
  "card.noCompany": "компания не указана",
  "card.from": "от {money}",
  "card.to": "до {money}",

  "group.role": "По роли",
  "group.experience": "По опыту",
  "group.workplace": "По формату",
  "group.salary": "По вилке",
  "group.age": "По свежести",

  "sort.publishedDesc": "Свежие: сначала новые",
  "sort.publishedAsc": "Свежие: сначала старые",
  "sort.salaryDesc": "Вилка: больше",
  "sort.salaryAsc": "Вилка: меньше",
  "sort.title": "Название: А→Я",
  "sort.company": "Компания: А→Я",

  "band.salary.lt100": "до 100 тыс. ₽",
  "band.salary.100to150": "100–150 тыс. ₽",
  "band.salary.150to200": "150–200 тыс. ₽",
  "band.salary.200plus": "200 тыс. ₽ и выше",
  "band.salary.none": "без рублёвой вилки",

  "band.age.today": "день снимка",
  "band.age.1to3": "1–3 дня",
  "band.age.4to7": "4–7 дней",
  "band.age.older": "старше недели",
} as const;

const en: Record<keyof typeof ru, string> = {
  "meta.title": "Jobs — the hh.ru snapshot board",
  "meta.description":
    "{count} {unit} from the Russian product and data analytics market: a board by role, experience, format, salary range and freshness, plus fresh postings and postings without a range. Snapshot {date}.",
  "meta.archive": " Archive — {count} {unit} from past snapshots.",

  "link.toMap": "To the map",
  "link.marketAnalysis": "Market analysis",
  "link.companies": "Companies",
  "link.changes": "Changes",

  "page.heading": "Jobs",
  "page.lead":
    "hh.ru snapshot of {date}: {count} {unit} in the Russian product and data analytics market. These are the same postings as on the map and in the analysis, only laid out by group — role, experience, format, salary range and freshness.",

  "tabs.label": "Job sections",
  "tab.board": "Board",
  "tab.fresh": "Fresh",
  "tab.noSalary": "No salary range",
  "tab.external": "Other sources",
  "tab.closed": "Closed",

  "tools.group": "Group by",
  "tools.sort": "Sort",
  "tools.search": "Search",
  "tools.searchPlaceholder": "Title, company",
  "tools.searchLabel": "Search by title, company or city",
  "tools.count": "{shown} of {total}",

  "view.label": "Board view",
  "groups.tabs.label": "Board sections",
  "view.table": "Table",
  "view.cards": "Cards",
  "view.list": "List",
  "table.col.title": "Job",
  "table.col.salary": "Salary range",
  "table.col.details": "Company · city · role · experience",
  "table.col.published": "Published",

  "board.heading": "Job board",
  "board.lead":
    "Columns are groups, cards are postings, and every card leads to the job page. Grouping and sorting change the layout, not the contents: a column label counts the jobs inside it, and search narrows the board without removing anything from the page.",
  "board.empty": "nothing found",

  "fresh.heading": "Fresh jobs",
  "fresh.lead":
    "Published within {days} days of the snapshot, inclusive — the snapshot day and the two before it. {count} {unit}.",
  "fresh.rest": "The rest are on the board and in the",
  "fresh.link": "market analysis",
  "fresh.empty": "no such jobs in this snapshot",

  "noSalary.heading": "Jobs without a salary range",
  "noSalary.lead":
    "{count} of {total} postings name no range. That is not zero and not “cheap”: the employer left the range out, so these jobs enter no ruble band on the board and no median — just as a city with fewer than three ranges gets no median.",
  "noSalary.otherCurrency":
    "Another {count} {unit} name a range in a different currency: that range enters no median either, and on the board these cards sit in the “no ruble range” band.",
  "noSalary.empty": "every job in this snapshot names a range",

  "external.heading": "Other sources",
  "external.lead":
    "{count} {unit} from employers' careers sites, collected {date}. This is neither an hh.ru snapshot nor the market: each source has its own data model and its own salary range (or none), so these rows enter neither medians nor the board's money bands. Every card leads to its own page with the facts, the original job text and a link to the source.",
  "external.noSalary": "salary on the source site",

  "closed.heading": "Closed jobs",
  "closed.lead":
    "{count} {unit} from the snapshots of {first} — {last}: they were in the collected snapshots and no longer appear in hh search results. This is not the market and not a median — it is a collected corpus that would otherwise have left no trace. The date is the last snapshot with collected results where the posting was still there; days without pages do not count. The link leads to the hh card, where the posting is marked as archived.",
  "closed.seen": "in the base until {last} · first seen {first}",

  "card.missingSalary": "no salary range",
  "card.noCompany": "company not stated",
  "card.from": "from {money}",
  "card.to": "up to {money}",

  "group.role": "By role",
  "group.experience": "By experience",
  "group.workplace": "By format",
  "group.salary": "By salary",
  "group.age": "By freshness",

  "sort.publishedDesc": "Fresh: newest first",
  "sort.publishedAsc": "Fresh: oldest first",
  "sort.salaryDesc": "Salary: highest",
  "sort.salaryAsc": "Salary: lowest",
  "sort.title": "Title: A→Z",
  "sort.company": "Company: A→Z",

  "band.salary.lt100": "up to ₽100k",
  "band.salary.100to150": "₽100–150k",
  "band.salary.150to200": "₽150–200k",
  "band.salary.200plus": "₽200k and above",
  "band.salary.none": "no ruble range",

  "band.age.today": "snapshot day",
  "band.age.1to3": "1–3 days",
  "band.age.4to7": "4–7 days",
  "band.age.older": "older than a week",
};

export const board = { ru, en };
