/**
 * Форма ответа движка и построение маски. Отдельным модулем, а не в
 * `search-engine.ts`: тот тянет wasm-модуль браузера, а маска нужна и там, где
 * wasm нет (замеры, серверные проверки, `tests/eda-query.test.ts`).
 */

/** Строка индекса: заголовок, компания, город и подписи интерфейса. */
export type EngineRow = [title: string, company: string, city: string, tags: string[]];

export type EngineResult = {
  /** Индексы строк в исходном порядке — их и показывает страница. */
  order: number[];
  tokens: string[];
  corrected?: string;
};

export type Engine = {
  run(query: string, allowed?: Uint8Array): EngineResult;
};

/**
 * Маска по предикату и запрос: порядок индексов строк в исходном порядке.
 * Одна и та же форма и у карты (фильтр по чипам), и у `/eda/`.
 */
export function orderOf(
  engine: Engine,
  size: number,
  keep: (index: number) => boolean,
  query: string,
): EngineResult {
  const mask = new Uint8Array(size);
  for (let index = 0; index < size; index += 1) {
    if (keep(index)) mask[index] = 1;
  }
  return engine.run(query, mask);
}
