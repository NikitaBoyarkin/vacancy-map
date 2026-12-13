/**
 * Словарь: формы существительных при числе.
 *
 * Один набор на весь сайт. Раньше `"вакансия", "вакансии", "вакансий"` стояло
 * в 23 местах отдельными литералами, и «5 городов» рядом с «5 вакансий» —
 * вопрос времени. Английскому нужны те же три ключа, даже когда формы
 * совпадают: отсутствие ключа должно падать, а не подставляться.
 *
 * Ключ — `unit.<слово>.<форма>`; `plural(lang, n, units, "unit.vacancies")`.
 */

const ru = {
  "unit.vacancies.one": "вакансия",
  "unit.vacancies.few": "вакансии",
  "unit.vacancies.many": "вакансий",

  "unit.cities.one": "город",
  "unit.cities.few": "города",
  "unit.cities.many": "городов",

  "unit.companies.one": "компания",
  "unit.companies.few": "компании",
  "unit.companies.many": "компаний",

  "unit.roles.one": "роль",
  "unit.roles.few": "роли",
  "unit.roles.many": "ролей",

  "unit.employers.one": "работодатель",
  "unit.employers.few": "работодателя",
  "unit.employers.many": "работодателей",

  "unit.salaryRanges.one": "вилка",
  "unit.salaryRanges.few": "вилки",
  "unit.salaryRanges.many": "вилок",

  "unit.rubleRanges.one": "рублёвая вилка",
  "unit.rubleRanges.few": "рублёвые вилки",
  "unit.rubleRanges.many": "рублёвых вилок",

  "unit.closedVacancies.one": "закрытая вакансия",
  "unit.closedVacancies.few": "закрытые вакансии",
  "unit.closedVacancies.many": "закрытых вакансий",

  "unit.skills.one": "навык",
  "unit.skills.few": "навыка",
  "unit.skills.many": "навыков",

  "unit.postings.one": "объявление",
  "unit.postings.few": "объявления",
  "unit.postings.many": "объявлений",

  "unit.days.one": "день",
  "unit.days.few": "дня",
  "unit.days.many": "дней",
} as const;

const en: Record<keyof typeof ru, string> = {
  "unit.vacancies.one": "job",
  "unit.vacancies.few": "jobs",
  "unit.vacancies.many": "jobs",

  "unit.cities.one": "city",
  "unit.cities.few": "cities",
  "unit.cities.many": "cities",

  "unit.companies.one": "company",
  "unit.companies.few": "companies",
  "unit.companies.many": "companies",

  "unit.roles.one": "role",
  "unit.roles.few": "roles",
  "unit.roles.many": "roles",

  "unit.employers.one": "employer",
  "unit.employers.few": "employers",
  "unit.employers.many": "employers",

  "unit.salaryRanges.one": "salary range",
  "unit.salaryRanges.few": "salary ranges",
  "unit.salaryRanges.many": "salary ranges",

  "unit.rubleRanges.one": "ruble range",
  "unit.rubleRanges.few": "ruble ranges",
  "unit.rubleRanges.many": "ruble ranges",

  "unit.closedVacancies.one": "closed job",
  "unit.closedVacancies.few": "closed jobs",
  "unit.closedVacancies.many": "closed jobs",

  "unit.skills.one": "skill",
  "unit.skills.few": "skills",
  "unit.skills.many": "skills",

  "unit.postings.one": "posting",
  "unit.postings.few": "postings",
  "unit.postings.many": "postings",

  "unit.days.one": "day",
  "unit.days.few": "days",
  "unit.days.many": "days",
};

export const units = { ru, en };
