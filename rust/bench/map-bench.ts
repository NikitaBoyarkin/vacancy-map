/**
 * Рабочая нагрузка карты: то, что пересчитывается на каждый кадр зума/пана —
 * проекция кадра, гексагоны плотности и раскладка подписей.
 *
 *   node --experimental-strip-types --import /tmp/ts-register.mjs rust/bench/map-bench.ts
 */
import { readFileSync } from "node:fs";
import {
  hexbins,
  labelLimit,
  layoutLabels,
  projectFrame,
  radius,
  salaryColor,
  type LabelCity,
  type MapMeta,
  type Point,
} from "../../src/lib/map-render.ts";

type Snapshot = {
  cities: string[][];
  vacancies: (string | number)[][];
};

const snapshot: Snapshot = JSON.parse(readFileSync("public/assets/vacancies.json", "utf8"));
const meta: MapMeta = JSON.parse(readFileSync("public/assets/map-meta.json", "utf8"));

/** Города с координатами и числом вакансий — как их собирает `map.ts`. */
const counts = new Map<number, number>();
for (const row of snapshot.vacancies) {
  const city = row[2] as number;
  counts.set(city, (counts.get(city) ?? 0) + 1);
}

const cities: LabelCity[] = [];
const points: Point[] = [];
for (const [index, count] of counts) {
  const [name, , lng, lat, median] = snapshot.cities[index] as [
    string,
    number,
    number,
    number,
    number | null,
  ];
  cities.push({ name, x: lng, y: lat, count, median: typeof median === "number" ? median : null });
  for (let i = 0; i < count; i += 1) points.push([lng, lat]);
}

const FRAMES = [
  { w: 1400, h: 900 },
  { w: 900, h: 700 },
  { w: 420, h: 800 },
];
const SIDES = [28, 24, 13, 8, 5];

const reps = Number(process.argv[2] ?? 1);
let sink = 0;

// Каждый кадр = проекция + гексагоны + подписи, по слоям density/salary.
const start = performance.now();
for (let round = 0; round < reps; round += 1) {
  for (const size of FRAMES) {
    const frame = projectFrame(meta, size);
    const bins5 = hexbins(
      points.map(([lng, lat]) => frame.project(lng, lat)),
      5,
    );
    sink += bins5.length;
    for (const side of SIDES) {
      sink += hexbins(bins5.map((bin) => [bin.x, bin.y] as Point), side).length;
    }
    for (const mode of ["density", "salary"] as const) {
      sink += layoutLabels(cities, { width: size.w, height: size.h, mode, limit: labelLimit(size.w) })
        .length;
    }
    for (const city of cities) sink += radius(city.count) + salaryColor(city.median).length;
  }
}
const perFrame = (performance.now() - start) / (FRAMES.length * reps);
console.log(`points=${points.length} cities=${cities.length} sink=${sink} ${perFrame.toFixed(2)} ms/frame`);
