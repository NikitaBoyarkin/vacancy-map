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

type Row = {
  id: number;
  title: string;
  company: string;
  city: string;
  tags: string[];
  skills?: string[];
};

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

/**
 * Набор, на котором ломались две верхние ступени. «продакт» упирался в слово
 * «продукт» в заголовке и до правильного синонима не доходил, а «dbt»
 * превращался в «вие» и находил вакансию со словом «reviews» через транслит
 * (`vie`). Оба случая — не косметика: первый ставил наверх не того, второй
 * отвечал на запрос, которого не было.
 */
const stageRows: Row[] = [
  {
    id: 20,
    title: "Продуктовый аналитик",
    company: "WINLINE",
    city: "Москва",
    tags: ["продуктовый", "3–6 лет", "офис", ""],
  },
  {
    id: 21,
    title: "Системный аналитик (финтех продукт)",
    company: "Орбита",
    city: "Москва",
    tags: ["системный", "1–3 года", "офис", ""],
  },
  {
    id: 22,
    title: "Аналитик (reviews)",
    company: "МАГНИТ",
    city: "Москва",
    tags: ["данные", "1–3 года", "офис", ""],
  },
  {
    id: 23,
    title: "Аналитик данных (Python, Excel)",
    company: "Профи",
    city: "Москва",
    tags: ["данные", "1–3 года", "офис", ""],
  },
  {
    id: 24,
    title: "BI-аналитик (дашборды)",
    company: "СБЕР",
    city: "Москва",
    tags: ["BI и веб", "1–3 года", "офис", ""],
  },
];

const stageIndex = stageRows.map((row) =>
  prepare(row, { title: row.title, company: row.company, city: row.city, tags: row.tags }),
);

const stageIds = (query: string) => rank(stageIndex, query).items.map((item) => item.id);

describe("ступени на шумном наборе", () => {
  test("короткое латинское слово не переписывается раскладкой", () => {
    const ranked = rank(stageIndex, "dbt");
    expect(ranked.items).toEqual([]);
    expect(ranked.corrected).toBeUndefined();
  });

  test("раскладка всё ещё чинит длинный промах", () => {
    expect(rank(stageIndex, "fyfkbnbr").corrected).toBe("аналитик");
  });

  test("синоним включается, когда токен не совпал буквально, и идёт по счёту", () => {
    const ranked = rank(stageIndex, "продакт");
    expect(ranked.corrected).toBe("продуктовый");
    // «Продуктовый аналитик» выше «финтех продукт»: расширенный прогон
    // сильнее прямого, а не приставлен в хвост.
    expect(ranked.items.map((item) => item.id)).toEqual([20, 21]);
  });

  test("русское имя технологии находит латинское и наоборот", () => {
    expect(stageIds("питон")).toEqual([23]);
    expect(rank(stageIndex, "эксель").corrected).toBe("excel");
    expect(rank(stageIndex, "dashboard").corrected).toBe("дашборд");
    expect(stageIds("dashboard")).toEqual([24]);
  });
});

/**
 * Навыки из карточки (`key_skills`) — слова объявления, а не подпись строки.
 * До этого поля «airflow» и «dbt» находили ноль вакансий на настоящем снимке,
 * хотя навык назван в карточке у десятков из них.
 */
describe("навыки из карточки", () => {
  const skillRows: Row[] = [
    {
      id: 30,
      title: "Аналитик данных",
      company: "Альфа",
      city: "Москва",
      tags: ["данные", "офис"],
      skills: ["SQL", "Apache Airflow"],
    },
    {
      id: 31,
      title: "BI аналитик",
      company: "Бета",
      city: "Москва",
      tags: ["данные", "офис"],
      skills: ["Tableau", "DWH"],
    },
    {
      id: 32,
      title: "Airflow инженер данных",
      company: "Гамма",
      city: "Москва",
      tags: ["данные", "офис"],
      skills: ["Python"],
    },
  ];
  const skillIndex = skillRows.map((row) =>
    prepare(row, {
      title: row.title,
      company: row.company,
      city: row.city,
      tags: row.tags,
      skills: row.skills,
    }),
  );
  const skillIds = (query: string) => rank(skillIndex, query).items.map((item) => item.id);

  test("навык, названный только в карточке, находится", () => {
    expect(skillIds("tableau")).toEqual([31]);
    expect(skillIds("dwh")).toEqual([31]);
  });

  test("вхождение от трёх символов достаёт навык", () => {
    // Название вакансии сильнее навыка, поэтому 32 идёт первым и здесь.
    expect(skillIds("airfl")).toEqual([32, 30]);
    expect(skillIds("apache")).toEqual([30]);
  });

  test("заголовок сильнее навыка: совпадение в названии идёт первым", () => {
    expect(skillIds("airflow")[0]).toBe(32);
  });

  test("навыки не подменяют подписи: тег ищется как тег", () => {
    const [prepared] = skillIndex;
    expect(prepared.tagWords).toEqual(["данные", "офис"]);
    expect(prepared.skillWords).toContain("airflow");
  });
});

describe("двухбуквенная латиница", () => {
  const shortRows: Row[] = [
    {
      id: 40,
      title: "Старший аналитик (портал gosuslugi.ru)",
      company: "Портал",
      city: "Москва",
      tags: ["данные"],
    },
    {
      id: 41,
      title: "Аналитик данных",
      company: "GO ПАРК",
      city: "Москва",
      tags: ["данные"],
    },
    {
      id: 42,
      title: "BI-разработчик",
      company: "Дельта",
      city: "Москва",
      tags: ["BI и веб"],
    },
  ];
  const shortIndex = shortRows.map((row) =>
    prepare(row, { title: row.title, company: row.company, city: row.city, tags: row.tags }),
  );
  const shortIds = (query: string) => rank(shortIndex, query).items.map((item) => item.id);

  test("подстрокой не ищется: «go» больше не находит gosuslugi", () => {
    expect(shortIds("go")).toEqual([41]);
  });

  test("границей слова служит пунктуация: «bi» находит BI-разработчика", () => {
    expect(shortIds("bi")).toEqual([42]);
  });
});

describe("ступени на наборе, где нечёткий проход даёт много строк", () => {
  // Настоящий снимок: нечёткий проход по опечатке возвращает сотни строк,
  // поэтому порог «меньше пяти» ступень опечатки выключал навсегда.
  const manyRows: Row[] = Array.from({ length: 12 }, (_, at) => ({
    id: 100 + at,
    title: `Аналитик данных ${at}`,
    company: "Компания",
    city: "Москва",
    tags: ["данные", "офис"],
  }));
  const manyIndex = manyRows.map((row) =>
    prepare(row, { title: row.title, company: row.company, city: row.city, tags: row.tags }),
  );

  test("опечатка исправляется, даже когда совпадений заведомо больше пяти", () => {
    const ranked = rank(manyIndex, "аналатик");
    expect(ranked.items.length).toBeGreaterThan(5);
    expect(ranked.corrected).toBe("аналитик");
  });

  test("служебные слова не съедают потолок токенов", () => {
    expect(tokenize("и в на с у о по аналитик")).toEqual(["аналитик"]);
  });

  test("опечатка в смешанном запросе не остаётся в подсказке", () => {
    expect(rank(index, "сеньор аналатик").corrected).toBe("senior аналитик");
  });

  test("синоним на «-ка» больше не мёртвый ключ", () => {
    expect(rank(extraIndex, "дистанционка").corrected).toBe("удалённо");
    expect(extraIds("дистанционка")).toEqual([11]);
  });
});
