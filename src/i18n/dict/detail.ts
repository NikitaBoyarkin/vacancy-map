/**
 * Словарь: страница одной вакансии — снимок hh (`/vacancy/<id>/`) и второй
 * источник (`/vacancy/source/<id>/`).
 *
 * Здесь только наш текст: подписи фактов, вкладки, вердикт по вилке, состояния
 * источника. Текст объявления работодателя сюда не попадает никогда — на
 * английской странице он остаётся русским дословно (`AGENTS.md`, «Описания
 * вакансий»), и подпись к нему объясняет почему.
 *
 * Значения полей снимка (роль, опыт, формат, грейд, город) лежат не здесь, а в
 * `src/i18n/vocabulary.ts`: они приходят из данных, а не из нашего текста.
 *
 * Ключ начинается с назначения строки (`fact.`, `tab.`, `market.`), а не с
 * имени компонента: карточку вакансии рисуют и страница, и «Похожие».
 */

const ru = {
  // `<title>` и `<meta name="description">` страницы hh.
  "meta.description":
    "Вакансия «{title}», {company}, {city}: {salary}. Опыт: {experience}. Снимок hh.ru от {date}.",
  "meta.company.none": "компания не указана",

  // Вилка вакансии: в `<meta>` и в карточке фактов.
  "salary.none": "вилка не указана",
  "salary.from": "от {value}",
  "salary.to": "до {value}",
  "salary.tax.net": " на руки",
  "salary.tax.gross": " до НДФЛ",
  "salary.midApprox": "середина до НДФЛ ≈ {value}",

  // Подписи фактов карточки.
  "fact.company": "Компания",
  "fact.city": "Город",
  "fact.role": "Роль",
  "fact.experience": "Опыт",
  "fact.workplace": "Формат",
  "fact.grade": "Грейд по названию",
  "fact.salary": "Вилка",
  "fact.published": "Опубликована",
  "fact.snapshot": "Снимок",
  "fact.origin": "Источник",
  "fact.collected": "Снято",

  "value.none": "не указана",
  "value.company.none": "Компания не указана",
  "value.grade.none": "не выведен",

  // Возврат на карту и действия страницы.
  "action.backMap": "К карте",
  "action.openHh": "Открыть на hh",
  "action.showOnMap": "Показать на карте",
  "action.save": "Отложить",
  "action.saved": "Отложено",

  // Медиана рынка рядом с вилкой вакансии.
  "market.aria": "Медиана по рынку",
  "market.label": "Медиана {source}",
  "market.source.roleExperience": "по роли и опыту",
  "market.source.role": "по роли",
  "market.source.experience": "по опыту",
  "market.source.market": "по всему рынку",
  "market.empty": "недостаточно вилок",
  "market.meta": "n\u00a0=\u00a0{n} · вилки у {withSalary} из {n}",

  // Вердикт говорит о вакансии, а не о читателе: «ваша вилка» приписала бы
  // читателю число из объявления (`tests/test_copy_contract.py`).
  "verdict.flat": "вилка на уровне медианы",
  "verdict.above": "середина вилки на {share}% выше медианы",
  "verdict.below": "середина вилки на {share}% ниже медианы",

  // Вкладки страницы.
  "tabs.label": "Разделы вакансии",
  "tab.description": "Описание",
  "tab.contacts": "Контакты",
  "tab.related": "Похожие",

  // Описание: текст работодателя не переводится.
  "description.title": "Описание вакансии",
  "description.note":
    "Блок ниже — оригинал, а не перевод: текст объявления работодателя дословно и контекст снимка, посчитанный по-русски. Пересказ перестал бы быть объявлением работодателя.",
  "description.unavailable":
    "Описание недоступно: источник не отдал текст объявления. Ниже — только контекст снимка.",

  // Контакты работодателя.
  "contacts.aria": "Контакты работодателя",
  "contacts.title": "Контакты работодателя",
  "contacts.note":
    "Публичные HR-контакты компании. Пишите по ним про любую её вакансию, не только эту.",
  "contacts.note.checked":
    "Публичные HR-контакты компании, проверены {date}. Пишите по ним про любую её вакансию, не только эту.",
  "contacts.none":
    "Контакты этой компании ещё не собирали. Сбор идёт по работодателям с тремя и более вакансиями.",
  "contacts.none.searched":
    "Публичного HR-контакта у компании нет — искали и не нашли. Это обычное дело для небольших работодателей: отклик через hh остаётся рабочим путём.",
  "contacts.none.searchedOn":
    "Публичного HR-контакта у компании нет — искали {date} и не нашли. Это обычное дело для небольших работодателей: отклик через hh остаётся рабочим путём.",
  "contacts.evidence": "источник",

  "contact.telegram": "Telegram",
  "contact.linkedin": "LinkedIn",
  "contact.careers": "Карьерный сайт",
  "contact.email": "Почта",
  "contact.other": "Другое",

  // Похожие вакансии.
  "related.title": "Похожие вакансии",
  "related.note":
    "Связь объяснена и двусторонняя: причина взята из данных снимка, а если эта вакансия ссылается на соседнюю, то соседняя ссылается на неё.",
  "related.company.none": "компания не указана",
  "related.count": "{n} {unit} в графе",
  "related.leaf": "{title} — {company}, {city}. Связь: {reason}.",
  "reason.company": "та же компания",
  "reason.cityRole": "тот же город и роль",
  "reason.roleExperience": "та же роль и опыт",
  "reason.role": "та же роль",

  // Мини-граф блока «Похожие»: центр — вакансия, кольцо — роль, город, компания.
  "graph.title": "Граф связей вакансии",
  "graph.hub.role": "роль: {name}",
  "graph.hub.city": "город: {name}",
  "graph.hub.company": "компания: {name}",
  "graph.hub.none": "не указана",
  "graph.summary":
    "Граф связей вакансии «{name}»: в центре сама вакансия, вокруг три хаба — роль, город и компания. Соседей в графе: {count} {unit}.",
  "graph.summary.reasons": "Связи объяснены: {reasons}.",
  "graph.summary.alone": "Соседей по этим связям в снимке нет: у вакансии остались только хабы.",

  // Другие источники (career.avito.com, career.habr.com): у них другая модель данных.
  "source.breadcrumb": "Другие источники",
  "source.meta.description":
    "Вакансия «{title}», {company}, {city}: {workplace}. Источник {source}, снято {date}.",
  "source.salary.none": "не публикуется",
  "source.back": "К другим источникам",
  "source.lead": "{city} · {workplace} · {source}",
  "source.open": "Открыть на {source}",
  "source.all": "Все вакансии источника",
  "source.card.noSalary": "вилку не публикует",

  "source.salary.title": "Вилка не названа",
  "source.salary.body":
    "Источник не отдаёт зарплату в собранной карточке — ни вилку, ни «от». Это состояние источника, а не ноль и не «неизвестно»: поэтому вакансия не участвует ни в медианах, ни в денежных полосах",
  "source.salary.board": "доски",
  "source.salary.tail": ", и здесь нет выведенной вилки.",

  "source.description.title": "Описание вакансии",
  "source.description.note":
    "Текст вакансии — работодатель, получен с {source} {date}. Оригинал:",
  "source.description.untranslated":
    "Текст работодателя — дословно, без перевода и пересказа: переписать объявление значило бы подменить его своим пересказом.",

  "source.unavailable.title": "Описание — у источника",
  "source.unavailable.body":
    "Источник не отдал текст объявления на момент съёмки, поэтому описания у нас нет. Перепечатать его «по смыслу» значило бы переписать объявление работодателя, поэтому страница держит только факты карточки: название, город, формат и дату съёмки. Обязанности и условия — по ссылке на оригинал.",
  "source.unavailable.experience":
    "Опыт и грейд источник тоже не указывает. Это не «без опыта»: поле просто не заполнено, и подставлять сюда значение из снимка hh было бы выдумкой.",
  "source.unavailable.open": "Открыть оригинал",

  "source.more": "Ещё {n} {unit} источника",
} as const;

// Ошибка типа = забытый или лишний английский ключ. Это и есть проверка.
const en: Record<keyof typeof ru, string> = {
  "meta.description":
    "{title} at {company}, {city}: {salary}. Experience: {experience}. hh.ru snapshot of {date}.",
  "meta.company.none": "company not specified",

  "salary.none": "no salary range",
  "salary.from": "from {value}",
  "salary.to": "to {value}",
  "salary.tax.net": " net",
  "salary.tax.gross": " gross",
  "salary.midApprox": "midpoint before tax ≈ {value}",

  "fact.company": "Company",
  "fact.city": "City",
  "fact.role": "Role",
  "fact.experience": "Experience",
  "fact.workplace": "Format",
  "fact.grade": "Grade from the title",
  "fact.salary": "Salary",
  "fact.published": "Posted",
  "fact.snapshot": "Snapshot",
  "fact.origin": "Source",
  "fact.collected": "Collected",

  "value.none": "not specified",
  "value.company.none": "Company not specified",
  "value.grade.none": "not derived",

  "action.backMap": "To the map",
  "action.openHh": "Open on hh",
  "action.showOnMap": "Show on the map",
  "action.save": "Save",
  "action.saved": "Saved",

  "market.aria": "Market median",
  "market.label": "Median {source}",
  "market.source.roleExperience": "by role and experience",
  "market.source.role": "by role",
  "market.source.experience": "by experience",
  "market.source.market": "across the market",
  "market.empty": "not enough ranges",
  "market.meta": "n\u00a0=\u00a0{n} · ranges in {withSalary} of {n}",

  "verdict.flat": "the range is at the market median",
  "verdict.above": "the range midpoint is {share}% above the median",
  "verdict.below": "the range midpoint is {share}% below the median",

  "tabs.label": "Job sections",
  "tab.description": "Description",
  "tab.contacts": "Contacts",
  "tab.related": "Similar",

  "description.title": "Job description (original, Russian)",
  "description.note":
    "The block below is the original, not a translation: the employer's ad verbatim plus the snapshot context generated in Russian — a retelling would no longer be the employer's posting.",
  "description.unavailable":
    "Description unavailable: the source did not return the posting text. Below is the snapshot context only.",

  "contacts.aria": "Employer contacts",
  "contacts.title": "Employer contacts",
  "contacts.note":
    "Public HR contacts of the company. Write to them about any of its jobs, not just this one.",
  "contacts.note.checked":
    "Public HR contacts of the company, checked {date}. Write to them about any of its jobs, not just this one.",
  "contacts.none":
    "Contacts for this company have not been collected yet. Collection covers employers with three or more jobs.",
  "contacts.none.searched":
    "The company has no public HR contact — we looked and found none. That is normal for small employers: applying through hh still works.",
  "contacts.none.searchedOn":
    "The company has no public HR contact — we looked on {date} and found none. That is normal for small employers: applying through hh still works.",
  "contacts.evidence": "source",

  "contact.telegram": "Telegram",
  "contact.linkedin": "LinkedIn",
  "contact.careers": "Careers site",
  "contact.email": "Email",
  "contact.other": "Other",

  "related.title": "Similar jobs",
  "related.note":
    "The link is explained and two-way: the reason comes from the snapshot itself, and if this job links to a neighbour, that neighbour links back to it.",
  "related.company.none": "company not specified",
  "related.count": "{n} {unit} in the graph",
  "related.leaf": "{title} — {company}, {city}. Link: {reason}.",
  "reason.company": "same company",
  "reason.cityRole": "same city and role",
  "reason.roleExperience": "same role and experience",
  "reason.role": "same role",

  "graph.title": "Job link graph",
  "graph.hub.role": "role: {name}",
  "graph.hub.city": "city: {name}",
  "graph.hub.company": "company: {name}",
  "graph.hub.none": "not specified",
  "graph.summary":
    "Link graph of the job “{name}”: the job sits in the centre, three hubs around it — role, city and company. Neighbours in the graph: {count} {unit}.",
  "graph.summary.reasons": "Links explained: {reasons}.",
  "graph.summary.alone": "The snapshot has no neighbours by these links: only the hubs remain.",

  "source.breadcrumb": "Other sources",
  "source.meta.description":
    "{title} at {company}, {city}: {workplace}. Source {source}, collected {date}.",
  "source.salary.none": "not published",
  "source.back": "To other sources",
  "source.lead": "{city} · {workplace} · {source}",
  "source.open": "Open on {source}",
  "source.all": "All jobs from this source",
  "source.card.noSalary": "does not publish a range",

  "source.salary.title": "No salary range",
  "source.salary.body":
    "The source does not hand over a salary in the collected card — neither a range nor a “from”. That is a state of the source, not zero and not “unknown”: the job therefore enters neither the medians nor the money bands of the",
  "source.salary.board": "job board",
  "source.salary.tail": ", and no range is derived here.",

  "source.description.title": "Job description (original, Russian)",
  "source.description.note":
    "The posting text is the employer's, collected from {source} on {date}. Original:",
  "source.description.untranslated":
    "The employer's text is shown verbatim and is not translated: rewriting an ad would replace it with our own retelling.",

  "source.unavailable.title": "Description — at the source",
  "source.unavailable.body":
    "The source did not hand over the posting text at collection time, so we have no description. Retyping it “in spirit” would mean rewriting the employer's ad, so the page keeps the facts of the card only: title, city, format and collection date. Responsibilities and terms are behind the link to the original.",
  "source.unavailable.experience":
    "The source does not state experience or grade either. That is not “no experience”: the field is simply empty, and filling it from the hh snapshot would be invention.",
  "source.unavailable.open": "Open the original",

  "source.more": "{n} more {unit} from this source",
};

export const detail = { ru, en };
