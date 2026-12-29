/**
 * Отложенные вакансии: один список на карту, страницу вакансии и шапку.
 * Здесь проверяется только чистый слой (`src/lib/saved.ts`): разбор мусора из
 * localStorage, сериализация и переключение без потери порядка.
 */
import { describe, expect, test } from "bun:test";
import {
  SAVED_KEY,
  filterSaved,
  hasSaved,
  parseSaved,
  serializeSaved,
  toggleSaved,
} from "../src/lib/saved";

describe("отложенные вакансии", () => {
  test("ключ тот же, что у шортлиста карты", () => {
    expect(SAVED_KEY).toBe("vacancy-map.saved.v1");
  });

  test("разбор: только конечные числа, без дублей, мусор не роняет", () => {
    expect(parseSaved("[140260641, 140073106, 140260641]")).toEqual([
      140260641, 140073106,
    ]);
    expect(parseSaved('[1, "2", null, true, 3.5, 1e999]')).toEqual([1, 3.5]);
    expect(parseSaved("not json")).toEqual([]);
    expect(parseSaved("{}")).toEqual([]);
    expect(parseSaved(null)).toEqual([]);
  });

  test("сериализация и переключение сохраняют порядок", () => {
    expect(serializeSaved([2, 1, 2])).toBe("[2,1]");
    const initial = [10, 20];
    expect(hasSaved(initial, 20)).toBe(true);
    expect(toggleSaved(initial, 30)).toEqual([10, 20, 30]);
    expect(toggleSaved(initial, 10)).toEqual([20]);
    // исходный массив не мутируется
    expect(initial).toEqual([10, 20]);
    expect(parseSaved(serializeSaved([30, 10]))).toEqual([30, 10]);
  });

  test("исчезнувшие из снимка id отбрасываются: счётчик не считает призраков", () => {
    const valid = new Set([10, 30]);
    expect(filterSaved([10, 20, 30, 99], valid)).toEqual([10, 30]);
    expect(filterSaved([20, 99], valid)).toEqual([]);
    expect(filterSaved([], valid)).toEqual([]);
  });
});
