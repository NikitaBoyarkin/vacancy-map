/**
 * Словарь: раздел «Аналитика рынка» (`/eda/` и `/en/eda/`).
 *
 * Здесь лежит всё, что рисует страница и общий рендер панелей
 * (`src/lib/eda-render.ts`): вкладки, заголовки таблиц и диаграмм, подписи
 * квантилей, «мало данных», оговорки. Один файл на две среды — сервер и
 * клиентский скрипт — потому что панели собирает один код: если бы подписи
 * сервера и браузера лежали в разных словарях, «до клика» и «после клика»
 * показывали бы разные слова.
 *
 * Числа и проценты сюда не вписываются: они приходят из снимка, а строки
 * получают их плейсхолдерами (`{n}`, `{share}`). Единственные числа в тексте —
 * пороги модели (5 вакансий, 3 вилки, шаг гистограммы) и множитель 1.13: это
 * правила расчёта, а не данные снимка. Пороги приезжают переменными
 * (`{min}`, `{median}`), чтобы словарь не разошёлся с `MIN_CELL`/`MIN_MEDIAN`.
 *
 * Форма файла обязательна: `ru` — источник истины, `en` типизирован как
 * `Record<keyof typeof ru, string>`, поэтому забытый английский ключ — ошибка
 * `astro check`, а не русская строка на английской странице.
 */

const ru = {
  /* ---------- страница ---------- */
  "page.title": "Аналитика рынка аналитиков — вилки, компании, навыки",
  "page.description":
    "Распределение вилок аналитиков России: квантили, компании, форматы работы и география. Снимок hh.ru. Фильтры, группировка и сортировки собирают любой срез рынка.",
  "page.ogAlt": "Аналитика рынка аналитиков: распределение вилок, компании, города",
  "page.back": "К карте",
  "page.h1": "Аналитика рынка",
  "page.lead":
    "Снимок {date}: {total} {jobs} продуктовой и дата-аналитики. Вилки приведены к «до НДФЛ». Считаются только вакансии, где вилка указана; в каждой строке рядом стоит n — сколько наблюдений стоит за числом. Фильтры, группировка и сортировка слева собирают разрез, а панели пересчитываются вместе с ним.",
  "page.tabsLabel": "Разделы аналитики",

  /* ---------- вкладки ---------- */
  "tab.salary": "Вилки",
  "tab.cuts": "Срезы",
  "tab.companies": "Компании",
  "tab.skills": "Навыки",
  "tab.geo": "География",

  /* ---------- панели: проза разделов ---------- */
  "panel.salary.title": "Распределение вилок",
  "panel.salary.lead":
    "Каждый столбец — диапазон в 25 000 ₽. Медиана делит рынок пополам, p90 показывает, где начинаются самые дорогие предложения. Выборка — то, что осталось после фильтров.",
  "panel.coverage.title": "Покрытие вилками",
  "panel.groups.title": "Срез по группам",
  "panel.groups.lead":
    "Одна таблица на выбранную группировку: сколько вакансий в группе, у скольких есть вилка, квартили и не держится ли медиана на одном работодателе. Группировка и сортировка — в правом верхнем углу раздела; клик по заголовку сортирует таблицу по этой колонке.",
  "panel.exp.title": "Опыт и медиана",
  "panel.exp.lead":
    "Медиана вилки по уровням опыта. Столбец — медиана, под ним — сколько вилок стоит за числом; срезы меньше трёх вилок не считаются.",
  "panel.formatRole.title": "Роль × формат",
  "panel.formatRole.lead":
    "Сколько вакансий каждой роли приходится на офис, гибрид и удалёнку. Как и в остальных срезах, ячейки меньше пяти вакансий не показываются.",
  "panel.formatRole.note": "n — сколько вакансий стоит за ячейкой.",
  "panel.companies.title": "Компании",
  "panel.skills.title": "Навыки",
  "panel.skills.note":
    "Синонимы сведены словарём: «SQL» и «MS SQL» — один навык, «Postgres» — PostgreSQL, а «Power BI» не слипается с «BI». Сумма по столбцу больше 100%: у одной вакансии навыков несколько.",
  "panel.skillsMatrix.title": "Навык × роль",
  "panel.skillsMatrix.lead":
    "Доля вакансий роли, в которых назван навык. Строки — двенадцать самых частых навыков среза, столбцы — роли; заливка тем плотнее, чем выше доля, а роли меньше пяти заполненных карточек не показываются.",
  "panel.skillsMatrix.note":
    "«—» — в этой роли навык не назван ни разу. n под названием роли — сколько вакансий этой роли заполнили список навыков: это знаменатель её столбца.",
  "panel.cities.title": "Города",
  "panel.cities.lead":
    "Показаны города с пятью и более вакансиями. Медиана считается, если вилок не меньше трёх; иначе — «мало данных». Ссылка ведёт на карту с этим городом в фильтре.",
  "panel.maps.title": "Карта рынка в равновеликой проекции",
  "panel.maps.lead":
    "Четыре карты снимка: где ищут аналитиков, как выглядит страна при равном весе регионов и насколько точна медиана вилки по регионам. Проекция — равновеликая Albers, а не Меркатор; неопределённость показана цветом и пикселем, а не спрятана.",
  "panel.maps.note":
    "Статичные карты снимка от {date}: их собирает R-скрипт design-plans/r-spatial-map/build_maps.R; фильтры выше эти карты не пересчитывают.",
  "panel.maps.stale":
    "Карты построены для снимка {mapDate}, текущий снимок страницы — {pageDate}: пересоберите карты скриптом build_maps.R.",
  "maps.cities.title": "Города: где ищут аналитиков",
  "maps.cities.caption":
    "Площадь кружка пропорциональна числу вакансий; равновеликая проекция Albers. Города вне контура границ показаны точками и в региональных агрегатах не участвуют.",
  "maps.cities.alt": "Карта России: кружки городов с числом вакансий, крупнее всего Москва",
  "maps.regions.title": "Регионы: один гекс — один регион",
  "maps.regions.caption":
    "Равновесный hexmap: у каждого региона одинаковая площадь гекса, цвет — число вакансий по log1p-шкале. Это равный вес, а не площадь земли и не расстояние.",
  "maps.regions.alt": "Hexmap России: равные гексы регионов, тёмным выделена Москва",
  "maps.salary.title": "Вилка по регионам: медиана и SE",
  "maps.salary.caption":
    "VSUP: оттенок — медиана вилки, насыщенность — её бутстреп-SE; регионы с шумной оценкой светлеют. Бежевые регионы — меньше трёх вилок, медианы нет.",
  "maps.salary.alt": "VSUP-карта регионов России: цветные регионы с медианой и стандартной ошибкой, остальные бежевые",
  "maps.pixel.title": "Равные гексы + пиксельная неопределённость",
  "maps.pixel.caption":
    "Регионы с медианой на равных гексах: пиксель — выборка из N(медиана, SE²), поэтому шумные оценки выглядят пестрее. Бежевые гексы — медианы нет.",
  "maps.pixel.alt": "Hexmap регионов России с цветными пикселями неопределённости в регионах с медианой",

  /* ---------- «как это читать» ---------- */
  "read.title": "Как это читать",
  "read.minority.term": "Вилка у меньшинства.",
  "read.minority.text":
    "Медианы считаются только по вакансиям с вилкой; компании, которые её скрывают, могут платить выше — тогда медиана описывает только ту часть рынка, что называет цифру.",
  "read.gross.term": "Gross.",
  "read.gross.text":
    "Вилки «на руки» приведены к «до НДФЛ» множителем 1.13; валютные вакансии из медиан исключены.",
  "read.thin.term": "Малые срезы.",
  "read.thin.text":
    "Ячейки меньше пяти вакансий скрыты, медианы меньше трёх — не считаются. Фильтр не отменяет порог: сузили выборку — часть групп честно исчезнет.",
  "read.oneDate.term": "Одна дата.",
  "read.oneDate.text":
    "Это снимок {date}, а не временной ряд. hh обновляет выдачу ежедневно.",
  "read.method": "Метод, геокодинг и провенанс",

  /* ---------- оговорки в диалоге (Base UI) ---------- */
  "caveat.trigger": "Почему цифры с пометкой?",
  "caveat.tooltip":
    "Оговорки срезов: концентрация работодателя, покрытие вилками и дата снимка",
  "caveat.title": "Как читать медиану",
  "caveat.intro":
    "Пометка «доля топ-работодателя» означает, что медиану среза держит одна компания. Прочитайте оговорки, прежде чем сравнивать числа.",
  "caveat.close": "Закрыть",
  "caveat.footnote": "Тот же текст без JS живёт ниже, в разделе «Как это читать».",
  "combo.placeholder": "Выберите…",
  "combo.empty": "Ничего не найдено",
  "combo.open": "Открыть список",
  "combo.clear": "Очистить",

  /* ---------- панель фильтров ---------- */
  "filters.title": "Фильтры",
  "filters.choices": "Роль, опыт, формат",
  "filters.close": "Закрыть",
  "filters.count": "{n} из {total}",
  "filters.role": "Роль",
  "filters.exp": "Опыт",
  "filters.format": "Формат",
  "filters.city": "Город",
  "filters.allCities": "Все города",
  "filters.company": "Компания",
  "filters.allCompanies": "Все компании",
  "filters.search": "Поиск",
  "filters.searchPlaceholder": "Название или компания",
  "filters.salary": "Вилка, ₽",
  "filters.salaryFrom": "Вилка от",
  "filters.salaryTo": "Вилка до",
  "filters.salaryOnly": "Только с вилкой",
  "filters.group": "Группировка",
  "filters.sort": "Сортировка групп",
  "filters.reset": "Сбросить фильтры",
  "filters.note":
    "Разрез живёт в адресе: ссылкой передаётся и фильтр, и группировка. Срезы меньше пяти вакансий скрыты, медиана считается от трёх вилок.",

  /* ---------- оси группировки и сортировки ---------- */
  "axis.role": "По роли",
  "axis.exp": "По опыту",
  "axis.format": "По формату",
  "axis.city": "По городу",
  "axis.company": "По компании",
  "axis.day": "По дате публикации",
  "sort.n": "Вакансий: больше",
  "sort.median-desc": "Медиана: больше",
  "sort.median-asc": "Медиана: меньше",
  "sort.cover": "Доля с вилкой",
  "sort.name": "Название: А→Я",

  /* ---------- подписи групп из модели ---------- */
  "group.other": "другое",
  "group.noExperience": "не указан",
  "group.noCompany": "Без компании",
  "group.noDate": "Без даты",

  /* ---------- сводка ---------- */
  "kpi.median": "медиана вилки",
  "kpi.iqr": "межквартильный размах",
  "kpi.withRange": "вакансий с вилкой",

  /* ---------- распределение вилок ---------- */
  "chart.salary.empty": "В этом срезе нет вакансий с вилкой — распределение не построить.",
  "chart.salary.binRange": "{from}–{to} ₽: {n}",
  "chart.salary.binTop": "{from} ₽ и выше: {n}",
  "chart.salary.aria":
    "Гистограмма вилок, шаг 25 тысяч рублей, {n} {ranges}",
  "chart.thousands": "к",

  /* ---------- покрытие вилками ---------- */
  "coverage.lead":
    "Вилку указывают {withFork} из {total} вакансий — это {share}; зарплатные выводы описывают только эту долю рынка.",
  "coverage.empty": "Срез пуст: вилок и вакансий без вилки в нём нет.",
  "coverage.aria": "Вилка указана в {share} вакансий",
  "coverage.with": "с вилкой — {share}",
  "coverage.without": "без вилки — {share}",
  "coverage.caption": "{withFork} вакансий с вилкой · {without} без",
  "coverage.note":
    "Потолок шкалы — {ceiling}; фактический максимум среза — {max}, на потолке {at} из {forks} вилок.",
  "coverage.note.lower":
    "Больше половины вилок среза стоят на потолке — медианы срезов являются оценкой снизу.",
  "coverage.note.hint":
    "Если в срезе больше половины вилок стоят на потолке, его медиана читается как оценка снизу.",

  /* ---------- кривая опыта ---------- */
  "exp.aria": "Медиана вилки по уровням опыта",
  "exp.tip.median": "{label}: медиана {money}, вилок {n}",
  "exp.tip.empty": "{label}: мало данных, вилок {n}",
  "exp.lowData": "мало данных",
  "exp.note.correlation":
    "r = {r} — корреляция Пирсона кода опыта и медианы вилки.",
  "exp.note.noCorrelation": "Корреляция не считается: недостаточно вилок.",
  "exp.note.ceiling":
    "Медиана среза {labels} — оценка снизу: больше половины вилок равны максимуму среза.",
  "exp.note.warning":
    "{label}: {topForks} из {forks} вилок — один работодатель «{top}», без него медиана {median} (n = {n}).",
  "exp.note.warningTail":
    "Такие срезы измеряют состав работодателей, а не ставку рынка для уровня.",

  /* ---------- срез по группам ---------- */
  "groups.aria":
    "Срез по группам: вакансии, покрытие вилками, квантили и концентрация работодателя",
  "groups.empty":
    "Под такие фильтры не набирается ни одной группы из {min} {jobs}.",
  "groups.col.group": "Группа",
  "groups.col.n": "Вакансий",
  "groups.col.with": "С вилкой",
  "groups.col.cover": "Покрытие",
  "groups.col.p25": "p25",
  "groups.col.median": "Медиана",
  "groups.col.p75": "p75",
  "groups.col.top": "Топ-работодатель",
  "groups.col.topShare": "Топ-доля",
  "groups.col.without": "Без него",
  "groups.note":
    "Группировка — {axis}. Срезы меньше {min} вакансий не показываются, медиана считается от {median} вилок; «Без него» — медиана без топ-работодателя группы.",
  "groups.note.company":
    "Концентрация работодателя здесь не считается: при группировке по компании топ-работодатель группы — она сама.",
  "groups.note.warn":
    "Доля топ-работодателя выше 30% в срезах «{labels}»: разрыв по срезу может быть эффектом одного работодателя.",
  "groups.note.clear": "Ни в одной группе доля топ-работодателя не превышает 30%.",

  /* ---------- срезы роль / опыт / формат ---------- */
  "cut.role": "Роль",
  "cut.exp": "Опыт",
  "cut.format": "Формат работы",
  "cut.nOf": "{withSalary} из {n}",
  "cut.note":
    "Черта — медиана, полоса — от p25 до p75. Срезы меньше {min} вакансий не показываются. Разрывы по формату и городу описательны: после разреза по роли и опыту «премия за удалёнку» не подтверждается.",
  "cut.empty": "В этом срезе нет групп с {min}+ вакансиями.",

  /* ---------- роль × формат ---------- */
  "formatRole.empty":
    "Разбивка «роль × формат» в этом срезе не собрана: ячеек с {min}+ вакансиями нет.",
  "formatRole.col.role": "Роль",
  "formatRole.col.format": "Формат",
  "formatRole.col.n": "Вакансий",

  /* ---------- компании ---------- */
  "companies.lead":
    "Топ-10 работодателей дают {share} всех вакансий среза. У большинства крупнейших компаний вилки нет, поэтому зарплатная выборка смещена к тем, кто её публикует. Всего работодателей: {total}.",
  "companies.empty": "В этом срезе нет вакансий с указанной компанией.",
  "companies.col.name": "Компания",
  "companies.col.n": "Вакансий",
  "companies.col.with": "С вилкой",
  "companies.col.median": "Медиана",

  /* ---------- города ---------- */
  "cities.empty": "В этом срезе нет городов с {min}+ вакансиями.",
  "cities.col.city": "Город",
  "cities.col.n": "Вакансий",
  "cities.col.with": "С вилкой",
  "cities.col.median": "Медиана",

  /* ---------- навыки ---------- */
  "skills.empty":
    "В этом срезе нет вакансий с заполненным списком навыков: карточку заполняют не все работодатели.",
  "skills.lead":
    "Навыки берутся из карточки вакансии — списка, который заполняет работодатель. Он заполнен у {withSkills} из {total} вакансий среза, поэтому доля считается по заполненным, а не по всему рынку: пустая карточка значит «не указали», а не «навык не нужен».",
  "skills.top.empty": "Нечего показать: навыки в срезе не собраны.",
  "skills.col.skill": "Навык",
  "skills.col.n": "Вакансий",
  "skills.col.share": "Доля",
  "skills.matrix.empty":
    "Матрица не строится: ни в одной роли нет {min}+ заполненных карточек.",
  "skills.matrix.aria":
    "Навык × роль: доля вакансий роли, где навык назван",
  "skills.matrix.skill": "Навык",

  /* ---------- состояния ---------- */
  "empty.notice":
    "Под такие фильтры не подошла ни одна вакансия. Снимите часть условий или сбросьте фильтры.",
} as const;

const en: Record<keyof typeof ru, string> = {
  /* ---------- page ---------- */
  "page.title": "Analyst market analysis — salary ranges, companies, skills",
  "page.description":
    "How analyst salaries are distributed across Russia: quantiles, companies, work formats and geography. An hh.ru snapshot. Filters, grouping and sorting build any slice of the market.",
  "page.ogAlt":
    "Analyst market analysis: salary range distribution, companies, cities",
  "page.back": "To the map",
  "page.h1": "Market analysis",
  "page.lead":
    "Snapshot of {date}: {total} {jobs} in product and data analytics. Salary ranges are gross. Only jobs that name a range are counted, and every row carries n — the number of observations behind the figure. Filters, grouping and sorting on the left build a slice, and the panels recompute with it.",
  "page.tabsLabel": "Analysis sections",

  /* ---------- tabs ---------- */
  "tab.salary": "Salary ranges",
  "tab.cuts": "Slices",
  "tab.companies": "Companies",
  "tab.skills": "Skills",
  "tab.geo": "Geography",

  /* ---------- panels ---------- */
  "panel.salary.title": "Salary range distribution",
  "panel.salary.lead":
    "Each bar is a ₽25,000 band. The median splits the market in half, p90 shows where the most expensive offers begin. The sample is whatever survives the filters.",
  "panel.coverage.title": "Salary range coverage",
  "panel.groups.title": "Slice by group",
  "panel.groups.lead":
    "One table per grouping: how many jobs a group holds, how many of them name a range, the quartiles, and whether the median rests on a single employer. Grouping and sorting sit in the top-right toolbar; clicking a column header sorts the table by it.",
  "panel.exp.title": "Experience and the median",
  "panel.exp.lead":
    "Median salary range by experience level. The bar is the median, n beneath it is the number of ranges behind the figure; slices with fewer than three ranges are not computed.",
  "panel.formatRole.title": "Role × work format",
  "panel.formatRole.lead":
    "How many jobs of each role are on-site, hybrid and remote. As in every other slice, cells with fewer than five jobs are not shown.",
  "panel.formatRole.note": "n is the number of jobs behind the cell.",
  "panel.companies.title": "Companies",
  "panel.skills.title": "Skills",
  "panel.skills.note":
    "Synonyms are merged by a dictionary: “SQL” and “MS SQL” are one skill, “Postgres” is PostgreSQL, and “Power BI” does not merge with “BI”. Column totals exceed 100% because one job lists several skills.",
  "panel.skillsMatrix.title": "Skill × role",
  "panel.skillsMatrix.lead":
    "The share of a role's jobs that name the skill. Rows are the twelve most common skills in the slice, columns are roles; the fill is denser where the share is higher, and roles with fewer than five filled cards are not shown.",
  "panel.skillsMatrix.note":
    "“—” means the skill is never named in that role. n under a role name is how many jobs of that role filled in the skill list: it is the denominator of that column.",
  "panel.cities.title": "Cities",
  "panel.cities.lead":
    "Cities with five or more jobs are shown. A median is computed when at least three ranges are named; otherwise the row says “too little data”. The link opens the map with that city as a filter.",
  "panel.maps.title": "Market map in equal-area projection",
  "panel.maps.lead":
    "Four maps of the snapshot: where analysts are hired, what the country looks like with equal regional weight, and how certain the median salary range is by region. The projection is equal-area Albers, not Mercator; uncertainty is shown in colour and pixels rather than hidden.",
  "panel.maps.note":
    "Static maps of the {date} snapshot, built by the R script design-plans/r-spatial-map/build_maps.R; the filters above do not recompute them.",
  "panel.maps.stale":
    "The maps were built for the {mapDate} snapshot while the page shows {pageDate}: rebuild them with build_maps.R.",
  "maps.cities.title": "Cities: where analysts are hired",
  "maps.cities.caption":
    "Circle area is proportional to the number of vacancies; equal-area Albers projection. Cities outside the boundary contour are shown as dots and do not participate in regional aggregates.",
  "maps.cities.alt": "Map of Russia: city circles sized by vacancy count, Moscow is the largest",
  "maps.regions.title": "Regions: one hex, one region",
  "maps.regions.caption":
    "Equal-weight hexmap: every region gets an equally sized hex, colour is the vacancy count on a log1p scale. Equal weight, not land area and not distance.",
  "maps.regions.alt": "Hexmap of Russia: equal region hexes with Moscow highlighted dark",
  "maps.salary.title": "Salary by region: median and SE",
  "maps.salary.caption":
    "VSUP: hue is the median salary range, saturation is its bootstrap SE, so noisy estimates fade. Beige regions have fewer than three ranges, hence no median.",
  "maps.salary.alt": "VSUP map of Russian regions: coloured regions with median and standard error, the rest beige",
  "maps.pixel.title": "Equal hexes + pixel uncertainty",
  "maps.pixel.caption":
    "Regions with a median on equal hexes: each pixel is a draw from N(median, SE²), so noisier estimates look grainier. Beige hexes have no median.",
  "maps.pixel.alt": "Hexmap of Russian regions with coloured uncertainty pixels in regions that have a median",

  /* ---------- how to read ---------- */
  "read.title": "How to read this",
  "read.minority.term": "Only a minority name a range.",
  "read.minority.text":
    "Medians are computed only over jobs that name a range; companies that hide it may pay above — so the median describes only the part of the market that states a figure.",
  "read.gross.term": "Gross.",
  "read.gross.text":
    "Net ranges are converted to gross with a 1.13 multiplier; non-ruble jobs are excluded from medians.",
  "read.thin.term": "Thin slices.",
  "read.thin.text":
    "Cells with fewer than five jobs are hidden, medians over fewer than three are not computed. A filter does not lift the threshold: narrow the sample and some groups honestly disappear.",
  "read.oneDate.term": "One date.",
  "read.oneDate.text":
    "This is a snapshot of {date}, not a time series. hh refreshes its results daily.",
  "read.method": "Method, geocoding and provenance",

  /* ---------- caveats in the dialog (Base UI) ---------- */
  "caveat.trigger": "Why are some figures flagged?",
  "caveat.tooltip":
    "Slice caveats: employer concentration, salary coverage and the snapshot date",
  "caveat.title": "How to read the median",
  "caveat.intro":
    "A flagged employer share means one company holds the slice median. Read the caveats before comparing the numbers.",
  "caveat.close": "Close",
  "caveat.footnote": "Without JS the same text lives below, in “How to read this”.",
  "combo.placeholder": "Select…",
  "combo.empty": "No matches",
  "combo.open": "Open list",
  "combo.clear": "Clear",

  /* ---------- filter panel ---------- */
  "filters.title": "Filters",
  "filters.choices": "Role, experience, format",
  "filters.close": "Close",
  "filters.count": "{n} of {total}",
  "filters.role": "Role",
  "filters.exp": "Experience",
  "filters.format": "Format",
  "filters.city": "City",
  "filters.allCities": "All cities",
  "filters.company": "Company",
  "filters.allCompanies": "All companies",
  "filters.search": "Search",
  "filters.searchPlaceholder": "Title or company",
  "filters.salary": "Salary, ₽",
  "filters.salaryFrom": "Salary from",
  "filters.salaryTo": "Salary to",
  "filters.salaryOnly": "With a range only",
  "filters.group": "Grouping",
  "filters.sort": "Group sorting",
  "filters.reset": "Reset filters",
  "filters.note":
    "The slice lives in the address: a link carries both the filter and the grouping. Slices of fewer than five jobs are hidden, a median needs at least three ranges.",

  /* ---------- axes and sorts ---------- */
  "axis.role": "By role",
  "axis.exp": "By experience",
  "axis.format": "By format",
  "axis.city": "By city",
  "axis.company": "By company",
  "axis.day": "By publication date",
  "sort.n": "Jobs: most first",
  "sort.median-desc": "Median: high to low",
  "sort.median-asc": "Median: low to high",
  "sort.cover": "Share with a range",
  "sort.name": "Name: A→Z",

  /* ---------- model group labels ---------- */
  "group.other": "other",
  "group.noExperience": "not specified",
  "group.noCompany": "No company",
  "group.noDate": "No date",

  /* ---------- summary ---------- */
  "kpi.median": "median salary range",
  "kpi.iqr": "interquartile range",
  "kpi.withRange": "jobs with a range",

  /* ---------- salary distribution ---------- */
  "chart.salary.empty":
    "No job in this slice names a salary range, so there is no distribution to draw.",
  "chart.salary.binRange": "₽{from}–{to}: {n}",
  "chart.salary.binTop": "₽{from}+: {n}",
  "chart.salary.aria": "Salary range histogram, ₽25,000 steps, {n} {ranges}",
  "chart.thousands": "k",

  /* ---------- coverage ---------- */
  "coverage.lead":
    "A salary range is named in {withFork} of {total} jobs — {share}; pay conclusions describe only that part of the market.",
  "coverage.empty": "The slice is empty: it holds neither ranges nor jobs without one.",
  "coverage.aria": "A salary range is named in {share} of jobs",
  "coverage.with": "with a range — {share}",
  "coverage.without": "without a range — {share}",
  "coverage.caption": "{withFork} jobs with a range · {without} without",
  "coverage.note":
    "The scale ceiling is {ceiling}; the actual maximum of the slice is {max}, and {at} of {forks} ranges sit on the ceiling.",
  "coverage.note.lower":
    "More than half of the slice's ranges sit on the ceiling — the slice medians are a lower bound.",
  "coverage.note.hint":
    "When more than half of a slice's ranges sit on the ceiling, its median reads as a lower bound.",

  /* ---------- experience curve ---------- */
  "exp.aria": "Median salary range by experience level",
  "exp.tip.median": "{label}: median {money}, {n} ranges",
  "exp.tip.empty": "{label}: too little data, {n} ranges",
  "exp.lowData": "too little data",
  "exp.note.correlation":
    "r = {r} — Pearson correlation between the experience code and the median salary range.",
  "exp.note.noCorrelation": "No correlation: not enough salary ranges.",
  "exp.note.ceiling":
    "{labels}: the median is a lower bound, because more than half of its ranges equal the slice maximum.",
  "exp.note.warning":
    "{label}: {topForks} of {forks} ranges come from one employer, “{top}”; without it the median is {median} (n = {n}).",
  "exp.note.warningTail":
    "Such slices measure the mix of employers, not the market rate for a level.",

  /* ---------- group table ---------- */
  "groups.aria":
    "Slice by group: jobs, salary range coverage, quantiles and employer concentration",
  "groups.empty": "No group of {min} {jobs} survives these filters.",
  "groups.col.group": "Group",
  "groups.col.n": "Jobs",
  "groups.col.with": "With a range",
  "groups.col.cover": "Coverage",
  "groups.col.p25": "p25",
  "groups.col.median": "Median",
  "groups.col.p75": "p75",
  "groups.col.top": "Top employer",
  "groups.col.topShare": "Top share",
  "groups.col.without": "Without it",
  "groups.note":
    "Grouping — {axis}. Slices of fewer than {min} jobs are not shown, and a median needs at least {median} ranges; “Without it” is the median without the group's top employer.",
  "groups.note.company":
    "Employer concentration is not computed here: when grouping by company, the group's top employer is the company itself.",
  "groups.note.warn":
    "The top employer holds more than 30% of ranges in “{labels}”: a gap across the slice may be one employer's price.",
  "groups.note.clear": "No group has a top employer above 30%.",

  /* ---------- role / experience / format cuts ---------- */
  "cut.role": "Role",
  "cut.exp": "Experience",
  "cut.format": "Work format",
  "cut.nOf": "{withSalary} of {n}",
  "cut.note":
    "The tick is the median, the band runs from p25 to p75. Slices of fewer than {min} jobs are not shown. Work-format and city gaps are descriptive: split by role and experience, the 'remote premium' does not hold.",
  "cut.empty": "No groups with {min}+ jobs in this slice.",

  /* ---------- role × format ---------- */
  "formatRole.empty":
    "The role × format breakdown is not built for this slice: no cell reaches {min}+ jobs.",
  "formatRole.col.role": "Role",
  "formatRole.col.format": "Format",
  "formatRole.col.n": "Jobs",

  /* ---------- companies ---------- */
  "companies.lead":
    "The top 10 employers account for {share} of all jobs in the slice. Most of the largest companies name no range, so the salary sample leans towards those that do. Employers in total: {total}.",
  "companies.empty": "No job in this slice names a company.",
  "companies.col.name": "Company",
  "companies.col.n": "Jobs",
  "companies.col.with": "With a range",
  "companies.col.median": "Median",

  /* ---------- cities ---------- */
  "cities.empty": "No city with {min}+ jobs in this slice.",
  "cities.col.city": "City",
  "cities.col.n": "Jobs",
  "cities.col.with": "With a range",
  "cities.col.median": "Median",

  /* ---------- skills ---------- */
  "skills.empty":
    "No job in this slice has a filled-in skill list: not every employer fills the card in.",
  "skills.lead":
    "Skills come from the job card, a list the employer fills in. It is filled for {withSkills} of {total} jobs in the slice, so the share is counted over filled cards, not over the whole market: an empty card means “not specified”, not “not needed”.",
  "skills.top.empty": "Nothing to show: no skills were collected for this slice.",
  "skills.col.skill": "Skill",
  "skills.col.n": "Jobs",
  "skills.col.share": "Share",
  "skills.matrix.empty":
    "The matrix is not built: no role has {min}+ filled cards.",
  "skills.matrix.aria": "Skill × role: the share of a role's jobs that name the skill",
  "skills.matrix.skill": "Skill",

  /* ---------- states ---------- */
  "empty.notice":
    "No job matches these filters. Drop some conditions or reset the filters.",
};

export const eda = { ru, en };
