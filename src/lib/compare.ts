/**
 * Сравнение отложенных вакансий: чистые функции без DOM и сети.
 *
 * Таблица сравнения — это не второй каталог, а ответ на вопрос «эта вилка
 * выше или ниже рынка для моей роли и опыта». Поэтому рядом с абсолютной
 * медианой стоит перцентиль внутри когорты: 220 000 ₽ для senior — это
 * середина, а для junior — верх рынка.
 *
 * Порог когорты (`MIN_COHORT`) совпадает с порогом городов на карте: меньше
 * пяти вилок — шум, перцентиль на нём ничего не значит.
 */

import { mapClient } from "../i18n/dict/mapClient";
import { fmtMoney, fmtNumber } from "../i18n/format";
import type { Lang } from "../i18n/lang";
import { binder } from "../i18n/t";
import { cityLabel, experienceLabel, roleLabel, workplaceLabel } from "../i18n/vocabulary";

export type CompareRow = {
  id: number;
  name: string;
  company: string;
  city: string;
  role: string;
  experience: string;
  workplace: string;
  from: number | null;
  to: number | null;
  mid: number | null;
  published: string;
  url: string;
};

export type Tone = "good" | "bad" | "neutral";

export type CompareCell = { text: string; tone?: Tone; href?: string };

export type CompareLine = { label: string; cells: CompareCell[] };

export const MIN_COMPARE = 2;
export const MAX_COMPARE = 4;
export const MIN_COHORT = 5;

export function formatMoney(value: number | null, lang: Lang = "ru"): string {
  return value == null ? "—" : fmtMoney(lang, value);
}

/** Вилка в том же виде, что в карточке вакансии: «от … до …», иначе медиана. */
export function salarySpan(
  row: Pick<CompareRow, "from" | "to" | "mid">,
  lang: Lang = "ru",
): string {
  const t = binder(lang, mapClient);
  if (row.from && row.to) {
    return t("compare.span.range", { from: fmtNumber(lang, row.from), to: fmtNumber(lang, row.to) });
  }
  if (row.from) return t("compare.span.from", { value: fmtNumber(lang, row.from) });
  if (row.to) return t("compare.span.to", { value: fmtNumber(lang, row.to) });
  return formatMoney(row.mid, lang);
}

export function cohortKey(role: string, experience: string): string {
  return `${role}::${experience}`;
}

/** Медианы по когортам «роль + опыт», только строки с вилкой. */
export function buildCohorts(rows: readonly CompareRow[]): Map<string, number[]> {
  const cohorts = new Map<string, number[]>();
  for (const row of rows) {
    if (row.mid == null || row.mid <= 0) continue;
    const key = cohortKey(row.role, row.experience);
    const bucket = cohorts.get(key);
    if (bucket) bucket.push(row.mid);
    else cohorts.set(key, [row.mid]);
  }
  for (const bucket of cohorts.values()) bucket.sort((a, b) => a - b);
  return cohorts;
}

/**
 * Доля когорты, которая платит меньше этой вилки, в процентах. `null`, когда
 * когорта меньше `MIN_COHORT` или вилки нет: перцентиль на двух точках врёт.
 */
export function percentile(
  value: number | null,
  cohort: readonly number[] | undefined,
): number | null {
  if (value == null || !cohort || cohort.length < MIN_COHORT) return null;
  let below = 0;
  let equal = 0;
  for (const item of cohort) {
    if (item < value) below += 1;
    else if (item === value) equal += 1;
  }
  return Math.round(((below + equal / 2) / cohort.length) * 100);
}

export function percentileTone(value: number | null): Tone {
  if (value == null) return "neutral";
  if (value >= 75) return "good";
  if (value <= 25) return "bad";
  return "neutral";
}

/**
 * Строки таблицы: первая ячейка — подпись метрики, дальше по одной на
 * вакансию в порядке `rows`. Порядок столбцов задаёт вызывающий — функция
 * его не сортирует, иначе сравниваемые вакансии прыгали бы по местам.
 */
export function compareTable(
  rows: readonly CompareRow[],
  cohorts: Map<string, number[]>,
  lang: Lang = "ru",
): CompareLine[] {
  const t = binder(lang, mapClient);
  const line = (
    label: string,
    cell: (row: CompareRow) => CompareCell,
  ): CompareLine => ({ label, cells: rows.map(cell) });

  return [
    line(t("compare.row.company"), (row) => ({ text: row.company || "—" })),
    line(t("compare.row.city"), (row) => ({ text: cityLabel(lang, row.city) })),
    line(t("compare.row.workplace"), (row) => ({ text: workplaceLabel(lang, row.workplace) })),
    line(t("compare.row.role"), (row) => ({ text: roleLabel(lang, row.role) })),
    line(t("compare.row.experience"), (row) => ({ text: experienceLabel(lang, row.experience) })),
    line(t("compare.row.salary"), (row) => ({ text: salarySpan(row, lang) })),
    line(t("compare.row.mid"), (row) => ({ text: formatMoney(row.mid, lang) })),
    line(t("compare.row.percentile"), (row) => {
      const value = percentile(row.mid, cohorts.get(cohortKey(row.role, row.experience)));
      return value == null
        ? { text: t("compare.percentile.low") }
        : { text: t(ordinalKey(value), { value }), tone: percentileTone(value) };
    }),
    line(t("compare.row.published"), (row) => ({ text: row.published || "—" })),
    line(t("compare.row.posting"), (row) => ({ text: "hh.ru", href: row.url })),
  ];
}

/** Ключ порядкового числительного: «42-й» / «42nd». Английский различает 1st/2nd/3rd. */
function ordinalKey(
  n: number,
): "compare.percentile.st" | "compare.percentile.nd" | "compare.percentile.rd" | "compare.percentile.th" {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return "compare.percentile.th";
  if (n % 10 === 1) return "compare.percentile.st";
  if (n % 10 === 2) return "compare.percentile.nd";
  if (n % 10 === 3) return "compare.percentile.rd";
  return "compare.percentile.th";
}

export function csvEscape(value: string): string {
  return /[",\n\r;]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** CSV для Excel и Google Sheets: метрика в первом столбце, вакансии — в шапке. */
export function toCsv(
  rows: readonly CompareRow[],
  lines: readonly CompareLine[],
  lang: Lang = "ru",
): string {
  const header = [binder(lang, mapClient)("compare.metric"), ...rows.map((row) => row.name)];
  const body = lines.map((lineItem) => [
    lineItem.label,
    ...lineItem.cells.map((cell) => cell.text),
  ]);
  return [header, ...body]
    .map((cells) => cells.map(csvEscape).join(","))
    .join("\n");
}
