/**
 * Хлебные крошки: пять форм маршрута из `src/lib/crumbs.ts`.
 *
 * Тест держит ровно то, чего не видно без браузера: набор уровней и адреса
 * промежуточных крошек. Последняя крошка — текущая страница, у неё нет `href`
 * (ссылка на саму себя в разметке — шум), первый уровень всегда карта.
 *
 * Исключение из правила «крошки из пути» — `/vacancy/<id>/`: родителя в пути
 * нет, компания приходит аргументом. Тест фиксирует оба случая — с компанией
 * и без неё, — чтобы «ссылка на 404» нельзя было вернуть незаметно.
 */
import { describe, expect, test } from "bun:test";
import { cityCrumbs, companyCrumbs, roleCrumbs, sectionCrumbs, vacancyCrumbs } from "../src/lib/crumbs";

const MAP = { name: "Карта", href: "/" };

/** Последняя крошка — текущая страница, поэтому без `href`. */
const isCurrent = (crumb: { name: string; href?: string }) => crumb.href === undefined;

describe("roleCrumbs — /role/<role>/", () => {
  test("три уровня: карта → роли → роль", () => {
    expect(roleCrumbs("ru", "продуктовый")).toEqual([
      MAP,
      { name: "Роли", href: "/role/" },
      { name: "продуктовый" },
    ]);
  });

  test("последняя крошка не ссылается на себя", () => {
    const crumbs = roleCrumbs("ru", "данные");
    expect(isCurrent(crumbs[crumbs.length - 1])).toBe(true);
  });
});

describe("companyCrumbs — /company/<slug>/", () => {
  test("три уровня: карта → компании → работодатель", () => {
    expect(companyCrumbs("ru", "X5 Tech")).toEqual([
      MAP,
      { name: "Компании", href: "/company/" },
      { name: "X5 Tech" },
    ]);
  });
});

describe("cityCrumbs — /city/<slug>/", () => {
  test("три уровня: карта → города → город", () => {
    expect(cityCrumbs("ru", "Казань")).toEqual([
      MAP,
      { name: "Города", href: "/city/" },
      { name: "Казань" },
    ]);
  });

  test("текущий город не ссылается на себя", () => {
    const crumbs = cityCrumbs("ru", "Москва");
    expect(isCurrent(crumbs[crumbs.length - 1])).toBe(true);
  });
});

describe("vacancyCrumbs — /vacancy/<id>/", () => {
  test("с компанией: карта → компании → работодатель → вакансия", () => {
    const parent = { name: "Сбер", href: "/company/sber/" };
    expect(vacancyCrumbs("ru", "Ведущий аналитик", parent)).toEqual([
      MAP,
      { name: "Компании", href: "/company/" },
      parent,
      { name: "Ведущий аналитик" },
    ]);
  });

  test("без страницы работодателя компания становится текстом, а не ссылкой", () => {
    expect(vacancyCrumbs("ru", "Ведущий аналитик", null)).toEqual([
      MAP,
      { name: "Компании", href: "/company/" },
      { name: "Ведущий аналитик" },
    ]);
  });

  test("текущая вакансия — без href в обоих случаях", () => {
    const withParent = vacancyCrumbs("ru", "Аналитик", { name: "Сбер", href: "/company/sber/" });
    const without = vacancyCrumbs("ru", "Аналитик", null);
    expect(isCurrent(withParent[withParent.length - 1])).toBe(true);
    expect(isCurrent(without[without.length - 1])).toBe(true);
  });
});

describe("sectionCrumbs — раздел верхнего уровня", () => {
  test("два уровня: карта → раздел, раздел без ссылки на себя", () => {
    expect(sectionCrumbs("ru", "Метод")).toEqual([MAP, { name: "Метод" }]);
  });
});
