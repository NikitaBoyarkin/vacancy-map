/**
 * Подсветка текущего раздела в меню — одна функция на две поверхности.
 *
 * Пункты рисуют полоса `<noscript>` в шапке и панель `SiteSidebar.astro`.
 * Сравнение путей у них общее (`isNavActive`), и именно поэтому оно стоит
 * тестом: разъехавшиеся копии дали бы «Карта» подсвеченной на странице
 * вакансии, а карту — без подсветки.
 *
 * Границы: карта живёт в `/vacancy-map/`, поэтому адрес без базы не совпадает
 * ни с одним пунктом; составный раздел (`/role/<slug>/`) остаётся «Ролями».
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
