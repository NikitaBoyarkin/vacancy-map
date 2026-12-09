/**
 * Доска `/vacancy/`: полосы, порядок и отбор. Это единственная часть фичи,
 * которую нельзя увидеть без клика: группировка молча меняет то, на что
 * читатель смотрит первым, а сортировка — что он читает первым внутри группы.
 */
import { describe, expect, test } from "bun:test";
import type { VacancyItem } from "../src/lib/vacancy-board";
import {
  ageInDays,
  boardCountLabel,
  compareVacancies,
  describeVacancyGroup,
  filterVacancies,
  hasSalary,
  isFresh,
  isVacancyGroup,
  isVacancySort,
  rubMid,
  vacancyBoard,
} from "../src/lib/vacancy-board";

const SNAPSHOT = "2026-12-07";

const item = (over: Partial<VacancyItem> = {}): VacancyItem => ({
  id: 1,
  title: "Аналитик данных",
  company: "Компания",
  city: "Москва",
  role: "данные",
  experience: "1–3 года",
  workplace: "офис",
  published: SNAPSHOT,
  salaryFrom: 100_000,
  salaryTo: 150_000,
  mid: 125_000,
  currency: "RUR",
  ...over,
});

const ids = (list: VacancyItem[]) => list.map((row) => row.id);

/** Дата на `days` суток раньше снимка — без `Date.now()` в тесте. */
const age = (days: number) => {
  const base = Date.UTC(2026, 11, 7);
  return new Date(base - days * 86_400_000).toISOString().slice(0, 10);
};

describe("полосы вилки", () => {
  test("верхняя граница полосы строгая: 150 000 ещё «100–150»", () => {
    const band = (mid: number | null, currency: string | null = "RUR") =>
      describeVacancyGroup(item({ mid, currency }), "salary", SNAPSHOT).id;
    expect([band(99_999), band(100_000)]).toEqual(["salary-lt100", "salary-100-150"]);
    expect([band(149_999), band(150_000)]).toEqual(["salary-100-150", "salary-150-200"]);
    expect([band(199_999), band(200_000)]).toEqual(["salary-150-200", "salary-200"]);
  });

  test("вилка не названа — отдельная полоса, а не «до 100 тыс.»", () => {
    const group = describeVacancyGroup(item({ mid: null }), "salary", SNAPSHOT);
    expect(group.id).toBe("salary-none");
    expect(group.order).toBe(99);
  });

  test("не-рублёвая вилка не попадает в рублёвые полосы", () => {
    const group = describeVacancyGroup(item({ mid: 250_000, currency: "BYN" }), "salary", SNAPSHOT);
    expect(group.id).toBe("salary-none");
    expect(rubMid(item({ mid: 250_000, currency: "BYN" }))).toBeNull();
  });
});

describe("полосы свежести", () => {
  test("возраст считается от снимка: день снимка, 1–3, 4–7, старше", () => {
    const band = (days: number) =>
      describeVacancyGroup(item({ published: age(days) }), "age", SNAPSHOT).id;
    expect([band(0), band(1), band(3)]).toEqual(["age-today", "age-1-3", "age-1-3"]);
    expect([band(4), band(7)]).toEqual(["age-4-7", "age-4-7"]);
    expect(band(8)).toBe("age-older");
  });

  test("«свежие» — три дня до снимка включительно", () => {
    expect(isFresh(item({ published: age(0) }), SNAPSHOT)).toBe(true);
    expect(isFresh(item({ published: age(2) }), SNAPSHOT)).toBe(true);
    expect(isFresh(item({ published: age(3) }), SNAPSHOT)).toBe(false);
  });

  test("возраст не зависит от часового пояса сборки", () => {
    expect(ageInDays("2026-12-07", "2026-12-07")).toBe(0);
    expect(ageInDays("2026-12-01", "2026-12-07")).toBe(6);
  });
});

describe("группы", () => {
  test("роль упорядочена по каноническому списку, а не по алфавиту", () => {
    const list = [
      item({ id: 1, role: "системный" }),
      item({ id: 2, role: "продуктовый" }),
      item({ id: 3, role: "данные" }),
    ];
    const board = vacancyBoard(list, "role", "title", SNAPSHOT);
    expect(board.map((group) => group.label)).toEqual(["продуктовый", "данные", "системный"]);
    expect(board.map((group) => group.vacancies)).toEqual([1, 1, 1]);
  });

  test("формат: крупная группа первой, подпись — как в объявлении", () => {
    const list = [
      item({ id: 1, workplace: "офис" }),
      item({ id: 2, workplace: "офис" }),
      item({ id: 3, workplace: "удалённо" }),
    ];
    const board = vacancyBoard(list, "workplace", "title", SNAPSHOT);
    expect(board.map((group) => [group.label, group.vacancies])).toEqual([
      ["офис", 2],
      ["удалённо", 1],
    ]);
  });

  test("пустой формат не теряется: «не указан» — ответ, а не пропуск", () => {
    const board = vacancyBoard([item({ workplace: "  " })], "workplace", "title", SNAPSHOT);
    expect(board.map((group) => group.label)).toEqual(["не указан"]);
  });

  test("без рублёвой вилки — последняя группа денежной доски", () => {
    const list = [
      item({ id: 1, mid: null }),
      item({ id: 2, mid: 250_000 }),
      item({ id: 3, mid: 90_000 }),
    ];
    const board = vacancyBoard(list, "salary", "title", SNAPSHOT);
    expect(board.map((group) => group.label)).toEqual([
      "до 100 тыс. ₽",
      "200 тыс. ₽ и выше",
      "без рублёвой вилки",
    ]);
  });
});

describe("сортировки", () => {
  test("деньги: пустая вилка в конце в обе стороны", () => {
    const list = [item({ id: 1, mid: null }), item({ id: 2, mid: 100 }), item({ id: 3, mid: 300 })];
    expect(ids([...list].sort(compareVacancies("salary-desc")))).toEqual([3, 2, 1]);
    expect(ids([...list].sort(compareVacancies("salary-asc")))).toEqual([2, 3, 1]);
  });

  test("свежесть: по дате публикации, потом по названию", () => {
    const list = [
      item({ id: 1, title: "Б", published: "2026-12-01" }),
      item({ id: 2, title: "А", published: "2026-12-07" }),
      item({ id: 3, title: "А", published: "2026-12-01" }),
    ];
    expect(ids([...list].sort(compareVacancies("published-desc")))).toEqual([2, 3, 1]);
    expect(ids([...list].sort(compareVacancies("published-asc")))).toEqual([3, 1, 2]);
  });
});

describe("поиск и подписи", () => {
  const list = [
    item({ id: 1, title: "Аналитик данных", company: "Яндекс", city: "Москва" }),
    item({ id: 2, title: "Продуктовый аналитик", company: "Тинькофф", city: "Санкт-Петербург" }),
  ];

  test("ищет по названию, компании и городу; «ё» равна «е»", () => {
    expect(ids(filterVacancies(list, "яндекс"))).toEqual([1]);
    expect(ids(filterVacancies(list, "петербург"))).toEqual([2]);
    expect(ids(filterVacancies(list, "аналитик"))).toEqual([1, 2]);
    expect(ids(filterVacancies(list, "  "))).toEqual([1, 2]);
  });

  test("несколько слов и синоним города — не подстрока", () => {
    // Подстрока по склеенной строке давала здесь ноль: «аналитик москва»
    // не встречается подряд ни в одной карточке, а «спб» — ни в одном городе.
    expect(ids(filterVacancies(list, "аналитик москва"))).toEqual([1]);
    expect(ids(filterVacancies(list, "спб"))).toEqual([2]);
    expect(ids(filterVacancies(list, "питер"))).toEqual([2]);
  });

  test("опечатка не обнуляет доску", () => {
    expect(ids(filterVacancies(list, "аналитк"))).toEqual([1, 2]);
  });

  test("грейд ищется как подпись, хотя колонки по нему нет", () => {
    const graded = [
      item({ id: 1, title: "Аналитик данных", grade: "senior" }),
      item({ id: 2, title: "Ведущий аналитик", grade: "lead" }),
    ];
    expect(ids(filterVacancies(graded, "senior"))).toEqual([1]);
    expect(ids(filterVacancies(graded, "lead"))).toEqual([2]);
  });

  test("вилку назвали хотя бы с одной стороны", () => {
    expect(hasSalary(item({ salaryFrom: null, salaryTo: 100 }))).toBe(true);
    expect(hasSalary(item({ salaryFrom: null, salaryTo: null }))).toBe(false);
  });

  test("подпись колонки склоняется по числу", () => {
    expect(boardCountLabel(1)).toBe("1 вакансия");
    expect(boardCountLabel(2)).toBe("2 вакансии");
    expect(boardCountLabel(5)).toBe("5 вакансий");
    expect(boardCountLabel(11)).toBe("11 вакансий");
    expect(boardCountLabel(21)).toBe("21 вакансия");
  });

  test("ключи из адреса проверяются, а не принимаются на веру", () => {
    expect(isVacancyGroup("role")).toBe(true);
    expect(isVacancyGroup("salary")).toBe(true);
    expect(isVacancyGroup("city")).toBe(false);
    expect(isVacancySort("published-desc")).toBe(true);
    expect(isVacancySort("median")).toBe(false);
  });
});
