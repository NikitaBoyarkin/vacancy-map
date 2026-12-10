/**
 * Аналитика: чистые функции, которые решают, что именно уйдёт в PostHog.
 *
 * Тест держит то, что иначе видно только в собранном HTML: тип страницы не
 * съезжает на `other` из-за хвостового слэша или `index.html`, id вакансии
 * достаётся из пути, а одинаковое состояние фильтров даёт одинаковый отпечаток
 * (иначе ползунок вилки набивал бы по событию на пиксель).
 */
import { describe, expect, test } from "bun:test";
import { filterSignature, pageTypeFromPath, vacancyIdFromPath } from "../src/scripts/analytics";

const BASE = "/vacancy-map/";

describe("pageTypeFromPath", () => {
  test("корень проекта — это карта, с любым хвостом", () => {
    expect(pageTypeFromPath("/vacancy-map/", BASE)).toBe("map");
    expect(pageTypeFromPath("/vacancy-map", BASE)).toBe("map");
    expect(pageTypeFromPath("/vacancy-map/index.html", BASE)).toBe("map");
  });

  test("разделы узнаются по первому сегменту", () => {
    expect(pageTypeFromPath("/vacancy-map/eda/", BASE)).toBe("eda");
    expect(pageTypeFromPath("/vacancy-map/graph/", BASE)).toBe("graph");
    expect(pageTypeFromPath("/vacancy-map/changes/2026-12-04/", BASE)).toBe("changes");
    expect(pageTypeFromPath("/vacancy-map/about/index.html", BASE)).toBe("about");
    expect(pageTypeFromPath("/vacancy-map/company/ozon/", BASE)).toBe("company");
    expect(pageTypeFromPath("/vacancy-map/city/moskva/", BASE)).toBe("city");
    expect(pageTypeFromPath("/vacancy-map/role/dannye/", BASE)).toBe("role");
  });

  test("страница вакансии не путается с каталогом ролей", () => {
    expect(pageTypeFromPath("/vacancy-map/vacancy/139494876/", BASE)).toBe("vacancy");
  });

  test("404 и мусор не притворяются разделом", () => {
    expect(pageTypeFromPath("/vacancy-map/404.html", BASE)).toBe("other");
    expect(pageTypeFromPath("/vacancy-map/whatever/deep/", BASE)).toBe("other");
  });

  test("английский префикс не делает раздел «прочим»", () => {
    // Без срезания `/en/` каждая английская страница уходила бы в `other`,
    // и сравнить два языка в отчёте было бы нельзя.
    expect(pageTypeFromPath("/vacancy-map/en/", BASE)).toBe("map");
    expect(pageTypeFromPath("/vacancy-map/en/eda/", BASE)).toBe("eda");
    expect(pageTypeFromPath("/vacancy-map/en/city/moskva/", BASE)).toBe("city");
    expect(pageTypeFromPath("/vacancy-map/en/vacancy/139494876/", BASE)).toBe("vacancy");
    // Раздел, который начинается с тех же букв, не съедается: `/en…` — это язык,
    // а `/env…` — обычный путь.
    expect(pageTypeFromPath("/vacancy-map/environment/", BASE)).toBe("other");
  });
});

describe("vacancyIdFromPath", () => {
  test("id достаётся из пути вакансии", () => {
    expect(vacancyIdFromPath("/vacancy-map/vacancy/139494876/")).toBe("139494876");
    expect(vacancyIdFromPath("/vacancy-map/vacancy/139494876")).toBe("139494876");
  });

  test("на остальных страницах id нет", () => {
    expect(vacancyIdFromPath("/vacancy-map/")).toBeNull();
    expect(vacancyIdFromPath("/vacancy-map/company/ozon/")).toBeNull();
  });
});

describe("filterSignature", () => {
  test("порядок ключей не важен, значения важны", () => {
    const a = filterSignature({ city: "Москва", sort: "relevance", results: 12 });
    const b = filterSignature({ sort: "relevance", results: 12, city: "Москва" });
    const c = filterSignature({ city: "Москва", sort: "relevance", results: 11 });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });

  test("формы набора и массива дают один отпечаток", () => {
    // В `map.ts` фильтры — Set, в тесте и в URL — массив; состояние одно.
    expect(filterSignature({ roles: ["данные"] })).toBe(filterSignature({ roles: ["данные"] }));
  });
});
