/**
 * Оговорки диалога «Срезы рынка» — чистые функции без DOM.
 *
 * EDA 13.12 показал, что медиана роли «BI и веб» и медиана опыта «6+ лет»
 * держатся на одном работодателе, а вторая ещё и упирается в потолок шкалы.
 * `dynamics.json` приносит те же факты, что и `/eda/`; здесь они превращаются
 * в подпись столбика и примечание под графиком. Данные не переводим и не
 * округляем заново: только форматируем то, что посчитал `data/slice_stats.py`.
 */

export type SliceCaveat = {
  label: string;
  forks: number;
  top: string;
  topForks: number;
  share: number;
  median: number | null;
  withoutForks: number;
  medianWithout: number | null;
  warning: boolean;
  material?: boolean;
  lowerBound?: boolean;
};

export type SliceCaveats = {
  role?: SliceCaveat[];
  exp?: SliceCaveat[];
};

export type SliceT = (key: string, vars?: Record<string, string | number>) => string;

/** Оговорка среза по его подписи: у ролей и у уровня опыта она одна на строку. */
export function caveatFor(rows: SliceCaveat[] | undefined, label: string): SliceCaveat | undefined {
  return rows?.find((row) => row.label === label);
}

/**
 * Подпись столбика: сумма, число вилок и—при необходимости—доля работодателя.
 * У медианы-потолка подпись меняется на «от»: иначе 450 000 ₽ читается как ставка,
 * хотя больше этой суммы в срезе просто нет объявлений.
 */
export function sliceValue(
  median: number | null | undefined,
  forks: number | undefined,
  caveat: SliceCaveat | undefined,
  money: (value: number) => string,
  t: SliceT,
): string {
  if (!median) return t("chart.noSalaries");
  const value = caveat?.lowerBound ? t("slices.from", { value: money(median) }) : money(median);
  const count = forks ? ` <small>${t("slices.forks", { n: forks })}</small>` : "";
  const warn = caveat?.warning
    ? ` <small class="bar-warn">${t("slices.topShare", { share: caveat.share })}</small>`
    : "";
  return value + count + warn;
}

/**
 * Примечания под графиком. Концентрация и потолок идут первыми, базовая
 * оговорка о выборке — последней, чтобы читатель сначала увидел конкретику.
 */
export function sliceNotes(
  caveats: SliceCaveat[] | undefined,
  kind: "role" | "exp",
  money: (value: number) => string,
  t: SliceT,
): { text: string; warn: boolean }[] {
  const notes = (caveats ?? [])
    .filter((row) => (kind === "role" ? row.warning : row.warning || row.lowerBound))
    .map((row) => {
      if (row.lowerBound) {
        return {
          text: t("slices.ceiling", {
            label: row.label,
            value: money(row.median ?? 0),
          }),
          warn: true,
        };
      }
      return {
        text: t("slices.concentrated", {
          label: row.label,
          topForks: row.topForks,
          forks: row.forks,
          top: row.top,
          share: row.share,
          value: row.median == null ? t("median.none") : money(row.median),
          without: row.medianWithout == null ? t("median.none") : money(row.medianWithout),
        }),
        warn: true,
      };
    });
  notes.push({ text: t("slices.baseNote"), warn: false });
  return notes;
}
