/**
 * Замер того, что реально будет в браузере: JS `rank` против wasm-движка,
 * который держит индекс у себя. `rust-anything bench` мерит вызовы с JSON-входом
 * (по одному мегабайту на запрос) — это не тот путь, которым ходит `map.ts`.
 *
 *   node rust/bench/engine-bench.ts
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { prepare, rank } from "../../src/lib/search.ts";

const require = createRequire(import.meta.url);
const { SearchEngine } = require("./../search-rs/pkg/search_rs.js") as {
  SearchEngine: new (rowsJson: string) => {
    run(query: string, allowed?: Uint8Array): string;
    size(): number;
  };
};

type Snapshot = {
  cities: string[][];
  roles: string[];
  experience: string[];
  grades: string[];
  vacancies: (string | number)[][];
};

const snapshot: Snapshot = JSON.parse(
  readFileSync(new URL("../../public/assets/vacancies.json", import.meta.url), "utf8"),
);

/** Ровно те поля, что уходят в `prepare` из `map.ts`. */
const rows = snapshot.vacancies.map((row) => ({
  id: row[0] as number,
  title: row[1] as string,
  company: row[5] as string,
  city: snapshot.cities[row[2] as number][0],
  tags: [
    snapshot.roles[row[13] as number],
    snapshot.experience[row[14] as number],
    row[10] as string,
    (row[9] as number) >= 0 ? snapshot.grades[row[9] as number] : "",
  ].filter(Boolean),
}));

const QUERIES = [
  "а",
  "ан",
  "ана",
  "аналит",
  "аналитик",
  "аналитик данных",
  "продуктовый аналитик",
  "senior",
  "sen",
  "удаленка",
  "udalenka",
  "fyfkbnbr",
  "дата инженер",
  "дата-инженер",
  "3-6",
  "мидл",
  "продакт",
  "спб",
  "python",
  "питон",
  "sql",
  "bi",
  "lead",
  "тимлид",
  "директор по аналитике",
  "мл",
  "ml",
  "аналитк",
  "аналтик данных",
  "мсk",
  "москва",
  "офис",
  "гибрид",
  "стажер",
  "1c",
  "эксель",
  "дашборд",
  "ab тест",
  "a/b",
  "когорты",
];

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

// --- JS: индекс один раз, затем те же запросы ------------------------------
const prepareStart = performance.now();
const index = rows.map((row) => prepare({ id: row.id }, row));
const prepareJs = performance.now() - prepareStart;

const jsTimes: number[] = [];
for (let round = 0; round < 5; round++) {
  for (const query of QUERIES) {
    const start = performance.now();
    rank(index, query);
    jsTimes.push(performance.now() - start);
  }
}

// --- wasm: индекс один раз, маска и запрос на keystroke ---------------------
const engineStart = performance.now();
const engine = new SearchEngine(JSON.stringify(rows.map((row) => [row.title, row.company, row.city, row.tags])));
const prepareRust = performance.now() - engineStart;
const mask = new Uint8Array(rows.length).fill(1);

const wasmTimes: number[] = [];
let mismatches = 0;
for (let round = 0; round < 5; round++) {
  for (const query of QUERIES) {
    const start = performance.now();
    const result = JSON.parse(engine.run(query, mask)) as { order: number[]; tokens: string[] };
    wasmTimes.push(performance.now() - start);
    if (round === 0) {
      const expected = rank(index, query).items.map((item) => item.id);
      const actual = result.order.map((place) => rows[place].id);
      if (expected.join(",") !== actual.join(",")) {
        mismatches += 1;
        console.log(`  mismatch on ${JSON.stringify(query)}`);
      }
    }
  }
}

const jsP95 = [...jsTimes].sort((a, b) => a - b)[Math.floor(jsTimes.length * 0.95)];
const wasmP95 = [...wasmTimes].sort((a, b) => a - b)[Math.floor(wasmTimes.length * 0.95)];

console.log(`index build: JS ${prepareJs.toFixed(1)} ms | wasm ${prepareRust.toFixed(1)} ms`);
console.log(`rank per query: JS ${median(jsTimes).toFixed(2)} ms (p95 ${jsP95.toFixed(2)})`);
console.log(`engine per query: wasm ${median(wasmTimes).toFixed(2)} ms (p95 ${wasmP95.toFixed(2)})`);
console.log(`speedup: ${(median(jsTimes) / median(wasmTimes)).toFixed(2)}x median, ${(jsP95 / wasmP95).toFixed(2)}x p95`);
console.log(`order mismatches: ${mismatches} of ${QUERIES.length}`);
