/**
 * Отложенные вакансии: один формат на карту, страницу вакансии и шапку.
 *
 * В `localStorage` лежит массив числовых id вакансий hh — тот же ключ и тот же
 * формат, что у шортлиста карты (`vacancy-map.saved.v1`). Поэтому «Отложить» на
 * странице вакансии и звёздочка на карте — не два списка, а один: сравнение на
 * карте видит вакансии, отложенные со страницы, и наоборот.
 *
 * Модуль чистый: DOM и `localStorage` живут в `src/scripts/saved.ts`, здесь
 * только разбор, сериализация и переключение — их проверяет bun-тест.
 */

export const SAVED_KEY = "vacancy-map.saved.v1";
export const SAVED_EVENT = "vacancy-map:saved-change";

/** Строка из localStorage → уникальные числовые id; мусор отбрасывается. */
export function parseSaved(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<number>();
    for (const value of parsed) {
      if (typeof value === "number" && Number.isFinite(value)) seen.add(value);
    }
    return [...seen];
  } catch {
    return [];
  }
}

export function serializeSaved(ids: Iterable<number>): string {
  return JSON.stringify([...new Set(ids)]);
}

export function hasSaved(ids: readonly number[], id: number): boolean {
  return ids.includes(id);
}

/** Оставляет только id, существующие в текущем снимке: снимок сменился —
 *  отложенная вакансия могла исчезнуть из выдачи, и счётчик не должен её считать. */
export function filterSaved(ids: readonly number[], valid: ReadonlySet<number>): number[] {
  return ids.filter((id) => valid.has(id));
}

/** Добавляет id в конец или убирает его; исходный порядок остальных сохраняется. */
export function toggleSaved(ids: readonly number[], id: number): number[] {
  return hasSaved(ids, id) ? ids.filter((item) => item !== id) : [...ids, id];
}
