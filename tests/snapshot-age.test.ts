/**
 * Возраст снимка — подпись «5 дней назад» и порог «устарел».
 *
 * Считается по календарным дням, а не по часам: снимок 08.12, открытый 13.12
 * в 09:00, — это пять дней, хотя прошло 4 суток и 15 часов. Ошибка на день
 * здесь не косметика: порог в два дня решает, покраснеет подпись или нет,
 * а покрасневшая подпись — единственный видимый признак того, что ночная
 * сборка не прошла (09–12.12 так и было).
 */
import { describe, expect, test } from "bun:test";
import { ageInDays, snapshotDay, STALE_AFTER_DAYS } from "../src/lib/snapshot-age";

describe("snapshotDay", () => {
  test("дата снимка разбирается в номер дня", () => {
    expect(snapshotDay("2026-12-13")).toBe(Date.UTC(2026, 11, 13));
  });

  test("битая дата — null, а не NaN", () => {
    expect(snapshotDay("")).toBeNull();
    expect(snapshotDay("13.12.2026")).toBeNull();
    expect(snapshotDay("2026-12")).toBeNull();
  });
});

describe("ageInDays", () => {
  test("снимок сегодня — ноль", () => {
    expect(ageInDays("2026-12-13", new Date(2026, 11, 13, 9, 40))).toBe(0);
  });

  test("вчерашний снимок утром — один день, а не ноль", () => {
    expect(ageInDays("2026-12-12", new Date(2026, 11, 13, 9, 40))).toBe(1);
  });

  test("пропуск 09–12.12 на снимке 08.12 — пять дней", () => {
    const days = ageInDays("2026-12-08", new Date(2026, 11, 13, 10, 5));
    expect(days).toBe(5);
    expect(days! >= STALE_AFTER_DAYS).toBe(true);
  });

  test("порог устаревания — два дня: вчера ещё норма, позавчера нет", () => {
    expect(ageInDays("2026-12-12", new Date(2026, 11, 13, 10, 0))! < STALE_AFTER_DAYS).toBe(true);
    expect(ageInDays("2026-12-11", new Date(2026, 11, 13, 10, 0))! >= STALE_AFTER_DAYS).toBe(true);
  });

  test("переход на летнее время не сдвигает счёт", () => {
    // 2026-03-29 в Москве — обычные сутки; в часовых поясах с DST разница
    // между календарными полуночами остаётся целым числом дней.
    expect(ageInDays("2026-03-28", new Date(2026, 2, 30, 12, 0))).toBe(2);
  });

  test("будущая дата возвращается отрицательной, а не нулём", () => {
    expect(ageInDays("2026-12-14", new Date(2026, 11, 13, 10, 0))).toBe(-1);
  });

  test("битая дата — null", () => {
    expect(ageInDays("unknown", new Date(2026, 11, 13))).toBeNull();
  });
});
