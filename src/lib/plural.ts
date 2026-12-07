/**
 * Русские формы слова при числе — общий модуль склонений.
 *
 * Числа стоят в подписях колонок и карточек, поэтому форма слова нужна и
 * доске работодателей (`company-board.ts`), и доске вакансий
 * (`vacancy-board.ts`). Модуль чистый: `site.ts` с тем же `plural` читает
 * `node:fs` и в браузерный скрипт попасть не может, а доске склонения нужны
 * уже там — при пересборке колонок.
 */

/** 1 вакансия, 2 вакансии, 5 вакансий, 11 вакансий, 21 вакансия. */
export function plural(count: number, one: string, few: string, many: string): string {
  const mod100 = Math.abs(count) % 100;
  const mod10 = Math.abs(count) % 10;
  if (mod100 >= 11 && mod100 <= 14) return many;
  if (mod10 === 1) return one;
  if (mod10 >= 2 && mod10 <= 4) return few;
  return many;
}

export function companiesWord(count: number): string {
  return plural(count, "компания", "компании", "компаний");
}

export function vacanciesWord(count: number): string {
  return plural(count, "вакансия", "вакансии", "вакансий");
}
