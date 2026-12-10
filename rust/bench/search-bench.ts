/**
 * Рабочая нагрузка поиска для `rust-anything profile` / `bench`:
 * индекс собирается один раз из снимка, дальше — только `rank` на запрос,
 * ровно так, как его дёргает `map.ts` на каждый keystroke.
 *
 *   bun run rust/bench/search-bench.ts [repeats]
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

/** Набор набранных запросов: префиксы, опечатки, транслит, раскладка, синонимы. */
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

const repeats = Number(process.argv[2] ?? 1);
let sink = 0;
for (let round = 0; round < repeats; round++) {
  for (const query of QUERIES) {
    const ranked = rank(index, query);
    sink += ranked.items.length;
    sink += ranked.tokens.length;
  }
}

console.log(`queries=${QUERIES.length} repeats=${repeats} sink=${sink}`);
