/**
 * Запрос на `/eda/` считается двумя путями: `rank` (сборка страницы, фолбэк) и
 * wasm-движок (браузер). Оба обязаны вернуть одни и те же строки в одном
 * порядке — включая маску от чипов, города и вилки, которая сужает набор.
 */
import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import {
  EMPTY_FILTERS,
  applyFilters,
  parseRows,
  type EdaRow,
  type FilterLabels,
  type Ranker,
  type RawPayload,
} from "../src/lib/eda-model";
import { orderOf } from "../src/lib/search-order";

const payload: RawPayload = JSON.parse(readFileSync("public/assets/vacancies.json", "utf8"));
const rows = parseRows(payload);
const labels: FilterLabels = { roles: payload.roles, experience: payload.experience };

const require = createRequire(import.meta.url);
const { SearchEngine } = require("../rust/search-rs/pkg/search_rs.js") as {
  SearchEngine: new (rowsJson: string) => {
    run(query: string, allowed?: Uint8Array): string;
  };
};

const engine = new SearchEngine(
  JSON.stringify(
    rows.map((row) => [
      row.name,
      row.company,
      row.city,
      [labels.roles?.[row.role] ?? "", labels.experience?.[row.exp] ?? "", row.format],
    ]),
  ),
);

/** Та же обёртка, что `loadSearchEngine` отдаёт браузеру: `run` → объект. */
const adapter = {
  run: (query: string, allowed?: Uint8Array) =>
    JSON.parse(engine.run(query, allowed)) as { order: number[]; tokens: string[] },
};

/** Ровно тот ранкер, который `src/scripts/eda.ts` кладёт в `buildView`. */
const wasmRanker: Ranker = (allRows, keep, query) =>
  orderOf(adapter, allRows.length, (index) => keep(allRows[index], index), query).order.map(
    (index) => allRows[index],
  );

const FILTERS = [
  { ...EMPTY_FILTERS },
  { ...EMPTY_FILTERS, roles: [0, 1] },
  { ...EMPTY_FILTERS, formats: ["удалённо"] },
  { ...EMPTY_FILTERS, city: "Москва" },
  { ...EMPTY_FILTERS, exp: [1, 2] },
  { ...EMPTY_FILTERS, salaryOnly: true, min: 120_000 },
];

const QUERIES = [
  "",
  "аналитик",
  "аналитик данных",
  "продакт",
  "спб",
  "москва",
  "senior",
  "удаленка",
  "эксель",
  "аналтик",
  "fyfkbnbr",
  "дата-инженер",
  "3-6",
  "мл",
  "lead",
  "битрикс",
  "  Москва  ",
];

const ids = (list: readonly EdaRow[]) => list.map((row) => row.id);

describe("запрос /eda/ через движок", () => {
  test("тот же порядок, что у ранкера по умолчанию, на всех сочетаниях фильтров", () => {
    for (const filters of FILTERS) {
      for (const query of QUERIES) {
        const state = { ...filters, query };
        const expected = ids(applyFilters(rows, state, labels));
        const actual = ids(applyFilters(rows, state, labels, wasmRanker));
        expect(actual, `${JSON.stringify({ query, filters })}`).toEqual(expected);
      }
    }
  });

  test("маска не выпускает строки, отсечённые чипами", () => {
    const state = { ...EMPTY_FILTERS, city: "Санкт-Петербург", query: "аналитик" };
    const found = applyFilters(rows, state, labels, wasmRanker);
    expect(found.length).toBeGreaterThan(0);
    expect(found.every((row) => row.city === "Санкт-Петербург")).toBe(true);
  });

  test("пустой запрос не ходит в движок вовсе", () => {
    // Сужение без запроса — фильтр по полям, порядок строк исходный.
    const state = { ...EMPTY_FILTERS, roles: [1] };
    const expected = rows.filter((row) => row.role === 1).map((row) => row.id);
    expect(ids(applyFilters(rows, state, labels, wasmRanker))).toEqual(expected);
  });
});
