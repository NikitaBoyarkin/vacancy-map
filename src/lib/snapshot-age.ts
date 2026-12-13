/**
 * Возраст снимка — чистая функция, чтобы её можно было проверить тестом.
 *
 * Дата снимка (`stats.generated`) — календарный день, а не момент времени.
 * Поэтому считаем разницу в днях по локальным полуночам: `Date.parse`
 * на границе дня и переходе на летнее время даёт ±1 день, а «снимок вчерашний»
 * против «снимок двухдневный» — это как раз порог, который красит подпись.
 */

export const STALE_AFTER_DAYS = 2;
const DAY_MS = 86_400_000;

/** Локальная полночь в UTC-числе: сравниваем календарные дни, а не часы. */
function dayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

/** `2026-12-13` → номер дня; `null`, если дата не разобралась. */
export function snapshotDay(iso: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || "").trim());
  if (!match) return null;
  const [, year, month, day] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(day));
}

/**
 * Сколько дней прошло от снимка до `today`; `null` — дата битая.
 * Отрицательное значение (снимок из будущего) возвращается как есть:
 * вызывающий решает, показывать ли такую подпись.
 */
export function ageInDays(iso: string, today: Date): number | null {
  const taken = snapshotDay(iso);
  if (taken === null) return null;
  return Math.round((dayNumber(today) - taken) / DAY_MS);
}
