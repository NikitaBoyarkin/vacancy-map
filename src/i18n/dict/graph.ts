/**
 * Словарь: раздел «Граф» — страница `/graph/`, её фильтры и сам граф.
 *
 * Раздел состоит из трёх кусков, которые видят одни и те же подписи:
 * тело страницы (`components/pages/GraphPage.astro`), панель фильтров
 * (`components/GraphFilters.astro`) и клиент графа (`components/VacancyGraph.astro`,
 * в том числе его `<script>`). Поэтому строки лежат одним словарём, а не рядом
 * с каждым куском: подпись «Фокус» стоит и в кнопке, и в живой области, и две
 * копии разошлись бы на первой правке.
 *
 * Клиентский скрипт берёт язык из адреса (`langFromPath`), серверная часть —
 * из пропа `lang`: у компонента адреса нет.
 *
 * Ключ начинается с назначения строки (`page.`, `graph.`, `filters.`, `cli.`),
 * а не с имени компонента. Значения данных (роль, город, опыт) здесь не
 * дублируются — они в `i18n/vocabulary.ts`.
 */

const ru = {
  "page.title": "Граф рынка — как связаны вакансии, роли, города и компании",
  "page.description":
    "Карта связей рынка аналитиков: роли, города и компании как хабы, вакансии как листья. Каждый узел ведёт на страницу снимка hh.ru.",
  "page.heading": "Граф рынка",
  "page.back": "К карте",
  "page.lead":
    "Снимок {date} как база знаний: вакансия — атомарная заметка, роль, город и компания — хаб-заметки. Ниже видно, какие связи реально существуют, и каждая связь ведёт на страницу. Пустых узлов нет: в граф попадает только то, для чего собрана страница.",

  "card.jobs": "вакансий-заметок",
  "card.roleHubs": "ролей-хабов",
  "card.cityHubs": "городов-хабов",
  "card.companyHubs": "компаний-хабов",

  "links.title": "Как связаны вакансии",
  "links.lead":
    "Латеральная связь — блок «Похожие» на странице вакансии. Причина связи не угадывается, а берётся из данных снимка: та же компания, тот же город и роль, та же роль и опыт, та же роль. Связь двусторонняя по построению: если A показывает B, то B показывает A — иначе половина ссылок вела бы в одну сторону. Два соседа — нижняя граница, а не украшение: вакансия, связанная только со своей ролью, — это лист без продолжения, а не заметка базы знаний.",
  "links.linked": "вакансий со связью",
  "links.orphans": "без латеральной связи",
  "links.minDegree": "связей у вакансии, минимум",
  "links.medianDegree": "связей у вакансии, медиана",
  "links.withoutCompany": "без страницы компании",
  "links.note":
    "{edges} пар связей. По компании — {company}, по городу и роли — {cityRole}; остальные держатся на роли и опыте. Вакансия без страницы компании остаётся в графе связей: причину даёт роль, а не работодатель.",

  "tabs.label": "Разделы графа",
  "tabs.market": "Рынок",
  "tabs.vacancies": "Вакансии",
  "tabs.read": "Как читать",

  "market.title": "Как связан рынок",
  "market.lead":
    "Три оси вокруг рынка: роли, города и компании. Сплошные линии — иерархия «рынок → ось → хаб», пунктир — латеральная связь, посчитанная по вакансиям: компания связана с ролью и городом, город — с ролью. Толщина пунктира — сколько вакансий эту связь подтверждают. Компании подписаны при наведении: все подписи на дуге перекрыли бы друг друга. Фильтры собраны по тем же трём осям: галочка на оси прячет её целиком, галочка на значении — один город или компанию, а число рядом — сколько вакансий за ним стоит.",
  "market.graphTitle": "Граф рынка: роли, города и компании",
  "market.graphDescription": "Хабы рынка и латеральные связи, посчитанные по вакансиям снимка.",
  "market.searchPlaceholder": "Найти компанию, город или роль…",

  "vacancies.title": "Все вакансии снимка",
  "vacancies.lead":
    "{n} листьев в пяти секторах: площадь сектора пропорциональна числу вакансий, цвет — роли. Внутри сектора вакансии идут кольцами, от большей вилки к меньшей. Пунктир между листьями — та же связь, что в блоке «Похожие»: у каждой вакансии не меньше двух соседей внутри своей роли, поэтому лист связан не только с хабом роли. Наведите на точку, чтобы увидеть название, компанию, город и вилку; клик открывает страницу вакансии. Поиск ищет и по названию, и по компании, а Enter переходит по совпадениям. Фильтр ролей гасит роль вместе со всеми её вакансиями — не только хаб.",
  "vacancies.graphTitle": "Граф всех вакансий снимка",
  "vacancies.graphDescription":
    "Вакансии снимка, сгруппированные по ролям: цвет и сектор — роль, пунктир — связь с похожими вакансиями.",
  "vacancies.searchPlaceholder": "Найти вакансию, компанию или город…",

  "read.title": "Как читать граф",
  "read.node": "Узел — заметка: вакансия, роль, город или компания. Клик открывает её страницу.",
  "read.edge": "Рёбро — связь, а не сходство: оно либо иерархическое, либо посчитано по вакансиям.",
  "read.marketOnly":
    "Рыночный граф не содержит вакансий: там вакансия — не узел, а голос за связь между компанией, городом и ролью. Связи самих вакансий — во вкладке «Вакансии»: у каждой вакансии минимум два соседа-вакансии внутри её роли, а причина связи та же, что в блоке «Похожие» на странице вакансии.",
  "read.filters":
    "Фильтры стоят в левой колонке рядом с разделами и меняются вместе с вкладкой. Они сгруппированы по осям: галочка на «Городах» убирает все города, галочка на «Москве» — только Москву и её рёбра. Число рядом — вакансии хаба, а «скрыто N» на кнопке — сколько узлов погашено.",
  "read.focus":
    "«Фокус» подсвечивает узел и его соседей при наведении: на плотном секторе это отвечает, с чем именно связана компания или город.",
  "read.signals": "«Связи по вакансиям» убирает латеральный пунктир и оставляет только иерархию: хаб роли и его листья.",
  "read.index": "Индекс под графом — те же ссылки без JavaScript и без зума.",

  "hubs.title": "Хабы рынка",
  "hubs.lead":
    "Каждый узел графа — собранная страница. Поиск и фильтры помогают найти нужное, но разделы работают и без них.",
  "hubs.roles": "{n} страниц: рынок, медиана и работодатели по каждой роли.",
  "hubs.cities": "{n} страниц: снимок, медиана, роли и работодатели города.",
  "hubs.companies": "{n} страниц с открытыми вакансиями во всех ролях.",
  "hubs.changes": "что пришло и ушло между снимками.",

  "page.note":
    "Граф собирается на сборке из коллекции вакансий. Связи не выдуманы: на рынке латеральное ребро существует, только если у компании или города есть вакансия в этой роли, а у вакансии — только если у двух заметок совпал признак из блока «Похожие». Метод и ограничения снимка — на странице ",
  "page.noteLink": "«Метод»",
  "page.noteTail": ".",

  "axis.role": "Роли",
  "axis.city": "Города",
  "axis.company": "Компании",

  "node.root": "Рынок аналитики",
  "node.jobs": "вакансий: {n}",
  "node.noCompany": "Без компании",

  "unit.nodes.one": "узел",
  "unit.nodes.few": "узла",
  "unit.nodes.many": "узлов",

  "filters.title": "Фильтры",
  "filters.all": "Все",
  "filters.master": "Показать или скрыть всю ось",
  "filters.stateAll": "все узлы",
  "filters.stateHidden": "скрыто {n}",

  "graph.search": "Найти узел графа…",
  "graph.searchLabel": "Поиск по узлам графа",
  "graph.matchesLabel": "Совпадений в поиске",
  "graph.controls": "Управление графом",
  "graph.focus": "Фокус",
  "graph.focusTitle": "Фокус: подсветить узел и его связи при наведении",
  "graph.signals": "Связи по вакансиям",
  "graph.signalsTitle": "Скрыть связи, посчитанные по вакансиям",
  "graph.zoomIn": "Приблизить",
  "graph.zoomOut": "Отдалить",
  "graph.reset": "Сбросить масштаб и положение",
  "graph.fullscreen": "Во весь экран",
  "graph.fullscreenExit": "Выйти из полноэкранного режима",
  "graph.hint":
    "Колесо или пинч — масштаб, перетаскивание — сдвиг, двойной клик — сброс. Enter в поиске переходит по совпадениям. Клик по узлу открывает страницу.",
  "graph.index": "Индекс графа — {n} {nodes}, ссылки без JavaScript",
  "graph.srSummary": "{title}. {description} Узлов: {n}. {counts}.",
  "graph.source":
    "Граф собирается на сборке из коллекции вакансий: узлы без страницы в него не попадают.",

  "cli.focusOn": "Режим фокуса включён: наведите на узел, чтобы увидеть его связи",
  "cli.focusOff": "Режим фокуса выключен",
  "cli.matches": "Совпадений: {n}. Enter — перейти к первому",
  "cli.nothing": "Ничего не найдено",
  "cli.count": "{i} из {n}",
  "cli.matchOf": "Совпадение {i} из {n}: {label}",
  "cli.zero": "0",
} as const;

const en: Record<keyof typeof ru, string> = {
  "page.title": "Market graph — how jobs, roles, cities and companies connect",
  "page.description":
    "A link map of the analyst market: roles, cities and companies as hubs, jobs as leaves. Every node leads to a page built from the hh.ru snapshot.",
  "page.heading": "Market graph",
  "page.back": "To the map",
  "page.lead":
    "The {date} snapshot as a knowledge base: a job is an atomic note, a role, a city and a company are hub notes. Below you can see which links really exist, and every link leads to a page. There are no empty nodes: only what has a page of its own makes it into the graph.",

  "card.jobs": "job notes",
  "card.roleHubs": "role hubs",
  "card.cityHubs": "city hubs",
  "card.companyHubs": "company hubs",

  "links.title": "How jobs connect",
  "links.lead":
    "A lateral link is the “Similar” block on a job page. The reason for a link is not guessed — it comes from the snapshot: the same company, the same city and role, the same role and experience, the same role. The link is reciprocal by construction: if A shows B, then B shows A, otherwise half the links would point one way. Two neighbours is a floor, not a decoration: a job linked only to its role is a leaf without a continuation, not a knowledge-base note.",
  "links.linked": "jobs with a link",
  "links.orphans": "without a lateral link",
  "links.minDegree": "links per job, minimum",
  "links.medianDegree": "links per job, median",
  "links.withoutCompany": "without a company page",
  "links.note":
    "{edges} linked pairs. By company — {company}, by city and role — {cityRole}; the rest hold on role and experience. A job without a company page stays in the link graph: the reason comes from the role, not the employer.",

  "tabs.label": "Graph sections",
  "tabs.market": "Market",
  "tabs.vacancies": "Jobs",
  "tabs.read": "How to read",

  "market.title": "How the market connects",
  "market.lead":
    "Three axes around the market: roles, cities and companies. Solid lines are the hierarchy “market → axis → hub”, the dashed line is a lateral link counted from jobs: a company is linked to a role and a city, a city to a role. The thickness of the dash is how many jobs confirm that link. Companies are labelled on hover: every label on the arc would overlap. The filters follow the same three axes: a checkbox on an axis hides it whole, a checkbox on a value hides one city or one company, and the number next to it is how many jobs stand behind it.",
  "market.graphTitle": "Market graph: roles, cities and companies",
  "market.graphDescription": "Market hubs and the lateral links counted from the snapshot's jobs.",
  "market.searchPlaceholder": "Search a company, city or role…",

  "vacancies.title": "Every job in the snapshot",
  "vacancies.lead":
    "{n} leaves in five sectors: the area of a sector is proportional to the number of jobs, the colour is the role. Inside a sector jobs go in rings, from the higher range to the lower. A dashed line between leaves is the same link as in the “Similar” block: every job has at least two neighbours inside its role, so a leaf is linked not only to the role hub. Hover a dot to see the title, the company, the city and the range; a click opens the job page. Search looks at the title and at the company, and Enter walks the matches. The role filter dims a role together with all its jobs — not just the hub.",
  "vacancies.graphTitle": "Graph of every job in the snapshot",
  "vacancies.graphDescription":
    "The snapshot's jobs grouped by role: colour and sector are the role, the dashes link a job to similar ones.",
  "vacancies.searchPlaceholder": "Search a job, company or city…",

  "read.title": "How to read the graph",
  "read.node": "A node is a note: a job, a role, a city or a company. A click opens its page.",
  "read.edge": "An edge is a link, not a similarity: it is either hierarchical or counted from jobs.",
  "read.marketOnly":
    "The market graph holds no jobs: there a job is not a node but a vote for a link between a company, a city and a role. The links of the jobs themselves are in the “Jobs” tab: every job has at least two job neighbours inside its role, and the reason is the same as in the “Similar” block on a job page.",
  "read.filters":
    "The filters sit in the left column next to the sections and switch with the tab. They are grouped by axis: a checkbox on “Cities” removes every city, a checkbox on “Moscow” only Moscow and its edges. The number next to a value is the hub's jobs, and “N hidden” on the button is how many nodes are dimmed.",
  "read.focus":
    "“Focus” highlights a node and its neighbours on hover: on a dense sector it answers what exactly a company or a city is linked to.",
  "read.signals": "“Links from jobs” removes the lateral dashes and leaves only the hierarchy: the role hub and its leaves.",
  "read.index": "The index under the graph is the same links without JavaScript and without zoom.",

  "hubs.title": "Market hubs",
  "hubs.lead":
    "Every node of the graph is a page that exists. Search and filters help you find things, but the sections work without them.",
  "hubs.roles": "{n} pages: the market, the median and the employers of each role.",
  "hubs.cities": "{n} pages: the snapshot, the median, the roles and the employers of a city.",
  "hubs.companies": "{n} pages with open jobs across all roles.",
  "hubs.changes": "what came and what left between snapshots.",

  "page.note":
    "The graph is built at build time from the vacancy collection. No link is invented: on the market a lateral edge exists only when a company or a city has a job in that role, and on a job only when two notes share a feature from the “Similar” block. The method and the limitations of the snapshot are on the ",
  "page.noteLink": "“Method”",
  "page.noteTail": " page.",

  "axis.role": "Roles",
  "axis.city": "Cities",
  "axis.company": "Companies",

  "node.root": "Analytics market",
  "node.jobs": "jobs: {n}",
  "node.noCompany": "No company named",

  "unit.nodes.one": "node",
  "unit.nodes.few": "nodes",
  "unit.nodes.many": "nodes",

  "filters.title": "Filters",
  "filters.all": "All",
  "filters.master": "Show or hide the whole axis",
  "filters.stateAll": "all nodes",
  "filters.stateHidden": "{n} hidden",

  "graph.search": "Search a graph node…",
  "graph.searchLabel": "Search graph nodes",
  "graph.matchesLabel": "Search matches",
  "graph.controls": "Graph controls",
  "graph.focus": "Focus",
  "graph.focusTitle": "Focus: highlight a node and its links on hover",
  "graph.signals": "Links from jobs",
  "graph.signalsTitle": "Hide the links counted from jobs",
  "graph.zoomIn": "Zoom in",
  "graph.zoomOut": "Zoom out",
  "graph.reset": "Reset zoom and position",
  "graph.fullscreen": "Full screen",
  "graph.fullscreenExit": "Exit full screen",
  "graph.hint":
    "Wheel or pinch — zoom, drag — pan, double click — reset. Enter in the search walks the matches. A click on a node opens its page.",
  "graph.index": "Graph index — {n} {nodes}, links without JavaScript",
  "graph.srSummary": "{title}. {description} Nodes: {n}. {counts}.",
  "graph.source":
    "The graph is built at build time from the vacancy collection: a node without a page never gets in.",

  "cli.focusOn": "Focus mode on: hover a node to see its links",
  "cli.focusOff": "Focus mode off",
  "cli.matches": "Matches: {n}. Press Enter to jump to the first",
  "cli.nothing": "Nothing found",
  "cli.count": "{i} of {n}",
  "cli.matchOf": "Match {i} of {n}: {label}",
  "cli.zero": "0",
};

export const graph = { ru, en };
