/**
 * Подсветка текущего раздела в меню — одна функция на две поверхности и два
 * языка.
 *
 * Пункты рисуют полоса `<noscript>` в шапке и панель `SiteSidebar.astro`.
 * Сравнение путей у них общее (`isNavActive`), и именно поэтому оно стоит
 * тестом: разъехавшиеся копии дали бы «Карту» подсвеченной на странице
 * вакансии, а карту — без подсветки.
 *
 * Границы: карта живёт в `/vacancy-map/`, поэтому адрес без базы не совпадает
 * ни с одним пунктом; составный раздел (`/role/<slug>/`) остаётся «Ролями».
 * Английский живёт под `/en/`: пункт «Roles» обязан подсвечиваться на
 * `/en/role/<slug>/`, а русский «Роли» — нет.
 */
import { describe, expect, test } from "bun:test";
import { isNavActive } from "../src/lib/site";

const BASE = "/vacancy-map/";

describe("isNavActive", () => {
  test("карта активна только на самом корне", () => {
    expect(isNavActive("", "/vacancy-map/", BASE)).toBe(true);
    expect(isNavActive("", "/vacancy-map/vacancy/", BASE)).toBe(false);
    expect(isNavActive("", "/vacancy-map/role/", BASE)).toBe(false);
  });

  test("раздел остаётся активным на вложенных страницах", () => {
    expect(isNavActive("vacancy/", "/vacancy-map/vacancy/", BASE)).toBe(true);
    expect(isNavActive("vacancy/", "/vacancy-map/vacancy/139695811/", BASE)).toBe(true);
    expect(isNavActive("role/", "/vacancy-map/role/analitik/", BASE)).toBe(true);
  });

  test("чужой раздел не подсвечивается", () => {
    expect(isNavActive("city/", "/vacancy-map/company/", BASE)).toBe(false);
    expect(isNavActive("graph/", "/vacancy-map/", BASE)).toBe(false);
  });

  test("корень без базы: снимок локального превью", () => {
    expect(isNavActive("", "/", "/")).toBe(true);
    expect(isNavActive("edd/", "/eda/", "/")).toBe(false);
    expect(isNavActive("eda/", "/eda/", "/")).toBe(true);
  });
});

describe("isNavActive — английская версия", () => {
  test("английская карта — это /en/, а не корень", () => {
    expect(isNavActive("", "/vacancy-map/en/", BASE, "en")).toBe(true);
    expect(isNavActive("", "/vacancy-map/", BASE, "en")).toBe(false);
    expect(isNavActive("", "/vacancy-map/en/", BASE, "ru")).toBe(false);
  });

  test("английский раздел остаётся активным на вложенных страницах", () => {
    expect(isNavActive("role/", "/vacancy-map/en/role/analitik/", BASE, "en")).toBe(true);
    expect(isNavActive("vacancy/", "/vacancy-map/en/vacancy/139695811/", BASE, "en")).toBe(true);
  });

  test("русский пункт не подсвечивается на английской странице", () => {
    expect(isNavActive("role/", "/vacancy-map/en/role/", BASE, "ru")).toBe(false);
    expect(isNavActive("role/", "/vacancy-map/role/", BASE, "en")).toBe(false);
  });
});
