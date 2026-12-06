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
  tokenize,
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

  test("латинский запрос подсвечивает кириллицу — по карте транслита", () => {
    expect(highlightRanges("Аналитик данных", ["analitik"])).toEqual([[0, 8]]);
  });
});

/**
 * Краевые случаи, ради которых поиск и переделывался: предлоги, тире внутри
 * диапазона, переименованная компания, разговорные грейды. Свой набор, чтобы не
 * пересчитывать ожидания основного.
 */
const extraRows: Row[] = [
  {
    id: 10,
    title: "Аналитик в онлайн-школу",
    company: "Т-Банк",
    city: "Нижний Новгород",
    tags: ["данные", "3–6 лет", "офис", ""],
  },
  {
    id: 11,
    title: "Дата аналитик",
    company: "Яндекс",
    city: "Москва",
    tags: ["данные", "1–3 года", "удалённо", "middle"],
  },
  {
    id: 12,
    title: "Продуктовый аналитик",
    company: "МТС",
    city: "Москва",
    tags: ["продуктовый", "6+ лет", "гибрид", "senior"],
  },
];

const extraIndex = extraRows.map((row) =>
  prepare(row, { title: row.title, company: row.company, city: row.city, tags: row.tags }),
);

const extraIds = (query: string) => rank(extraIndex, query).items.map((item) => item.id);

describe("служебные слова и короткие токены", () => {
  test("предлог выброшен из запроса, а не сужает его до заголовков", () => {
    expect(tokenize("на удаленке")).toEqual(["удаленке"]);
    expect(extraIds("на удаленке")).toEqual([11]);
  });

  test("двухбуквенный кириллический токен не матчится подстрокой", () => {
    // «онлайн» содержит «нн», но синоним «нн» есть только у Нижнего Новгорода.
    expect(extraIds("нн")).toEqual([10]);
  });

  test("запрос из одного служебного слова остаётся запросом", () => {
    expect(tokenize("в")).toEqual(["в"]);
  });
});

describe("пунктуация и диапазоны", () => {
  test("дефис и короткое тире — один диапазон", () => {
    expect(extraIds("3-6")).toEqual([10]);
    expect(extraIds("3–6")).toEqual(extraIds("3-6"));
  });

  test("дефис внутри слова разбивается, только когда целого токена нет", () => {
    expect(ids("BI-разработчик")).toEqual([3]);
    expect(extraIds("продакт-менеджер")).toContain(12);
  });
});

describe("синонимы", () => {
  test("разговорный грейд ищется как подпись интерфейса", () => {
    expect(extraIds("сеньор")).toEqual([12]);
    expect(extraIds("мидл")).toEqual([11]);
    expect(extraIds("senior")).toEqual([12]);
  });

  test("переименованная компания находится по старому имени", () => {
    expect(extraIds("тинькофф")).toEqual([10]);
  });

  test("разговорный формат работы", () => {
    expect(extraIds("удаленка")).toEqual([11]);
    expect(extraIds("удалёнка")).toEqual([11]);
    expect(extraIds("дистант")).toEqual([11]);
    expect(extraIds("гибридка")).toEqual([12]);
    expect(extraIds("в офисе")).toEqual([10]);
  });
});

describe("опечатки и транслит", () => {
  test("опечатка исправляется по словарю и об этом сообщается", () => {
    const ranked = rank(index, "аналитк");
    expect(ranked.corrected).toBe("аналитик");
    expect(new Set(ranked.items.map((item) => item.id))).toEqual(new Set([1, 2, 4]));
  });

  test("латинское «x» встречается с транслитным «кс»", () => {
    // «Яндекс» в схеме транслита — yandeks, а пишут yandex.
    expect(extraIds("yandex")).toEqual([11]);
  });

  test("точный ввод не переписывается", () => {
    expect(rank(index, "аналитик").corrected).toBeUndefined();
  });
});
