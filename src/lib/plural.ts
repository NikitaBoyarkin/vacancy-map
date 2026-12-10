/**
 * Форма слова при числе — общий модуль для браузерных досок.
 *
 * Правила склонения теперь живут в `src/i18n/t.ts` и общие для обоих языков:
 * модуль существовал, чтобы доска вакансий и доска компаний не завели третью
 * копию правила. Теперь он просто называет ключи словаря.
 *
 * Модуль остаётся браузерным: `site.ts` с тем же смыслом читает `node:fs` и в
 * клиентский бандл попасть не может, а доскам склонения нужны уже там — при
 * пересборке колонок.
 */

import type { Lang } from "../i18n/lang";
import { plural } from "../i18n/t";
import { units } from "../i18n/dict/units";

/** 1 компания, 2 компании, 5 компаний / 1 company, 2 companies. */
export function companiesWord(lang: Lang, count: number): string {
  return plural(lang, count, units, "unit.companies");
}

/** 1 вакансия, 2 вакансии, 729 вакансий / 1 job, 2 jobs. */
export function vacanciesWord(lang: Lang, count: number): string {
  return plural(lang, count, units, "unit.vacancies");
}
