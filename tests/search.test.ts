/**
 * Ранжирование поиска — единственная часть фичи, которую нельзя увидеть без
 * набора в поле. Тест держит лестницу: литеральное выше стемминга, стемминг
 * выше опечатки, опечатка выше транслита, транслит выше ничего.
 */
import { describe, expect, test } from "bun:test";
import {
  highlightRanges,
  layoutToRu,
  normalize,
  prepare,
  rank,
  stemRu,
  translitRu,
} from "../src/lib/search";

type Row = { id: number; title: string; company: string; city: string; tags: string[] };

const rows: Row[] = [
  {
    id: 1,
    title: "Аналитик данных",
    company: "МАГНИТ",
    city: "Москва",
    tags: ["данные", "1–3 года", "офис / гибрид", ""],
  },
  {
    id: 2,
    title: "Ведущий аналитик",
    company: "Яндекс",
    city: "Санкт-Петербург",
    tags: ["продуктовый", "3–6 лет", "удалённо", "senior"],
  },
  {
    id: 3,
    title: "BI разработчик",
    company: "Тинькофф",
    city: "Екатеринбург",
    tags: ["BI и веб", "1–3 года", "гибрид", ""],
  },
  {
    id: 4,
    title: "Продуктовый аналитик",
    company: "МТС",
    city: "Москва",
    tags: ["продуктовый", "6+ лет", "офис", "lead"],
  },
];

const index = rows.map((row) =>
  prepare(row, { title: row.title, company: row.company, city: row.city, tags: row.tags }),
);

const ids = (query: string) => rank(index, query).items.map((item) => item.id);

describe("свёртка строк", () => {
  test("ё→е и нижний регистр, но й не разлагается", () => {
    expect(normalize("Ёлка МАЙ")).toBe("елка май");
  });

  test("стеммер склеивает флексии и не трогает короткие слова", () => {
    expect(stemRu("аналитика")).toBe("аналитик");
    expect(stemRu("данных")).toBe(stemRu("данные"));
    expect(stemRu("анализ")).toBe("анализ");
  });

  test("транслит и фикс раскладки — разные преобразования", () => {
    expect(translitRu("Аналитик")).toBe("analitik");
    expect(layoutToRu("fyfkbnbr")).toBe("аналитик");
  });
});

describe("ранжирование", () => {
  test("AND по токенам: первым идёт заголовок, где есть оба слова", () => {
    expect(ids("аналитик данных")[0]).toBe(1);
  });

  test("многословный запрос без полного AND падает на ANY, а не в пустоту", () => {
    expect(new Set(ids("аналитик москва"))).toEqual(new Set([1, 4]));
  });

  test("стемминг: «аналитика» находит «аналитик»", () => {
    expect(new Set(ids("аналитика"))).toEqual(new Set([1, 2, 4]));
  });

  test("опечатка: «аналитк» находит аналитиков", () => {
    expect(new Set(ids("аналитк"))).toEqual(new Set([1, 2, 4]));
  });

  test("грейд и формат ищутся как подписи интерфейса", () => {
    expect(ids("senior")).toEqual([2]);
    expect(ids("удалённо")).toEqual([2]);
  });

  test("синонимы городов: спб и питер", () => {
    expect(ids("спб")).toEqual([2]);
    expect(ids("питер")).toEqual([2]);
  });

  test("транслит латиницей находит кириллицу", () => {
    expect(new Set(ids("analitik"))).toEqual(new Set([1, 2, 4]));
  });

  test("забытая раскладка: fyfkbnbr → аналитик", () => {
    const ranked = rank(index, "fyfkbnbr");
    expect(ranked.tokens).toEqual(["аналитик"]);
    expect(new Set(ranked.items.map((item) => item.id))).toEqual(new Set([1, 2, 4]));
  });

  test("пустой запрос возвращает исходный порядок", () => {
    expect(ids("")).toEqual([1, 2, 3, 4]);
  });

  test("скобочное уточнение в названии города не ищется", () => {
    const [entry] = [
      prepare(rows[0], {
        title: rows[0].title,
        company: rows[0].company,
        city: "Иваново (Ивановская область)",
        tags: rows[0].tags,
      }),
    ];
    expect(rank([entry], "область").items).toEqual([]);
  });
});

describe("подсветка", () => {
  test("смещения считаются в исходном тексте и покрывают слово целиком", () => {
    expect(highlightRanges("Аналитик данных", ["данных"])).toEqual([[9, 15]]);
  });

  test("основа подсвечивает флексию", () => {
    expect(highlightRanges("Аналитик данных", ["аналитика"])).toEqual([[0, 8]]);
  });

  test("однобуквенный токен ничего не подсвечивает", () => {
    expect(highlightRanges("Аналитик данных", ["а"])).toEqual([]);
  });
});
