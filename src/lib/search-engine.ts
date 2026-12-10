/**
 * Обёртка над wasm-движком поиска (`rust/search-rs`).
 *
 * Движок держит подготовленный индекс у себя: на keystroke уходит строка запроса
 * и маска допустимых строк, обратно — порядок и то, что сказать о запросе.
 * Порядок тот же, что у `rank` из `./search`; это доказано записанными кейсами
 * (`rust-anything diff`) и тестом `tests/search-engine.test.ts`.
 *
 * Если wasm не загрузился, отдаём `null`, и `map.ts` считает поиск на `rank`:
 * упавшая сборка не должна гасить поиск на карте.
 */
import init, { SearchEngine } from "../../rust/search-rs/pkg-web/search_rs.js";
import wasmUrl from "../../rust/search-rs/pkg-web/search_rs_bg.wasm?url";
import type { Engine, EngineResult, EngineRow } from "./search-order";

export { orderOf } from "./search-order";
export type { Engine, EngineResult, EngineRow } from "./search-order";

let loading: Promise<Engine | null> | null = null;

/**
 * Загружает модуль один раз на страницу. Повторный вызов возвращает тот же
 * промис: два инстанса wasm на карте не нужны.
 */
export function loadSearchEngine(rows: EngineRow[]): Promise<Engine | null> {
  if (loading) return loading;
  loading = (async () => {
    if (typeof WebAssembly === "undefined") return null;
    try {
      await init({ module_or_path: wasmUrl });
      const engine = new SearchEngine(JSON.stringify(rows));
      return {
        run(query: string, allowed?: Uint8Array) {
          const parsed = JSON.parse(engine.run(query, allowed)) as EngineResult;
          return parsed;
        },
      };
    } catch (error) {
      // Причина видна в консоли: молчание тут означало бы «поиск просто
      // медленнее», а не «wasm не поднялся».
      console.warn("search: wasm-движок недоступен, считаем на JS", error);
      return null;
    }
  })();
  return loading;
}
