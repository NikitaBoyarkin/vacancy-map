/**
 * Марки вакансий на настоящем снимке: слипания не остаётся ни на одном зуме.
 *
 * Чистая раскладка проверяется в `map-render.test.ts` на синтетике. Здесь —
 * то, что синтетика не покажет: 729 вакансий снимка, из которых 94 стоят на
 * одной координате центра Москвы. До этой правки городской кадр Москвы давал
 * 14 761 касание (487 марок, 30 % пар), и увидеть это можно было только глазами
 * в браузере.
 *
 * Масштабы взяты те, на которых карта реально живёт: стартовый кадр России
 * (≈2.5), `CITY_ZOOM` (3.4), середина, `POINT_ZOOM` из прежней реализации (26),
 * городской кадр Москвы (до 2026-12-20 — 126) и предел (140), затем предел
 * 640 после перехода кадра города на ядро облака (2–98 %). Сдвиг и слияние
 * считаются от
 * экранных координат, поэтому кадр задаётся одним масштабом `k`: сдвиг кадра
 * не меняет расстояний.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  MARKER_ABSORB_MAX,
  MARKER_GAP,
  layoutMarkers,
  projectFrame,
  type MarkerPoint,
} from "../src/lib/map-render";

interface Snapshot {
  cities: ReadonlyArray<readonly [string, number, number, ...unknown[]]>;
  vacancies: ReadonlyArray<readonly [number, string, number, number, number, ...unknown[]]>;
}

interface Meta {
  width: number;
  height: number;
  lonMin: number;
  lonMax: number;
  latMin: number;
  latMax: number;
  mercTop: number;
  mercBottom: number;
  wrapLon?: boolean;
}

const SNAPSHOT: Snapshot = JSON.parse(
  readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
);
const META: Meta = JSON.parse(
  readFileSync(new URL("../public/assets/map-meta.json", import.meta.url), "utf8"),
);

/** Марки на кадре: мировые координаты × масштаб. `k` — единственный параметр кадра. */
function marks(k: number): MarkerPoint[] {
  const world = projectFrame(META, { w: 1, h: 1 }).world;
  return SNAPSHOT.vacancies.map((row) => {
    const [x, y] = world(row[4], row[3]);
    return { key: `p:${row[0]}`, x: x * k, y: y * k };
  });
}

/** Пары, которые касаются: `dist < r1 + r2 + MARKER_GAP`. */
function touching(markers: ReadonlyArray<{ x: number; y: number; r: number }>): number {
  let pairs = 0;
  for (let i = 0; i < markers.length; i += 1) {
    for (let j = i + 1; j < markers.length; j += 1) {
      const distance = Math.hypot(markers[i].x - markers[j].x, markers[i].y - markers[j].y);
      if (distance < markers[i].r + markers[j].r + MARKER_GAP) pairs += 1;
    }
  }
  return pairs;
}

describe("layoutMarkers на снимке 729 вакансий", () => {
  for (const k of [2.5, 3.4, 8, 12, 26, 60, 126, 140, 320, 619, 640]) {
    test(`масштаб ${k}: ни одна пара марок не касается`, () => {
      const points = marks(k);
      const markers = layoutMarkers(points);

      expect(touching(markers)).toBe(0);
      expect(markers.reduce((total, mark) => total + mark.keys.length, 0)).toBe(points.length);
      // Ни один ключ не потерян и не задвоен: карта и список — одно множество.
      const keys = markers.flatMap((mark) => mark.keys);
      expect(new Set(keys).size).toBe(points.length);
      // Кружок не больше предела: иначе он закрывал бы полстраны.
      for (const mark of markers) expect(mark.r).toBeLessThanOrEqual(22);
    });
  }

  test("городской кадр Москвы: точки не стопка, а точки и кружки с числом", () => {
    const markers = layoutMarkers(marks(126));
    const singles = markers.filter((mark) => mark.keys.length === 1).length;
    const clusters = markers.filter((mark) => mark.keys.length > 1).length;

    // До правки: 487 марок, все одиночные, 14 761 касание. После: часть
    // вакансий остаётся отдельными точками, остальные собираются в кружки.
    expect(markers.length).toBeLessThan(487);
    expect(singles).toBeGreaterThan(100);
    expect(clusters).toBeGreaterThan(10);
    // Самая большая кучка — центр Москвы, где у 94 вакансий одна координата.
    const biggest = [...markers].sort((a, b) => b.keys.length - a.keys.length)[0];
    expect(biggest.keys.length).toBeGreaterThan(40);
  });

  test("Москва: кружок — это своя кучка плюс не больше MARKER_ABSORB_MAX", () => {
    const index = SNAPSHOT.cities.findIndex((city) => city[0] === "Москва");
    const world = projectFrame(META, { w: 1, h: 1 }).world;
    const points = SNAPSHOT.vacancies
      .filter((row) => row[2] === index)
      .map((row) => {
        const [x, y] = world(row[4], row[3]);
        return { key: `p:${row[0]}`, x: x * 126, y: y * 126 };
      });
    const markers = layoutMarkers(points);

    expect(touching(markers)).toBe(0);
    expect(markers.reduce((total, mark) => total + mark.keys.length, 0)).toBe(points.length);

    // Кружок не съедает город: без потолка роста одна марка забирала 373 из
    // 487 вакансий, а вокруг стояли пустые точки. Сейчас самая большая — это
    // центр Москвы (одна координата у сотни вакансий) плюс соседи: меньше
    // половины города и на порядок меньше, чем было.
    const biggest = Math.max(...markers.map((mark) => mark.keys.length));
    expect(biggest).toBeLessThan(points.length / 2);
    // И точек всё-таки изрядно: слой показывает вакансии, а не только
    // плотность.
    expect(markers.filter((mark) => mark.keys.length === 1).length).toBeGreaterThan(15);
    expect(MARKER_ABSORB_MAX).toBeLessThan(points.length / 4);
  });

  test("ключи в группе идут по алфавиту: раскладка не зависит от порядка входа", () => {
    const points = marks(126);
    const forward = layoutMarkers(points);
    const backward = layoutMarkers([...points].reverse());
    expect(backward).toEqual(forward);
    for (const mark of forward) {
      expect([...mark.keys]).toEqual([...mark.keys].sort());
    }
  });
});
