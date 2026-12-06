/**
 * Правила просмотра графа: граф не уезжает за кадр, Enter ходит по совпадениям.
 *
 * Тест держит то, что иначе проверяется только руками в браузере: на 704
 * листьях сцену легко «потерять» одним резким перетаскиванием.
 */
import { describe, expect, test } from "bun:test";
import { clampPan, nextMatchIndex } from "../src/lib/graph-view";

describe("clampPan", () => {
  test("при масштабе 1 мир ровно по кадру, но жест не заперт", () => {
    // Допуск — четверть кадра в каждую сторону: перетаскивание отзывается,
    // а сцена не теряется.
    expect(clampPan(120, -80, 1, 900, 700)).toEqual({ tx: 120, ty: -80 });
    expect(clampPan(9999, -9999, 1, 900, 700)).toEqual({ tx: 225, ty: -175 });
  });

  test("уменьшенный мир остаётся целиком внутри кадра", () => {
    // k = 0.5 → мир 450×350 в кадре 900×700: допустимо от 0 до 450 / 350.
    expect(clampPan(-100, 9999, 0.5, 900, 700)).toEqual({ tx: 0, ty: 350 });
    expect(clampPan(9999, -1, 0.5, 900, 700)).toEqual({ tx: 450, ty: 0 });
  });

  test("увеличенный мир не открывает пустую полосу по краю", () => {
    // k = 2 → мир 1800×1400, допуск 225 / 175:
    // tx в [900 - 1800 - 225, 225] = [-1125, 225], ty в [-875, 175].
    expect(clampPan(9999, -9999, 2, 900, 700)).toEqual({ tx: 225, ty: -875 });
    expect(clampPan(-5000, 9999, 2, 900, 700).tx).toBe(-1125);
    expect(clampPan(-300, 0, 2, 900, 700).tx).toBe(-300);
  });

  test("битые числа не ломают вид", () => {
    expect(clampPan(Number.NaN, Number.POSITIVE_INFINITY, 1.5, 800, 600)).toEqual({
      tx: 0,
      ty: 0,
    });
  });
});

describe("nextMatchIndex", () => {
  test("первый Enter открывает первое совпадение", () => {
    expect(nextMatchIndex(-1, 3, 1)).toBe(0);
  });

  test("идёт по кругу вперёд и назад", () => {
    expect(nextMatchIndex(0, 3, 1)).toBe(1);
    expect(nextMatchIndex(2, 3, 1)).toBe(0);
    expect(nextMatchIndex(0, 3, -1)).toBe(2);
  });

  test("пустой список и мусорный текущий индекс не центрируют ничего", () => {
    expect(nextMatchIndex(-1, 0, 1)).toBe(-1);
    expect(nextMatchIndex(99, 2, 1)).toBe(0);
    expect(nextMatchIndex(99, 2, -1)).toBe(1);
    expect(nextMatchIndex(Number.NaN, 2, 1)).toBe(0);
  });
});
