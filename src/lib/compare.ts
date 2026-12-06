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

const numberFormat = new Intl.NumberFormat("ru-RU");

export function formatMoney(value: number | null): string {
  return value == null ? "—" : `${numberFormat.format(Math.round(value))}\u00a0₽`;
}

/** Вилка в том же виде, что в карточке вакансии: «от … до …», иначе медиана. */
export function salarySpan(row: Pick<CompareRow, "from" | "to" | "mid">): string {
  if (row.from && row.to) {
    return `${numberFormat.format(row.from)} – ${numberFormat.format(row.to)}\u00a0₽`;
  }
  if (row.from) return `от ${numberFormat.format(row.from)}\u00a0₽`;
  if (row.to) return `до ${numberFormat.format(row.to)}\u00a0₽`;
  return formatMoney(row.mid);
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
): CompareLine[] {
  const line = (
    label: string,
    cell: (row: CompareRow) => CompareCell,
  ): CompareLine => ({ label, cells: rows.map(cell) });

  return [
    line("Компания", (row) => ({ text: row.company || "—" })),
    line("Город", (row) => ({ text: row.city })),
    line("Формат", (row) => ({ text: row.workplace })),
    line("Роль", (row) => ({ text: row.role })),
    line("Опыт", (row) => ({ text: row.experience })),
    line("Вилка", (row) => ({ text: salarySpan(row) })),
    line("Середина вилки", (row) => ({ text: formatMoney(row.mid) })),
    line("Перцентиль в роли и опыте", (row) => {
      const value = percentile(row.mid, cohorts.get(cohortKey(row.role, row.experience)));
      return value == null
        ? { text: "мало данных" }
        : { text: `${value}-й`, tone: percentileTone(value) };
    }),
    line("Опубликована", (row) => ({ text: row.published || "—" })),
    line("Объявление", (row) => ({ text: "hh.ru", href: row.url })),
  ];
}

export function csvEscape(value: string): string {
  return /[",\n\r;]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** CSV для Excel и Google Sheets: метрика в первом столбце, вакансии — в шапке. */
export function toCsv(rows: readonly CompareRow[], lines: readonly CompareLine[]): string {
  const header = ["Метрика", ...rows.map((row) => row.name)];
  const body = lines.map((lineItem) => [
    lineItem.label,
    ...lineItem.cells.map((cell) => cell.text),
  ]);
  return [header, ...body]
    .map((cells) => cells.map(csvEscape).join(","))
    .join("\n");
}
