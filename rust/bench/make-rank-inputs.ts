/**
 * Кейсы `rank` с настоящего снимка: `diff` не должен проверять лестницу на
 * четырёх строках из `tests/search.test.ts`.
 *
 * Пишет `rust/search-rs/inputs-real.jsonl` — по строке `{"fn","args"}` на запрос:
 * часть на полном снимке (729 строк), часть на выборке из 120 — чтобы файл
 * остался в мегабайтах, а не в десятках.
 *
 *   node rust/bench/make-rank-inputs.ts
 */
import { writeFileSync } from "node:fs";
import { prepare } from "../../src/lib/search.ts";

type Snapshot = {
  cities: string[][];
  roles: string[];
  experience: string[];
  grades: string[];
  vacancies: (string | number)[][];
};

const snapshot: Snapshot = JSON.parse(
  (await import("node:fs")).readFileSync(
    new URL("../../public/assets/vacancies.json", import.meta.url),
    "utf8",
  ),
);

/** То же поле, что собирает `map.ts`: подписи интерфейса, а не сырые индексы. */
function prepared(limit?: number) {
  return snapshot.vacancies.slice(0, limit).map((row) => ({
    ...prepare(
      { id: row[0] },
      {
        title: row[1] as string,
        company: row[5] as string,
        city: snapshot.cities[row[2] as number][0],
        tags: [
          snapshot.roles[row[13] as number],
          snapshot.experience[row[14] as number],
          row[10] as string,
          (row[9] as number) >= 0 ? snapshot.grades[row[9] as number] : "",
        ].filter(Boolean),
      },
    ),
  }));
}

const full = prepared();
const sample = prepared(60);

/**
 * Строки с названиями технологий: ступень коррекции опечатки включается только
 * на «тонком» наборе и только по словарю индекса, поэтому ей нужен словарь, где
 * `excel` и `python` встречаются больше одного раза.
 */
const TECH = /python|excel|postgres|clickhouse|scientist|дашборд/i;
const tech = prepared()
  .filter((entry) => TECH.test(entry.title) || entry.tagStems.some((word) => TECH.test(word)))
  .slice(0, 80);

/** Полный снимок — один раз: порядок на масштабе, а не повтор скоринга строки. */
const FULL_QUERIES = ["мидл"];
const SAMPLE_QUERIES = [
  "аналитик данных москва",
  "продакт",
  "эксель",
  "1c",
  "дашборд",
  "удаленка",
  "3-6 лет",
  "аналтик",
  "a/b тест",
  "спб офис",
  "senior lead",
  "тимлид",
  "мл",
  "кгорт",
];

/** Запросы, которые добираются до ступени коррекции опечатки по словарю. */
const TECH_QUERIES = ["эксель", "питон", "постгрес", "кликхаус", "дашборд", "сэнйор", "саентист"];

const lines = [
  ...FULL_QUERIES.map((query) => ({ fn: "rank", args: [full, query] })),
  ...SAMPLE_QUERIES.map((query) => ({ fn: "rank", args: [sample, query] })),
  ...TECH_QUERIES.map((query) => ({ fn: "rank", args: [tech, query] })),
  { fn: "rank", args: [sample, ""] },
];

const out = new URL("../search-rs/inputs-real.jsonl", import.meta.url);
writeFileSync(out, lines.map((line) => JSON.stringify(line)).join("\n") + "\n");
console.log(`wrote ${lines.length} cases, ${(JSON.stringify(lines).length / 1024).toFixed(0)} KB`);
