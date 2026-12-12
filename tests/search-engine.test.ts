/**
 * Движок и `rank` обязаны выдавать один порядок: карта ходит в wasm, а `rank`
 * остаётся фолбэком и эталоном. Тест сверяет их на реальном снимке — и на полном
 * наборе, и на подмножестве (маска — то, что делает фильтр карты).
 *
 * Кейсы `rust-anything diff` доказывают, что порт повторяет исходник на
 * записанных входах; этот тест доказывает то же на данных, которые видит читатель.
 */
import { describe, expect, test } from "bun:test";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { prepare, rank } from "../src/lib/search";
import initWeb, { SearchEngine as WebSearchEngine } from "../rust/search-rs/pkg-web/search_rs.js";

type Snapshot = {
  cities: string[][];
  roles: string[];
  experience: string[];
  grades: string[];
  vacancies: (string | number)[][];
};

type EngineRow = [string, string, string, string[], string[]];

/** Навыки из карточки: тот же файл, что грузит карта (`terms`, сырые названия). */
type SkillsAsset = { terms?: Record<string, string[]> };

const skillsAsset: SkillsAsset = (() => {
  try {
    return JSON.parse(
      readFileSync(new URL("../public/assets/skills.json", import.meta.url), "utf8"),
    ) as SkillsAsset;
  } catch {
    return {};
  }
})();
const skillTerms = skillsAsset.terms ?? {};

const snapshot: Snapshot = JSON.parse(
  readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
);

const fields = snapshot.vacancies.map((row) => ({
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
  skills: skillTerms[String(row[0])] ?? [],
}));

const prepared = fields.map((row) =>
  prepare({ id: row.id }, {
    title: row.title,
    company: row.company,
    city: row.city,
    tags: row.tags,
    skills: row.skills,
  }),
);

const rows: EngineRow[] = fields.map((row) => [
  row.title,
  row.company,
  row.city,
  row.tags,
  row.skills,
]);

const require = createRequire(import.meta.url);
const { SearchEngine } = require("../rust/search-rs/pkg/search_rs.js") as {
  SearchEngine: new (rowsJson: string) => {
    run(query: string, allowed?: Uint8Array): string;
  };
};

const engine = new SearchEngine(JSON.stringify(rows));

type Result = { order: number[]; tokens: string[]; corrected?: string };

/** Порядок на подмножестве: то, что `map.ts` передаёт движку маской. */
function subset(allowed: number[]) {
  return {
    entries: allowed.map((index) => prepared[index]),
    mask: (() => {
      const mask = new Uint8Array(prepared.length);
      for (const index of allowed) mask[index] = 1;
      return mask;
    })(),
  };
}

const QUERIES = [
  "",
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
  "3-6 лет",
  "мидл",
  "продакт",
  "спб",
  "spb",
  "msk",
  "python",
  "питон",
  "эксель",
  "кликхаус",
  "саентист",
  "sql",
  "bi",
  "мл",
  "ml",
  "lead",
  "тимлид",
  "директор по аналитике",
  "аналитк",
  "аналтик данных",
  "a/b",
  "ab тест",
  "когорты",
  "дашборд",
  "офис",
  "гибрид",
  "стажер",
  "1c",
  "москва офис",
  "senior lead",
  "  تحلیل  ",
  "ЁЛКА",
  "маркетинг и e-commerce",
  "руководитель",
  // Слова, которые есть только в карточке вакансии (`key_skills`).
  "airflow",
  "spark",
  "dbt",
  "jira",
  "tableau",
  "etl",
  "a/b тесты",
];

const FULL = fields.map((_, index) => index);
/** Подмножество в порядке снимка: как после фильтра по городу и вилке. */
const EVEN = FULL.filter((index) => index % 3 === 0);
const ODD_CITY = FULL.filter((index) => fields[index].city === "Москва").slice(0, 90);

function compare(query: string, allowed: number[]) {
  const { entries, mask } = subset(allowed);
  const expected = rank(entries, query);
  const actual = JSON.parse(engine.run(query, mask)) as Result;
  const ids = (items: { id: number }[]) => items.map((item) => item.id);
  const got = actual.order.map((index) => fields[index].id);
  return {
    query,
    expected: ids(expected.items as { id: number }[]),
    got,
    expectedTokens: expected.tokens,
    gotTokens: actual.tokens,
    expectedCorrected: expected.corrected,
    gotCorrected: actual.corrected,
  };
}

describe("wasm-движок поиска", () => {
  test("полный снимок: порядок, токены и подсказка совпадают с rank", () => {
    for (const query of QUERIES) {
      const result = compare(query, FULL);
      expect(result.got, `${JSON.stringify(query)}: порядок`).toEqual(result.expected);
      expect(result.gotTokens, `${JSON.stringify(query)}: токены`).toEqual(result.expectedTokens);
      expect(result.gotCorrected, `${JSON.stringify(query)}: corrected`).toEqual(
        result.expectedCorrected,
      );
    }
  });

  test("запрос по навыку из карточки что-то находит", () => {
    // Согласие двух движков не доказывает, что индекс навыков жив: если
    // `skills.json` потерял `terms`, оба согласованно вернут пустой список.
    // А карта обещает поиск по навыкам — «airflow», «dbt», «etl».
    for (const query of ["airflow", "dbt", "etl"]) {
      const { expected } = compare(query, FULL);
      expect(expected.length, `${query}: навык не индексируется`).toBeGreaterThan(0);
    }
  });

  test("подмножество (маска фильтра) не меняет порядок относительно rank", () => {
    for (const allowed of [EVEN, ODD_CITY]) {
      for (const query of QUERIES) {
        const result = compare(query, allowed);
        expect(result.got, `${JSON.stringify(query)}: порядок на подмножестве`).toEqual(
          result.expected,
        );
      }
    }
  });

  test("пустой запрос возвращает все допустимые строки в исходном порядке", () => {
    const result = JSON.parse(engine.run("", subset(EVEN).mask)) as Result;
    expect(result.order).toEqual(EVEN);
  });
});

/**
 * Браузер грузит `pkg-web/`, а тест выше — `pkg/` (node-таргет). Это разные
 * сборки одного кода: сломанная или устаревшая браузерная не падала ни одним
 * тестом. Здесь она поднимается по-настоящему — с явной подгрузкой `.wasm`.
 */
describe("браузерная сборка wasm (pkg-web)", () => {
  test("отвечает так же, как rank, на том же индексе", async () => {
    const bytes = readFileSync(
      new URL("../rust/search-rs/pkg-web/search_rs_bg.wasm", import.meta.url),
    );
    await initWeb({ module_or_path: new Uint8Array(bytes) });
    const web = new WebSearchEngine(JSON.stringify(rows));
    const { entries, mask } = subset(FULL);
    for (const query of ["аналитик", "airflow", "senior", "аналатик", "спб", "sql"]) {
      const got = JSON.parse(web.run(query, mask)) as Result;
      const expected = rank(entries, query);
      expect(
        got.order.map((index) => fields[index].id),
        `${JSON.stringify(query)}: порядок`,
      ).toEqual(expected.items.map((item) => (item as { id: number }).id));
      expect(got.tokens, `${JSON.stringify(query)}: токены`).toEqual(expected.tokens);
      expect(got.corrected, `${JSON.stringify(query)}: corrected`).toEqual(expected.corrected);
    }
  });
});
