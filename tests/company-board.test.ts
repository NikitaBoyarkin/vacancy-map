/**
 * Доска `/company/`: границы групп и порядок. Это единственная часть фичи,
 * которую нельзя увидеть без клика: группировка молча меняет то, на что
 * читатель смотрит первым, а сортировка — что он читает первым внутри группы.
 */
import { describe, expect, test } from "bun:test";
import {
  COMPANY_INDUSTRY,
  INDUSTRY_IDS,
  industryOf,
  type IndustryId,
} from "../src/data/industries";
import type { CompanyEntry } from "../src/lib/aggregates";
import {
  DEFAULT_COMPANY_VIEW,
  boardCountLabel,
  companiesWord,
  companyBoard,
  companyGroups,
  companyIndustryLabel,
  companySorts,
  companyTableColumns,
  companyViews,
  compareCompanies,
  describeCompanyGroup,
  filterCompanies,
  isCompanyGroup,
  isCompanySort,
  isCompanyView,
  normalizeCompanyView,
  vacanciesWord,
} from "../src/lib/company-board";

const entry = (over: Partial<CompanyEntry>): CompanyEntry => ({
  slug: "company",
  company: "Компания",
  n: 3,
  median: null,
  withSalary: 0,
  share: 0,
  industry: "it" as IndustryId,
  ...over,
});

const names = (list: CompanyEntry[]) => list.map((row) => row.company);
const INDUSTRY_ORDER_END = INDUSTRY_IDS.length;

describe("границы групп", () => {
  test("число вакансий: 3–5, 6–10, 11+", () => {
    const ids = (n: number) => describeCompanyGroup(entry({ n }), "size").id;
    expect([ids(3), ids(5)]).toEqual(["size-3-5", "size-3-5"]);
    expect([ids(6), ids(10)]).toEqual(["size-6-10", "size-6-10"]);
    expect([ids(11), ids(40)]).toEqual(["size-11", "size-11"]);
  });

  test("медиана: 100, 150 и 200 тыс. — верхняя граница в старшую полосу", () => {
    const ids = (median: number | null) => describeCompanyGroup(entry({ median }), "median");
    expect(ids(99_999).id).toBe("median-lt100");
    expect(ids(100_000).id).toBe("median-100-150");
    expect(ids(150_000).id).toBe("median-150-200");
    expect(ids(200_000).id).toBe("median-200");
  });

  test("нет медианы — своя группа в конце, а не «до 100 тыс.»", () => {
    const group = describeCompanyGroup(entry({ median: null }), "median");
    expect(group.id).toBe("median-none");
    expect(group.order).toBe(99);
  });

  test("доля с вилкой: ровно 25% — уже вторая полоса", () => {
    const ids = (n: number, withSalary: number) =>
      describeCompanyGroup(entry({ n, withSalary }), "coverage").id;
    expect(ids(4, 0)).toBe("coverage-lt25");
    expect(ids(4, 1)).toBe("coverage-25-50");
    expect(ids(4, 2)).toBe("coverage-50-75");
    expect(ids(4, 3)).toBe("coverage-75");
  });

  test("по букве; не-буква уходит в «#» последней", () => {
    expect(describeCompanyGroup(entry({ company: " яндекс" }), "letter").label).toBe("Я");
    const hash = describeCompanyGroup(entry({ company: "1С" }), "letter");
    expect(hash.label).toBe("#");
    expect(String(hash.order > describeCompanyGroup(entry({ company: "Яндекс" }), "letter").order)).toBe("true");
  });

  test("без группировки — одна колонка без заголовка", () => {
    const groups = companyBoard([entry({}), entry({ company: "Вторая" })], "none", "name");
    expect(groups.length).toBe(1);
    expect(groups[0].label).toBe("");
    expect(groups[0].items.length).toBe(2);
  });
});

describe("отрасль", () => {
  test("группа — id и подпись из словаря, порядок из карты", () => {
    const finance = describeCompanyGroup(entry({ industry: "finance" }), "industry");
    const other = describeCompanyGroup(entry({ industry: "other" }), "industry");
    expect(finance.id).toBe("industry-finance");
    expect(finance.label).toBe("Финансы и страхование");
    expect(finance.order).toBe(0);
    expect(other.id).toBe("industry-other");
    expect(other.order).toBe(INDUSTRY_IDS.indexOf("other"));
    expect(describeCompanyGroup(entry({ industry: "finance" }), "industry", "en").label).toBe(
      "Finance and insurance",
    );
  });

  test("неизвестная отрасль уходит в «Другое», а не ломает доску", () => {
    const unknown = describeCompanyGroup(
      entry({ industry: "bogus" as IndustryId }),
      "industry",
    );
    expect(unknown.id).toBe("industry-other");
    expect(unknown.order).toBe(INDUSTRY_ORDER_END);
  });

  test("колонки идут по списку отраслей, а не по размеру", () => {
    const groups = companyBoard(
      [
        entry({ company: "Ozon", industry: "retail", n: 31 }),
        entry({ company: "СБЕР", industry: "finance", n: 27 }),
        entry({ company: "МТС", industry: "telecom", n: 8 }),
        entry({ company: "Ozon 2", industry: "retail", n: 3 }),
      ],
      "industry",
      "vacancies-desc",
    );
    expect(groups.map((group) => group.key)).toEqual([
      "industry-finance",
      "industry-retail",
      "industry-telecom",
    ]);
    expect(groups[1].items.map((row) => row.company)).toEqual(["Ozon", "Ozon 2"]);
    expect(groups.reduce((sum, group) => sum + group.vacancies, 0)).toBe(69);
  });

  test("кураторская карта покрывает доску и не содержит мусорных id", () => {
    // 42 работодателя с тремя и более вакансиями — размер текущей доски.
    // Новый работодатель без разметки уйдёт в `other`, но coverage-тест
    // собранной страницы покажет `data-industry="other"` и станет видимым.
    expect(Object.keys(COMPANY_INDUSTRY).length).toBe(42);
    for (const [company, industry] of Object.entries(COMPANY_INDUSTRY)) {
      expect(company.length).toBeGreaterThan(0);
      expect(INDUSTRY_IDS).toContain(industry);
      expect(industryOf(company)).toBe(industry);
    }
    expect(industryOf("  Ozon  ")).toBe("retail");
    expect(industryOf("Новая компания")).toBe("other");
    expect(industryOf("Без компании")).toBe("other");
  });
});

describe("сортировки", () => {
  const rows = [
    entry({ company: "Яндекс", slug: "yandex", n: 10, median: 200_000, withSalary: 8 }),
    entry({ company: "Альфа", slug: "alfa", n: 4, median: 120_000, withSalary: 4 }),
    entry({ company: "ВК", slug: "vk", n: 4, median: null, withSalary: 1 }),
  ];

  test("вакансии: больше и меньше, при равенстве — имя", () => {
    expect(names([...rows].sort(compareCompanies("vacancies-desc")))).toEqual([
      "Яндекс",
      "Альфа",
      "ВК",
    ]);
    expect(names([...rows].sort(compareCompanies("vacancies-asc")))).toEqual([
      "Альфа",
      "ВК",
      "Яндекс",
    ]);
  });

  test("медиана: пустая в конце в обе стороны", () => {
    expect(names([...rows].sort(compareCompanies("median-desc")))).toEqual([
      "Яндекс",
      "Альфа",
      "ВК",
    ]);
    expect(names([...rows].sort(compareCompanies("median-asc")))).toEqual([
      "Альфа",
      "Яндекс",
      "ВК",
    ]);
  });

  test("доля с вилкой: 100% выше 80% и 25%", () => {
    expect(names([...rows].sort(compareCompanies("coverage-desc")))).toEqual([
      "Альфа",
      "Яндекс",
      "ВК",
    ]);
  });

  test("имя — по ru-локали", () => {
    expect(names([...rows].sort(compareCompanies("name")))).toEqual(["Альфа", "ВК", "Яндекс"]);
  });
});

describe("колонки доски", () => {
  test("группы в порядке полосы, а не по размеру, порядок внутри сохранён", () => {
    const groups = companyBoard(
      [
        entry({ company: "Большая", n: 20, median: 250_000 }),
        entry({ company: "Средняя", n: 7, median: 120_000 }),
        entry({ company: "Малая", n: 3, median: 90_000 }),
      ],
      "size",
      "vacancies-desc",
    );
    expect(groups.map((group) => group.key)).toEqual(["size-3-5", "size-6-10", "size-11"]);
    expect(groups[2].items.map((row) => row.company)).toEqual(["Большая"]);
    expect(groups.reduce((sum, group) => sum + group.vacancies, 0)).toBe(30);
  });

  test("буквы — по алфавиту, «#» последняя", () => {
    const groups = companyBoard(
      [
        entry({ company: "1С" }),
        entry({ company: "Яндекс" }),
        entry({ company: "Альфа" }),
      ],
      "letter",
      "name",
    );
    expect(groups.map((group) => group.label)).toEqual(["А", "Я", "#"]);
  });
});

describe("подписи", () => {
  test("склонение компаний и вакансий", () => {
    expect([1, 2, 5, 11, 21].map((n) => companiesWord("ru", n))).toEqual([
      "компания",
      "компании",
      "компаний",
      "компаний",
      "компания",
    ]);
    expect([2, 5, 21].map((n) => vacanciesWord("ru", n))).toEqual(["вакансии", "вакансий", "вакансия"]);
    expect(boardCountLabel("ru", 2, 5)).toBe("2 компании · 5 вакансий");
  });

  test("вход не мутируется", () => {
    const list = [entry({ company: "Б" }), entry({ company: "А" })];
    companyBoard(list, "size", "name");
    expect(names(list)).toEqual(["Б", "А"]);
  });

  test("мусорные ключи отсекаются", () => {
    expect(isCompanyGroup("size")).toBe(true);
    expect(isCompanyGroup("industry")).toBe(true);
    expect(isCompanyGroup("bogus")).toBe(false);
    expect(isCompanySort("median-desc")).toBe(true);
    expect(isCompanySort("bogus")).toBe(false);
  });
});

describe("подписи на английском", () => {
  // До перевода подписи жили в массивах `company-board.ts` литералами, и
  // английская доска получила бы русские полосы. Теперь текст — в словаре,
  // поэтому проверяется не «перевод существует», а что подпись приходит на
  // языке страницы, а `id` полосы от языка не зависит.
  const group = (over: Partial<CompanyEntry>, key: "size" | "median" | "coverage") =>
    describeCompanyGroup(entry(over), key, "en");

  test("полосы групп — английские, id тот же", () => {
    expect(group({ n: 4 }, "size").label).toBe("3–5 jobs");
    expect(group({ n: 11 }, "size").label).toBe("11 or more");
    expect(group({ median: 120_000 }, "median").label).toBe("₽100–150k");
    expect(group({ median: null }, "median").label).toBe("fewer than three ranges");
    expect(group({ n: 4, withSalary: 2 }, "coverage").label).toBe("a range in 50–75%");
    expect(group({ n: 4 }, "size").id).toBe(describeCompanyGroup(entry({ n: 4 }), "size").id);
  });

  test("русские подписи не поехали при переводе", () => {
    expect(describeCompanyGroup(entry({ n: 4 }), "size").label).toBe("3–5 вакансий");
    expect(describeCompanyGroup(entry({ median: null }), "median").label).toBe("вилок меньше трёх");
    expect(describeCompanyGroup(entry({ n: 4, withSalary: 2 }), "coverage").label).toBe(
      "с вилкой 50–75%",
    );
  });

  test("колонки доски и счётчик — на языке страницы", () => {
    const list = [entry({ company: "Яндекс", n: 4 }), entry({ company: "Альфа", n: 12 })];
    const groups = companyBoard(list, "size", "vacancies-desc", "en");
    expect(groups.map((row) => row.label)).toEqual(["3–5 jobs", "11 or more"]);
    expect(boardCountLabel("en", 2, 5)).toBe("2 companies · 5 jobs");
    expect(boardCountLabel("en", 1, 1)).toBe("1 company · 1 job");
  });

  test("селекты: подписи из словаря, значения — константы", () => {
    expect(companyGroups("en").map((option) => option.label)).toEqual([
      "By job count",
      "By median range",
      "By salary-range coverage",
      "By industry",
      "By first letter",
      "No grouping",
    ]);
    expect(companySorts("ru").map((option) => option.label)).toEqual([
      "Вакансий: больше",
      "Вакансий: меньше",
      "Медиана: больше",
      "Медиана: меньше",
      "Доля с вилкой: больше",
      "Название: А→Я",
    ]);
    // Значение — то, что лежит в адресе и в `data-key`: язык его не меняет.
    expect(companyGroups("en").map((option) => option.value)).toEqual(
      companyGroups("ru").map((option) => option.value),
    );
  });

  test("буква группы — данные, переводить нечего", () => {
    expect(describeCompanyGroup(entry({ company: "Яндекс" }), "letter", "en").label).toBe("Я");
    expect(describeCompanyGroup(entry({ company: "Ozon" }), "letter", "en").label).toBe("O");
  });
});

describe("вид доски работодателей", () => {
  test("три кнопки в порядке чтения, дефолт — кнопки", () => {
    expect(DEFAULT_COMPANY_VIEW).toBe("buttons");
    expect(companyViews("ru")).toEqual([
      { value: "table", label: "Таблица" },
      { value: "buttons", label: "Кнопки" },
      { value: "list", label: "Список" },
    ]);
    expect(companyViews("en").map((view) => view.label)).toEqual(["Table", "Buttons", "List"]);
    expect(companyViews("en").map((view) => view.value)).toEqual(
      companyViews("ru").map((view) => view.value),
    );
  });

  test("валидатор адреса принимает три ключа, старый cards ведёт в кнопки", () => {
    expect(["table", "buttons", "list"].every(isCompanyView)).toBe(true);
    expect(isCompanyView("grid")).toBe(false);
    expect(isCompanyView("")).toBe(false);
    expect(normalizeCompanyView("cards")).toBe("buttons");
    expect(normalizeCompanyView("buttons")).toBe("buttons");
    expect(normalizeCompanyView("grid")).toBeNull();
  });

  test("колонки таблицы — по-русски и по-английски, в одном порядке", () => {
    const ids = companyTableColumns("ru").map((column) => column.id);
    expect(ids).toEqual(["company", "vacancies", "median", "coverage", "industry"]);
    expect(companyTableColumns("ru").map((column) => column.label)).toEqual([
      "Компания",
      "Вакансий",
      "Медиана",
      "С вилкой",
      "Отрасль",
    ]);
    expect(companyTableColumns("en").map((column) => column.id)).toEqual(ids);
    expect(companyTableColumns("en").map((column) => column.label)).toEqual([
      "Company",
      "Jobs",
      "Median",
      "With a range",
      "Industry",
    ]);
  });

  test("подпись отрасли — из того же словаря полос", () => {
    expect(companyIndustryLabel("ru", "finance")).toBe("Финансы и страхование");
    expect(companyIndustryLabel("en", "it")).toBe("IT and internet");
    expect(companyIndustryLabel("ru", "other")).toBe("Другое");
  });
});

describe("поиск работодателя", () => {  const list = [
    entry({ company: "Т-Банк" }),
    entry({ company: "Альфа-Банк" }),
    entry({ company: "СБЕР" }),
  ];

  test("пустой запрос отдаёт всех", () => {
    expect(names(filterCompanies(list, "  "))).toEqual(["Т-Банк", "Альфа-Банк", "СБЕР"]);
  });

  test("старое имя и опечатка находят компанию", () => {
    // Подстрока по названию не знала ни «тинькофф», ни пропущенного мягкого знака.
    expect(names(filterCompanies(list, "тинькофф"))).toEqual(["Т-Банк"]);
    expect(names(filterCompanies(list, "алфа банк"))).toEqual(["Альфа-Банк"]);
  });
});
