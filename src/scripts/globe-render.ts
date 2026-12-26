/**
 * Рисование ортографического глобуса на Canvas 2D.
 *
 * Без WebGL, three.js и тайлов: океан — радиальный градиент, суша — гекс-сетка
 * из `globe-land.json` (вершины поворачиваются той же матрицей, что и марки),
 * градусная сетка каждые 20°, светотень и кант. Рисуется только когда есть
 * изменения (`draw` зовёт `map.ts` по dirty-флагу), поэтому кадр не тратит
 * время на простое.
 */

import type { GlobeMesh } from "../lib/globe";
import type { GlobeView } from "../lib/globe";

export const HEX_CELL_ANGLE_RAD = Math.PI / 180;

export interface RGB {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const TAU = Math.PI * 2;

function parseColor(input: string, fallback: RGB): RGB {
  const value = input.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(value);
  if (hex) {
    const raw = hex[1];
    if (raw.length === 3 || raw.length === 4) {
      const r = parseInt(raw[0] + raw[0], 16);
      const g = parseInt(raw[1] + raw[1], 16);
      const b = parseInt(raw[2] + raw[2], 16);
      return { r, g, b };
    }
    if (raw.length === 6 || raw.length === 8) {
      return {
        r: parseInt(raw.slice(0, 2), 16),
        g: parseInt(raw.slice(2, 4), 16),
        b: parseInt(raw.slice(4, 6), 16),
      };
    }
  }
  const rgb = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(value);
  if (rgb) return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) };
  return fallback;
}

const rgba = (color: RGB, alpha: number): string =>
  `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${alpha})`;
const rgb = (color: RGB): string => rgba(color, 1);

function mix(a: RGB, b: RGB, t: number): RGB {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  };
}

function shade(color: RGB, factor: number): RGB {
  const target = factor >= 0 ? { r: 255, g: 255, b: 255 } : { r: 0, g: 0, b: 0 };
  return mix(color, target, Math.abs(factor));
}

interface Palette {
  sea: RGB;
  land: RGB;
  otherLand: RGB;
  border: RGB;
  warm: RGB;
}

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string): RGB =>
    parseColor(css.getPropertyValue(name), parseColor(fallback, { r: 128, g: 128, b: 128 }));
  const sea = read("--map-sea", "#1a1d23");
  const land = read("--map-land", "#2c313a");
  const border = read("--map-border", "#3e4452");
  const warm = read("--data-warm", "#ffb84d");
  return { sea, land, otherLand: mix(sea, land, 0.55), border, warm };
}

/** Один кадр глобуса. `canvas` уже должен иметь размер `w·dpr × h·dpr`. */
export function drawGlobe(
  canvas: HTMLCanvasElement,
  view: GlobeView,
  mesh: GlobeMesh | null,
  dpr: number,
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = view.width;
  const h = view.height;
  const { cx, cy, R } = view;
  const palette = readPalette();
  const covers = R > Math.hypot(w / 2, h / 2) + 8;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  // 1. Ореол вокруг шара (тёплое кольцо, как у референса).
  if (!covers) {
    const halo = ctx.createRadialGradient(cx, cy, R * 0.94, cx, cy, R * 1.06);
    halo.addColorStop(0, rgba(palette.warm, 0.26));
    halo.addColorStop(1, rgba(palette.warm, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.06, 0, TAU);
    ctx.fill();
  }

  // 2. Океан: радиальный градиент от верхнего левого блика к тёмному краю.
  const ocean = ctx.createRadialGradient(
    cx - R * 0.35,
    cy - R * 0.4,
    Math.max(2, R * 0.06),
    cx,
    cy,
    R * 1.02,
  );
  ocean.addColorStop(0, rgb(shade(palette.sea, 0.12)));
  ocean.addColorStop(0.55, rgb(palette.sea));
  ocean.addColorStop(1, rgb(shade(palette.sea, -0.28)));
  ctx.fillStyle = ocean;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.fill();

  // 3. Градусная сетка каждые 20°: линии за горизонтом рвутся, не сплющиваясь.
  ctx.strokeStyle = rgba(palette.border, 0.42);
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  // Меридианы: точки вдоль широты.
  const trace = (lon: number, latFrom: number, latTo: number) => {
    const steps = Math.max(4, Math.ceil(Math.abs(latTo - latFrom) / 4));
    let penDown = false;
    for (let step = 0; step <= steps; step += 1) {
      const lat = latFrom + ((latTo - latFrom) * step) / steps;
      const point = view.project(lon, lat);
      if (point.depth <= 0.005) {
        penDown = false;
        continue;
      }
      if (!penDown) {
        ctx.moveTo(point.x, point.y);
        penDown = true;
      } else ctx.lineTo(point.x, point.y);
    }
  };
  // Широтные круги: точки вдоль долготы.
  const traceLat = (lat: number) => {
    let penDown = false;
    for (let lon = -180; lon <= 180; lon += 5) {
      const point = view.project(lon, lat);
      if (point.depth <= 0.005) {
        penDown = false;
        continue;
      }
      if (!penDown) {
        ctx.moveTo(point.x, point.y);
        penDown = true;
      } else ctx.lineTo(point.x, point.y);
    }
  };
  for (let lat = -60; lat <= 80; lat += 20) traceLat(lat);
  for (let lon = -180; lon < 180; lon += 20) trace(lon, -60, 84);
  ctx.stroke();

  // 4. Суша: гекс-ячейки из упакованной сетки. Вселенная и Россия — две
  //    заливки, чтобы фокус карты читался, а остальной мир не спорил.
  if (mesh) {
    const worldPath = new Path2D();
    const russiaPath = new Path2D();
    const { vertexX, vertexY, vertexZ, cellX, cellY, cellZ, cellKeys } = mesh;
    const lambda = (view.lon * Math.PI) / 180;
    const phi = (view.lat * Math.PI) / 180;
    const cl = Math.cos(lambda);
    const sl = Math.sin(lambda);
    const cp = Math.cos(phi);
    const sp = Math.sin(phi);
    const perCell = mesh.verticesPerCell;
    const scratchX = new Float64Array(perCell);
    const scratchY = new Float64Array(perCell);
    const scratchD = new Float64Array(perCell);
    const clippedX = new Float64Array(perCell + 2);
    const clippedY = new Float64Array(perCell + 2);
    const clippedD = new Float64Array(perCell + 2);
    const screenX = new Float64Array(perCell + 2);
    const screenY = new Float64Array(perCell + 2);
    const margin = 24;

    for (let cell = 0; cell < mesh.cellCount; cell += 1) {
      // Центроид за горизонтом — ячейка целиком сзади, кроме краевых.
      const mx = cellX[cell];
      const my = cellY[cell];
      const mz = cellZ[cell];
      const mxc = mx * cl + my * sl;
      const mdepth = sp * mz + cp * mxc;
      if (mdepth < -0.06) continue;

      let allFront = true;
      let anyFront = false;
      const start = cell * perCell;
      for (let k = 0; k < perCell; k += 1) {
        const vx = vertexX[start + k];
        const vy = vertexY[start + k];
        const vz = vertexZ[start + k];
        const xc = vx * cl + vy * sl;
        const ys = -vx * sl + vy * cl;
        const yn = cp * vz - sp * xc;
        const depth = sp * vz + cp * xc;
        scratchX[k] = ys;
        scratchY[k] = yn;
        scratchD[k] = depth;
        if (depth < 0) allFront = false;
        else anyFront = true;
      }
      if (!anyFront) continue;

      let count = 0;
      if (allFront) {
        for (let k = 0; k < perCell; k += 1) {
          clippedX[k] = scratchX[k];
          clippedY[k] = scratchY[k];
          clippedD[k] = scratchD[k];
        }
        count = perCell;
      } else {
        // Sutherland–Hodgman по полуплоскости depth ≥ 0 (см. globe-canvas.md §3).
        for (let k = 0; k < perCell; k += 1) {
          const j = (k + 1) % perCell;
          const ax = scratchX[k];
          const ay = scratchY[k];
          const ad = scratchD[k];
          const bx = scratchX[j];
          const by = scratchY[j];
          const bd = scratchD[j];
          const ain = ad >= 0;
          const bin = bd >= 0;
          if (ain) {
            clippedX[count] = ax;
            clippedY[count] = ay;
            clippedD[count] = ad;
            count += 1;
          }
          if (ain !== bin) {
            const t = ad / (ad - bd);
            let px = ax + (bx - ax) * t;
            let py = ay + (by - ay) * t;
            const len = Math.hypot(px, py) || 1;
            px /= len;
            py /= len;
            clippedX[count] = px;
            clippedY[count] = py;
            clippedD[count] = 0;
            count += 1;
          }
        }
        if (count < 3) continue;
      }

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let k = 0; k < count; k += 1) {
        const sx = cx + clippedX[k] * R;
        const sy = cy - clippedY[k] * R;
        screenX[k] = sx;
        screenY[k] = sy;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
      // Отсечение по экрану ДО записи в Path2D: на глубоком зуме вершины
      // далёких ячеек лежат в сотнях тысяч пикселей и в путь попадать не должны.
      if (maxX < -margin || minX > w + margin || maxY < -margin || minY > h + margin) continue;

      const target = cellKeys[cell] === 1 ? russiaPath : worldPath;
      target.moveTo(screenX[0], screenY[0]);
      for (let k = 1; k < count; k += 1) target.lineTo(screenX[k], screenY[k]);
      target.closePath();
    }

    const cellPx = R * HEX_CELL_ANGLE_RAD;
    ctx.fillStyle = rgb(palette.otherLand);
    ctx.fill(worldPath, "nonzero");
    ctx.fillStyle = rgb(palette.land);
    ctx.fill(russiaPath, "nonzero");

    // Тонкая сетка-зазор читается на кадре страны и не превращается в частокол
    // на городском зуме, где ячейка уже больше десятков пикселей.
    if (cellPx >= 2.0 && cellPx <= 90) {
      ctx.strokeStyle = rgba(palette.border, cellPx < 5 ? 0.28 : 0.42);
      ctx.lineWidth = Math.max(0.4, Math.min(1.1, cellPx * 0.06));
      ctx.stroke(worldPath);
      ctx.stroke(russiaPath);
    }
  }

  // 5. Светотень и кант шара.
  if (!covers) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.clip();
    const light = ctx.createRadialGradient(
      cx - R * 0.35,
      cy - R * 0.42,
      R * 0.04,
      cx,
      cy,
      R * 1.02,
    );
    light.addColorStop(0, "rgba(255,255,255,0.08)");
    light.addColorStop(0.5, "rgba(255,255,255,0)");
    light.addColorStop(0.86, "rgba(0,0,0,0)");
    light.addColorStop(1, "rgba(0,0,0,0.43)");
    ctx.fillStyle = light;
    ctx.fillRect(cx - R - 2, cy - R - 2, R * 2 + 4, R * 2 + 4);
    ctx.restore();

    ctx.strokeStyle = rgba(palette.border, 0.85);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.stroke();
  }
}
