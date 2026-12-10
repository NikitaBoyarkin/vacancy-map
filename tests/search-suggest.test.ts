/**
 * Правила выпадающего списка поиска: сколько строк и куда уходит стрелка.
 * Тест держит то, что глазами не проверить: зацикливание и границы.
 */
import { describe, expect, test } from "bun:test";
import { SUGGEST_LIMIT, nextIndex, optionId, suggestions } from "../src/lib/search-suggest";

describe("выпадающий список поиска", () => {
  test("показывает верх списка и считает остаток", () => {
    const items = Array.from({ length: 20 }, (_, index) => index);
    const { shown, more } = suggestions(items);
    expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(shown.length).toBe(SUGGEST_LIMIT);
    expect(more).toBe(20 - SUGGEST_LIMIT);
  });

  test("когда помещается всё, остатка нет", () => {
    expect(suggestions([1, 2]).more).toBe(0);
    expect(suggestions([]).shown).toEqual([]);
    expect(suggestions([]).more).toBe(0);
  });

  test("нелепый предел не ломает список", () => {
    expect(suggestions([1, 2, 3], 0).shown).toEqual([]);
    expect(suggestions([1, 2, 3], -5).shown).toEqual([]);
    expect(suggestions([1, 2, 3], 2.7).shown).toEqual([1, 2]);
  });

  test("стрелка вниз идёт по кругу, вверх — с начала на конец", () => {
    expect(nextIndex(-1, 1, 3)).toBe(0);
    expect(nextIndex(0, 1, 3)).toBe(1);
    expect(nextIndex(2, 1, 3)).toBe(0);
    expect(nextIndex(-1, -1, 3)).toBe(2);
    expect(nextIndex(0, -1, 3)).toBe(2);
    expect(nextIndex(1, -1, 3)).toBe(0);
  });

  test("пустой список стрелкой не выбирается", () => {
    expect(nextIndex(-1, 1, 0)).toBe(-1);
    expect(nextIndex(0, 1, 0)).toBe(-1);
  });

  test("id строки стабилен по индексу", () => {
    expect(optionId("search-result", 3)).toBe("search-result-3");
  });
});
