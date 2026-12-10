/**
 * Выпадающий список под поиском: что показать и какая строка активна.
 *
 * Здесь только счёт и выбор строки — DOM живёт в `map.ts`. Причина простая:
 * «сколько показать» и «куда уходит стрелка» — правила, которые ломаются тихо
 * (список из двадцати строк уже не выбрать глазами, а `↓` с последней строки
 * без зацикливания выглядит как сломанная клавиатура), и проверить их проще
 * тестом, чем скриншотом.
 */

/** Восемь — «выбрать из найденного», а не второй список: остальное в панели. */
export const SUGGEST_LIMIT = 8;

export type Slice<T> = {
  shown: readonly T[];
  /** Сколько совпадений не поместилось — из этого числа получается подвал. */
  more: number;
};

export function suggestions<T>(items: readonly T[], limit: number = SUGGEST_LIMIT): Slice<T> {
  const size = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : SUGGEST_LIMIT;
  const shown = items.slice(0, size);
  return { shown, more: items.length - shown.length };
}

/**
 * Активная строка после нажатия стрелки. `-1` — «ничего не выбрано»: первая
 * `↓` встаёт на первую строку, первая `↑` — на последнюю. Список зациклен.
 */
export function nextIndex(active: number, delta: number, count: number): number {
  if (count <= 0) return -1;
  if (!Number.isFinite(delta) || delta === 0) return active < 0 ? -1 : Math.min(active, count - 1);
  if (active < 0) return delta > 0 ? 0 : count - 1;
  const shift = Math.trunc(delta) % count;
  return ((active + shift) % count + count) % count;
}

/** `id` строки списка: по нему `aria-activedescendant` связывает поле и строку. */
export function optionId(base: string, index: number): string {
  return `${base}-${index}`;
}
