/**
 * Замер по одному запросу: сколько стоит `rank` на снимке, включая худшие
 * случаи (опечатки, транслит, раскладка), а не только средний.
 *
 *   node rust/bench/search-timings.ts
 */
import { readFileSync } from "node:fs";
import { prepare, rank } from "../../src/lib/search.ts";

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

const t0 = performance.now();
const index = snapshot.vacancies.map((row) => {
  const point = {
    id: row[0] as number,
    name: row[1] as string,
    city: row[2] as number,
    company: row[5] as string,
    grade: row[9] as number,
    role: row[13] as number,
    exp: row[14] as number,
    workplace: row[10] as string,
  };
  return prepare(point, {
    title: point.name,
    company: point.company,
    city: snapshot.cities[point.city][0],
    tags: [
      snapshot.roles[point.role],
      snapshot.experience[point.exp],
      point.workplace,
      point.grade >= 0 ? snapshot.grades[point.grade] : "",
    ].filter(Boolean),
  });
});
const prepareMs = performance.now() - t0;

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

// Прогрев: первый вызов включает JIT, его время в отчёт не идёт.
for (let i = 0; i < 3; i++) for (const q of QUERIES) rank(index, q);

const rows: Array<[string, number, number]> = [];
for (const query of QUERIES) {
  const repeats = 20;
  const start = performance.now();
  let hits = 0;
  for (let i = 0; i < repeats; i++) hits = rank(index, query).items.length;
  rows.push([query, (performance.now() - start) / repeats, hits]);
}

rows.sort((a, b) => b[1] - a[1]);
const total = rows.reduce((sum, row) => sum + row[1], 0);
const jsonSize = JSON.stringify(index.map(({ item, ...rest }) => rest)).length;

console.log(`prepare(${index.length} rows): ${prepareMs.toFixed(1)} ms`);
console.log(`index json: ${(jsonSize / 1024).toFixed(0)} KB`);
console.log(`mean rank: ${(total / rows.length).toFixed(2)} ms\n`);
console.log("slowest:");
for (const [query, ms, hits] of rows.slice(0, 12)) {
  console.log(`  ${ms.toFixed(2).padStart(6)} ms  ${hits.toString().padStart(4)} hits  ${query}`);
}
console.log("fastest:");
for (const [query, ms, hits] of rows.slice(-5)) {
  console.log(`  ${ms.toFixed(2).padStart(6)} ms  ${hits.toString().padStart(4)} hits  ${query}`);
}
