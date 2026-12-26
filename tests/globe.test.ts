/**
 * 3D-глобус: ортографическая проекция, обратная проекция, зум города и разбор
 * упакованной гекс-сетки суши.
 *
 * Проверки — на настоящем `public/assets/globe-land.json` и снимке
 * `vacancies.json`: синтетика не покажет, что все 68 городов России попадают
 * на видимую полусферу стартового вида и что в сетке есть Россия.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import {
  buildGlobeMesh,
  createGlobeView,
  decodeGlobeLandBytes,
  fitZoomForPoints,
  llToVec,
  lonDelta,
  normalizeLon,
  type GlobeLandPayload,
} from "../src/lib/globe";

const FRAME = { w: 1000, h: 800 };
const DEFAULT_CENTER = { lon: 99.82, lat: 61.525 };

interface Snapshot {
  cities: ReadonlyArray<readonly [string, number, number, ...unknown[]]>;
  vacancies: ReadonlyArray<readonly [number, string, number, number, number, ...unknown[]]>;
}

const SNAPSHOT: Snapshot = JSON.parse(
  readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
);

describe("createGlobeView — ортографическая проекция", () => {
  const view = createGlobeView({ ...DEFAULT_CENTER, zoom: 1 }, FRAME);

  test("центр сферы проецируется в центр кадра на глубине 1", () => {
    const p = view.project(DEFAULT_CENTER.lon, DEFAULT_CENTER.lat);
    expect(p.x).toBeCloseTo(FRAME.w / 2, 6);
    expect(p.y).toBeCloseTo(FRAME.h / 2, 6);
    expect(p.depth).toBeCloseTo(1, 6);
  });

  test("север выше центра, восток правее, обратная сторона за горизонтом", () => {
    const north = view.project(DEFAULT_CENTER.lon, DEFAULT_CENTER.lat + 10);
    expect(north.y).toBeLessThan(FRAME.h / 2);
    expect(north.depth).toBeGreaterThan(0);

    const east = view.project(DEFAULT_CENTER.lon + 10, DEFAULT_CENTER.lat);
    expect(east.x).toBeGreaterThan(FRAME.w / 2);
    expect(east.depth).toBeGreaterThan(0);

    const antipode = view.project(DEFAULT_CENTER.lon + 180, -DEFAULT_CENTER.lat);
    expect(antipode.depth).toBeLessThan(0);
  });

  test("zoom умножает радиус, не сдвигая центр", () => {
    const near = createGlobeView({ ...DEFAULT_CENTER, zoom: 1 }, FRAME);
    const far = createGlobeView({ ...DEFAULT_CENTER, zoom: 4 }, FRAME);
    expect(far.R).toBeCloseTo(near.R * 4, 6);
    expect(far.cx).toBe(near.cx);
    expect(far.cy).toBe(near.cy);
    const a = near.project(DEFAULT_CENTER.lon + 5, DEFAULT_CENTER.lat);
    const b = far.project(DEFAULT_CENTER.lon + 5, DEFAULT_CENTER.lat);
    expect(b.x - far.cx).toBeCloseTo((a.x - near.cx) * 4, 6);
  });

  test("обратная проекция возвращает широту и долготу видимой точки", () => {
    for (const [lon, lat] of [
      [DEFAULT_CENTER.lon, DEFAULT_CENTER.lat],
      [DEFAULT_CENTER.lon + 12, DEFAULT_CENTER.lat - 7],
      [DEFAULT_CENTER.lon - 20, DEFAULT_CENTER.lat + 5],
    ]) {
      const point = view.project(lon, lat);
      expect(point.depth).toBeGreaterThan(0);
      const back = view.unproject(point.x, point.y);
      expect(back).not.toBeNull();
      expect(back!.lon).toBeCloseTo(lon, 4);
      expect(back!.lat).toBeCloseTo(lat, 4);
    }
  });

  test("мимо диска шара — null, а не выдуманная точка", () => {
    expect(view.unproject(-50, -50)).toBeNull();
    expect(view.unproject(FRAME.w + 100, FRAME.h / 2)).toBeNull();
  });

  test("все города снимка видны на стартовом кадре России", () => {
    const start = createGlobeView({ ...DEFAULT_CENTER, zoom: 1 }, FRAME);
    const hidden = SNAPSHOT.cities.filter((city) => {
      const p = start.project(Number(city[2]), Number(city[1]));
      return p.depth <= 0.02;
    });
    expect(hidden).toEqual([]);
  });

  test("единичный вектор лежит на сфере", () => {
    for (const [lon, lat] of [[0, 0], [37.6, 55.7], [-122, -33], [180, 80]]) {
      const [x, y, z] = llToVec(lon, lat);
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
    }
  });

  test("нормализация долготы и кратчайшая дуга через 180°", () => {
    expect(normalizeLon(190)).toBeCloseTo(-170, 6);
    expect(normalizeLon(-190)).toBeCloseTo(170, 6);
    expect(lonDelta(179, -179)).toBeCloseTo(2, 6);
    expect(lonDelta(-179, 179)).toBeCloseTo(-2, 6);
  });
});

describe("fitZoomForPoints — кадр города по ядру облака", () => {
  test("Москва: зум в пределах разумного и не упирается в потолок", () => {
    const moscowIndex = SNAPSHOT.cities.findIndex((city) => city[0] === "Москва");
    const city = SNAPSHOT.cities[moscowIndex];
    const points = SNAPSHOT.vacancies
      .filter((row) => row[2] === moscowIndex)
      .map((row) => [Number(row[4]), Number(row[3])] as const);
    const zoom = fitZoomForPoints(Number(city[2]), Number(city[1]), points, {
      w: 1440,
      h: 900,
    });
    expect(zoom).not.toBeNull();
    expect(zoom!).toBeGreaterThan(100);
    expect(zoom!).toBeLessThan(640);
  });

  test("одна точка не вырывается из-за выброса: ядро режет 2 %", () => {
    const points: Array<[number, number]> = [];
    for (let i = 0; i < 50; i += 1) points.push([37.6 + i * 0.002, 55.7 + i * 0.001]);
    points.push([120, 55.7]);
    const zoom = fitZoomForPoints(37.6, 55.7, points, { w: 1000, h: 800 });
    expect(zoom).not.toBeNull();
    // Без отсечения выброса x-размах стал бы 82° и дал бы зум меньше 1;
    // с ядром это сотни-тысячи (в `map.ts` потолок 640), но не бесконечность.
    expect(zoom!).toBeGreaterThan(100);
    expect(zoom!).toBeLessThan(2000);
  });

  test("пустое облако — null, а не деление на ноль", () => {
    expect(fitZoomForPoints(37.6, 55.7, [], { w: 1000, h: 800 })).toBeNull();
  });
});

describe("globe-land.json — гекс-сетка суши", () => {
  const payload = JSON.parse(
    readFileSync(new URL("../public/assets/globe-land.json", import.meta.url), "utf8"),
  ) as GlobeLandPayload;
  const raw = inflateSync(Buffer.from(payload.data, "base64"));
  const land = decodeGlobeLandBytes(new Uint8Array(raw), payload);
  const mesh = buildGlobeMesh(land);

  test("ячеек тысячи, у каждой 6 вершин и валидный ключ региона", () => {
    expect(land.cellCount).toBeGreaterThan(1000);
    expect(land.cellCount).toBe(payload.cells);
    expect(land.vertsPerCell).toBe(6);
    expect(land.lons.length).toBe(land.cellCount * 6);
    expect(land.lats.length).toBe(land.cellCount * 6);
    expect(land.cellKeys.length).toBe(land.cellCount);
    for (const key of land.cellKeys) expect(key < land.keys.length).toBe(true);
  });

  test("все вершины в широтном поясе карты и в диапазоне долгот", () => {
    for (let i = 0; i < land.lats.length; i += 1) {
      expect(land.lats[i]).toBeGreaterThanOrEqual(-62);
      expect(land.lats[i]).toBeLessThanOrEqual(86);
      expect(land.lons[i]).toBeGreaterThanOrEqual(-180);
      expect(land.lons[i]).toBeLessThanOrEqual(180);
    }
  });

  test("Россия есть: сотни ячеек, в том числе у Москвы", () => {
    let ru = 0;
    let nearMoscow = false;
    for (let cell = 0; cell < land.cellCount; cell += 1) {
      if (land.cellKeys[cell] !== 1) continue;
      ru += 1;
      const start = cell * 6;
      let lon = 0;
      let lat = 0;
      for (let k = 0; k < 6; k += 1) {
        lon += land.lons[start + k];
        lat += land.lats[start + k];
      }
      lon /= 6;
      lat /= 6;
      if (Math.abs(lon - 37.6) < 2 && Math.abs(lat - 55.7) < 2) nearMoscow = true;
    }
    expect(ru).toBeGreaterThan(300);
    expect(nearMoscow).toBe(true);
  });

  test("центроиды ячеек — единичные векторы, а не нули", () => {
    for (let cell = 0; cell < mesh.cellCount; cell += 1) {
      const length = Math.hypot(mesh.cellX[cell], mesh.cellY[cell], mesh.cellZ[cell]);
      expect(length).toBeCloseTo(1, 4);
    }
  });
});
