/**
 * Словарь: строки карты, которые рисует клиентский скрипт.
 *
 * Сюда попадает только то, чего нет в разметке: подсказки над марками, пустые
 * состояния списка и подсказок, aria-live, подписи слоёв, таблица сравнения.
 * Всё, что стоит в HTML (`panel.filters`, кнопки, ползунки), живёт в
 * `dict/map.ts` — иначе один и тот же текст переводился бы дважды и разошёлся
 * бы на первой правке.
 *
 * Ключ начинается с назначения (`tip.`, `median.`, `compare.`), а не с имени
 * функции: «медианы нет» печатают подсказка, `<title>` кольца и плитка
 * карточки, и это обязана быть одна строка.
 *
 * Значения снимка — название вакансии, компания, город — здесь не лежат: это
 * данные, их переводят `vocabulary.ts` и `format.ts` на месте подписи.
 */

const ru = {
  /* ---------- загрузка ---------- */
  "status.loadFailed": "Не удалось загрузить данные карты",
  "status.retry": "Обновить",

  /* ---------- деньги и медиана ---------- */
  "money.missing": "вилка не указана",
  "money.unnamed": "не названа",
  "salary.any": "любая",
  "salary.range": "{min} — {max}",
  "salary.top": "500 000+",
  "detail.salaryRange": "от {from} до {to} ₽",
  "detail.salaryFrom": "от {value} ₽",
  "detail.salaryTo": "до {value} ₽",
  "median.none": "нет медианы",
  "median.noneWhy": "медианы нет: вилку назвали меньше трёх раз",
  "median.value": "медиана {value}",
  "median.cityTitle": "Медиана по {count} вакансиям города с вилкой",
  "median.cityHint": "Вилку назвали меньше трёх вакансий города — медианы нет",
  "chart.noSalaries": "нет вилок",

  /* ---------- компания и роль ---------- */
  "company.missing": "Компания не указана",
  "company.missingShort": "компания не указана",
  "role.fallback": "другое",

  /* ---------- сводка и срезы ---------- */
  "counter": "{shown} из {total} {unit}",
  "kpi.note":
    "Данные за {date}. Вилку указывают {filled} из {total} {unit} — медиана считается только по ним.",
  "slices.sub":
    "Снимок {date}. Возраст считается по всем открытым вакансиям hh по тем же запросам, что и карта; медианы — по {total} вакансиям, где указана вилка.",
  "slices.flow":
    "Всего открыто {total} {unit}. За последнюю неделю опубликовано {week}%, остальные висят дольше — рынок обновляется медленно.",
  "slices.from": "от {value}",
  "slices.forks": "вилок: {n}",
  "slices.topShare": "{share}% у одного работодателя",
  "slices.ceiling":
    "{label}: медиана на потолке шкалы — читать «от {value}»; выше этой суммы вилок в срезе нет.",
  "slices.concentrated":
    "{label}: {topForks} из {forks} вилок — один работодатель «{top}»; медиана {value}, без него {without}.",
  "slices.baseNote":
    "Медианы считаются только по вакансиям с вилкой: это выборка работодателей, которые её публикуют, а не весь рынок.",

  /* ---------- подсказки над марками ---------- */
  "tip.clickToZoom": "{place} · клик приблизит",
  "ring.km": "{km} км",
  "city.title": "{place} · {count} · {note}",
  "city.salaryTitle": "{place} · {note}",
  "focus.note": " · {count} · {note}",
  "live.city": "{place}: {count}",
  "live.saved": "Вакансия сохранена в шортлист",
  "live.unsaved": "Вакансия убрана из шортлиста",

  /* ---------- слои ---------- */
  "layer.density.note":
    "Слой «плотность»: сетка считает, сколько вакансий попало в ячейку, кольца — города, радиус — число вакансий; у Москвы он упирается в предел и помечен пунктиром.",
  "layer.salary.note":
    "Слой «вилка»: цвет — медианная вилка города, полый кружок — вилку назвали меньше трёх раз, медианы нет.",
  "layer.density.live": "Слой «плотность»: города, кольца и сетка вакансий",
  "layer.salary.live": "Слой «вилка»: цвет кружка — медианная вилка города, полый — медианы нет",
  "layer.links.note":
    "Слой «связи»: линии между вакансиями по причине связи (та же компания, город и роль, " +
    "роль и опыт, роль) и географической близости (до 1,5 км по прямой); на кадре страны — " +
    "дуги между городами с дистанцией, при выборе вакансии — её связи.",
  "layer.links.live": "Слой «связи»: линии между связанными вакансиями",
  "aria.density":
    "Карта вакансий в слое плотности: сетка вакансий, кольца городов, размер — число вакансий",
  "aria.salary":
    "Карта вакансий в слое вилки: цвет — медианная вилка города, полый кружок — медианы нет",
  "aria.links": "Карта вакансий в слое связей: линии между связанными вакансиями по причине",

  /* ---------- слой «Связи» ---------- */
  "links.reason.company": "та же компания",
  "links.reason.city-role": "тот же город и роль",
  "links.reason.role-experience": "та же роль и опыт",
  "links.reason.role": "та же роль",
  "links.reason.nearby": "рядом · ≤1,5 км",
  "links.distance.m": " · {n} м",
  "links.distance.km": " · {n} км",
  "links.title.edge": "{reason}: {a} ↔ {b}",
  "links.title.city": "{reason}: {a} ↔ {b} · {count} {unit}",
  "links.empty": "В этом срезе связей нет: ослабьте фильтры или выберите вакансию.",

  /* ---------- выпадающий список поиска ---------- */
  "search.emptyCorrected": "По запросу «{query}» ничего не нашлось.",
  "search.empty": "Ничего не нашлось. Попробуйте другое слово, город или роль.",
  "search.corrected": "Показали по запросу «{query}»",
  "search.found": "Найдено {count}",
  "search.more": "ещё {count}",
  "search.keyChoose": " выбрать · ",
  "search.keyOpen": " открыть",

  /* ---------- список вакансий ---------- */
  "list.corrected": "Показали по запросу «{query}».",
  "list.emptySearch":
    "Ничего не нашлось. Ищем по названию, компании, городу, роли, опыту, формату и навыкам из карточки — попробуйте короче.",
  "list.emptyFiltered": "Под эти фильтры не подошла ни одна вакансия.",
  "list.reset": "Сбросить фильтры",
  "card.saved": " · отложено",
  "card.hrTitle": "У компании есть публичный HR-контакт",

  /* ---------- панель вакансии ---------- */
  "detail.saved": "Отложено",
  "detail.save": "Отложить",
  "aria.neighbour": "{name}. {company}. {pay}",

  /* ---------- сравнение отложенных ---------- */
  "compare.disabled": "Отложите минимум две вакансии",
  "compare.ready": "Сравнить отложенные",
  "compare.empty":
    "Отложенных вакансий нет. Откройте вакансию на карте и нажмите «Отложить» — сравнение собирается из отложенных.",
  "compare.pick": "Отметьте минимум {min} вакансии — до {max} в одной таблице.",
  "compare.remove": "Убрать из отложенных: {name}",
  "compare.metric": "Метрика",
  "compare.row.company": "Компания",
  "compare.row.city": "Город",
  "compare.row.workplace": "Формат",
  "compare.row.role": "Роль",
  "compare.row.experience": "Опыт",
  "compare.row.salary": "Вилка",
  "compare.row.mid": "Середина вилки",
  "compare.row.percentile": "Перцентиль в роли и опыте",
  "compare.row.published": "Опубликована",
  "compare.row.posting": "Объявление",
  "compare.percentile.low": "мало данных",
  "compare.percentile.st": "{value}-й",
  "compare.percentile.nd": "{value}-й",
  "compare.percentile.rd": "{value}-й",
  "compare.percentile.th": "{value}-й",
  "compare.span.from": "от {value} ₽",
  "compare.span.to": "до {value} ₽",
  "compare.span.range": "{from} – {to} ₽",

  /* ---------- обмен ссылкой ---------- */
  "share.copied": "Ссылка скопирована",
  "share.failed": "Не удалось скопировать",

  /* ---------- мини-граф ---------- */
  "mini.role.missing": "роль не указана",
  "mini.city.missing": "город не указан",
  "mini.company.missing": "без компании",
  "mini.reason.city": "тот же город и роль",
  "mini.reason.role": "та же роль",
  "mini.reason.company": "та же компания",
  "mini.summary": "Связи вакансии: роль «{role}», город {city}, компания {company}.",
  "mini.summary.nearby": "Рядом {count} {unit} по связям: {reasons}.",
  "mini.summary.alone": "Соседей по этим связям в снимке нет.",
  "mini.absent.role": "не указана",
  "mini.absent.city": "не указан",
  "mini.absent.company": "не указана",

  /* ---------- подписи городов на карте ---------- */
  "label.count": "{name} · {count}",
  "label.salary": "{name} · {value} тыс.",
} as const;

const en: Record<keyof typeof ru, string> = {
  /* ---------- loading ---------- */
  "status.loadFailed": "Could not load the map data",
  "status.retry": "Reload",

  /* ---------- money and median ---------- */
  "money.missing": "salary not stated",
  "money.unnamed": "not stated",
  "salary.any": "any",
  "salary.range": "₽{min} – ₽{max}",
  "salary.top": "500,000+",
  "detail.salaryRange": "₽{from} – ₽{to}",
  "detail.salaryFrom": "from ₽{value}",
  "detail.salaryTo": "up to ₽{value}",
  "median.none": "no median",
  "median.noneWhy": "no median: salary stated fewer than three times",
  "median.value": "median {value}",
  "median.cityTitle": "Median across {count} city jobs with a stated salary",
  "median.cityHint": "Fewer than three city jobs state a salary — no median",
  "chart.noSalaries": "no salaries",

  /* ---------- company and role ---------- */
  "company.missing": "Company not specified",
  "company.missingShort": "company not specified",
  "role.fallback": "other",

  /* ---------- summary and slices ---------- */
  "counter": "{shown} of {total} {unit}",
  "kpi.note":
    "Data as of {date}. {filled} of {total} {unit} state a salary — the median is computed from those only.",
  "slices.sub":
    "Snapshot {date}. Age is counted over every open hh vacancy matching the same queries as the map; medians cover the {total} jobs with a stated salary.",
  "slices.flow":
    "{total} {unit} open in total. {week}% were published in the past week; the rest have been up longer — the market refreshes slowly.",
  "slices.from": "from {value}",
  "slices.forks": "{n} ranges",
  "slices.topShare": "{share}% from one employer",
  "slices.ceiling":
    "{label}: the median sits at the scale ceiling — read “from {value}”; no range in this slice goes higher.",
  "slices.concentrated":
    "{label}: {topForks} of {forks} ranges come from one employer, “{top}”; median {value} vs {without} without it.",
  "slices.baseNote":
    "Medians use only postings with a stated range: a sample of employers who publish it, not the whole market.",

  /* ---------- markers ---------- */
  "tip.clickToZoom": "{place} · click to zoom in",
  "ring.km": "{km} km",
  "city.title": "{place} · {count} · {note}",
  "city.salaryTitle": "{place} · {note}",
  "focus.note": " · {count} · {note}",
  "live.city": "{place}: {count}",
  "live.saved": "Job saved to the shortlist",
  "live.unsaved": "Job removed from the shortlist",

  /* ---------- layers ---------- */
  "layer.density.note":
    "Density layer: the grid counts how many jobs fall into a cell, rings mark cities, radius is the number of jobs; in Moscow it hits the cap and turns dashed.",
  "layer.salary.note":
    "Salary layer: colour is the city's median salary, a hollow dot means the salary was stated fewer than three times — there is no median.",
  "layer.density.live": "Density layer: cities, rings and the job grid",
  "layer.salary.live":
    "Salary layer: dot colour is the city's median salary, a hollow dot means no median",
  "layer.links.note":
    "Links layer: lines between jobs by connection reason — same company, city and role, " +
    "role and experience, same role — and by straight-line proximity (within 1.5 km); " +
    "at country zoom they arc between city pairs with distance, and selecting a job " +
    "shows its own links.",
  "layer.links.live": "Links layer: lines between connected jobs",
  "aria.density": "Job map, density layer: job grid, city rings, radius is the number of jobs",
  "aria.salary":
    "Job map, salary layer: colour is the city's median salary, a hollow dot means no median",
  "aria.links": "Job map, links layer: lines between connected jobs by connection reason",

  /* ---------- links layer ---------- */
  "links.reason.company": "same company",
  "links.reason.city-role": "same city and role",
  "links.reason.role-experience": "same role and experience",
  "links.reason.role": "same role",
  "links.reason.nearby": "nearby · ≤1.5 km",
  "links.distance.m": " · {n} m",
  "links.distance.km": " · {n} km",
  "links.title.edge": "{reason}: {a} ↔ {b}",
  "links.title.city": "{reason}: {a} ↔ {b} · {count} {unit}",
  "links.empty": "No links in this slice: relax the filters or select a job.",

  /* ---------- search suggestions ---------- */
  "search.emptyCorrected": "Nothing found for “{query}”.",
  "search.empty": "Nothing found. Try another word, a city or a role.",
  "search.corrected": "Showing results for “{query}”",
  "search.found": "{count} found",
  "search.more": "{count} more",
  "search.keyChoose": " select · ",
  "search.keyOpen": " open",

  /* ---------- job list ---------- */
  "list.corrected": "Showing results for “{query}”.",
  "list.emptySearch":
    "Nothing found. We search title, company, city, role, experience, work format and the skills listed in the job — try a shorter query.",
  "list.emptyFiltered": "No job matches these filters.",
  "list.reset": "Reset filters",
  "card.saved": " · saved",
  "card.hrTitle": "This company has a public HR contact",

  /* ---------- job panel ---------- */
  "detail.saved": "Saved",
  "detail.save": "Save",
  "aria.neighbour": "{name}. {company}. {pay}",

  /* ---------- saved-jobs comparison ---------- */
  "compare.disabled": "Save at least two jobs",
  "compare.ready": "Compare saved jobs",
  "compare.empty":
    "No saved jobs yet. Open a job on the map and press “Save” — the comparison is built from saved jobs.",
  "compare.pick": "Pick at least {min} jobs — up to {max} per table.",
  "compare.remove": "Remove from saved: {name}",
  "compare.metric": "Metric",
  "compare.row.company": "Company",
  "compare.row.city": "City",
  "compare.row.workplace": "Work format",
  "compare.row.role": "Role",
  "compare.row.experience": "Experience",
  "compare.row.salary": "Salary",
  "compare.row.mid": "Salary midpoint",
  "compare.row.percentile": "Percentile within role and experience",
  "compare.row.published": "Published",
  "compare.row.posting": "Posting",
  "compare.percentile.low": "not enough data",
  "compare.percentile.st": "{value}st",
  "compare.percentile.nd": "{value}nd",
  "compare.percentile.rd": "{value}rd",
  "compare.percentile.th": "{value}th",
  "compare.span.from": "from ₽{value}",
  "compare.span.to": "up to ₽{value}",
  "compare.span.range": "₽{from} – ₽{to}",

  /* ---------- sharing ---------- */
  "share.copied": "Link copied",
  "share.failed": "Could not copy the link",

  /* ---------- mini graph ---------- */
  "mini.role.missing": "role not specified",
  "mini.city.missing": "city not specified",
  "mini.company.missing": "no company",
  "mini.reason.city": "same city and role",
  "mini.reason.role": "same role",
  "mini.reason.company": "same company",
  "mini.summary": "Job connections: role “{role}”, city {city}, company {company}.",
  "mini.summary.nearby": "{count} {unit} nearby through these connections: {reasons}.",
  "mini.summary.alone": "No jobs share these connections in the snapshot.",
  "mini.absent.role": "not specified",
  "mini.absent.city": "not specified",
  "mini.absent.company": "not specified",

  /* ---------- city labels on the map ---------- */
  "label.count": "{name} · {count}",
  "label.salary": "{name} · ₽{value}k",
};

export const mapClient = { ru, en };
