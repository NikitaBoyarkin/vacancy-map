/**
 * Математика 3D-глобуса и разбор гекс-сетки суши — без DOM и без canvas.
 *
 * Вид — ортографическая проекция единичной сферы: точка хранится как
 * направление из широты/долготы, поворачивается на (lon, lat) взгляда и
 * проецируется в пиксель кадра. Глубина `depth > 0` — передняя полусфера;
 * задняя не рисуется и не ловит курсор. `zoom` умножает радиус шара, поэтому
 * городской кадр — это тот же вид, только шар стал больше экрана.
 *
 * Контракт с `src/scripts/map.ts`:
 *   - `createGlobeView({lon, lat, zoom}, {w, h})` → проектор с `k = zoom`,
 *     чтобы остальные модули карты читали масштаб как раньше;
 *   - `fitZoomForPoints` считает зум города по ядру облака в касательной
 *     плоскости (радианы), а не по прямоугольнику мира Меркатора;
 *   - `decodeGlobeLandBytes` разбирает `public/assets/globe-land.json`
 *     (zlib+base64 → varint-дельты вершин → ключ региона на ячейку).
 */

export interface GlobeState {
  readonly lon: number;
  readonly lat: number;
  readonly zoom: number;
}

export interface GlobeFrame {
  readonly w: number;
  readonly h: number;
}

export interface GlobePoint {
  readonly x: number;
  readonly y: number;
  readonly depth: number;
}

export interface LonLat {
  readonly lon: number;
  readonly lat: number;
}

export interface GlobeView extends GlobeState {
  /** Псевдоним zoom: карта читает масштаб как `view.k`. */
  readonly k: number;
  readonly cx: number;
  readonly cy: number;
  readonly R: number;
  readonly baseR: number;
  readonly width: number;
  readonly height: number;
  project(lon: number, lat: number): GlobePoint;
  unproject(px: number, py: number): LonLat | null;
}

export const BASE_RADIUS_SHARE = 0.46;
export const MIN_ZOOM = 0.55;
export const MAX_ZOOM = 640;

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Долгота в −180…180 (полуоткрытый интервал). */
export function normalizeLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

export function clampLat(lat: number): number {
  return Math.max(-85, Math.min(85, lat));
}

export function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

/** Кратчайшая разность долгот `to - from`, градусы со знаком. */
export function lonDelta(from: number, to: number): number {
  let delta = (to - from) % 360;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;
  return delta;
}

/** Единичный вектор из широты и долготы (радианы на входе). */
export function llToVec(lon: number, lat: number): [number, number, number] {
  const phi = lat * RAD;
  const lambda = lon * RAD;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lambda), cosPhi * Math.sin(lambda), Math.sin(phi)];
}

/** Радиус шара «весь глобус» для frame. */
export function baseRadius(frame: GlobeFrame): number {
  return Math.min(frame.w, frame.h) * BASE_RADIUS_SHARE;
}

/**
 * Ортографический вид. Формула та же, что в `references/globe-canvas.md`:
 * сначала поворот вокруг оси Z на долготу взгляда, затем наклон на широту.
 */
export function createGlobeView(state: GlobeState, frame: GlobeFrame): GlobeView {
  const width = frame.w;
  const height = frame.h;
  const cx = width / 2;
  const cy = height / 2;
  const baseR = baseRadius(frame);
  const R = Math.max(baseR * state.zoom, 0.001);
  const lon = normalizeLon(state.lon);
  const lat = clampLat(state.lat);
  const lambda = lon * RAD;
  const phi = lat * RAD;
  const cl = Math.cos(lambda);
  const sl = Math.sin(lambda);
  const cp = Math.cos(phi);
  const sp = Math.sin(phi);

  return {
    lon,
    lat,
    zoom: state.zoom,
    k: state.zoom,
    cx,
    cy,
    R,
    baseR,
    width,
    height,
    project(lng: number, lt: number): GlobePoint {
      const p = lt * RAD;
      const l = lng * RAD;
      const cosP = Math.cos(p);
      const xc = cosP * Math.cos(l - lambda);
      const ys = cosP * Math.sin(l - lambda);
      const yn = cp * Math.sin(p) - sp * xc;
      const depth = sp * Math.sin(p) + cp * xc;
      return { x: cx + ys * R, y: cy - yn * R, depth };
    },
    unproject(px: number, py: number): LonLat | null {
      const x = (px - cx) / R;
      const y = -(py - cy) / R;
      const rr = x * x + y * y;
      if (rr > 1) return null;
      const z = Math.sqrt(Math.max(0, 1 - rr));
      // обратный наклон (φ), затем обратный поворот (λ)
      const xc = z * cp - y * sp;
      const wz = z * sp + y * cp;
      const wx = xc * cl - x * sl;
      const wy = xc * sl + x * cl;
      const length = Math.hypot(wx, wy, wz) || 1;
      const latOut = Math.asin(Math.max(-1, Math.min(1, wz / length))) * DEG;
      const lonOut = Math.atan2(wy, wx) * DEG;
      return { lon: lonOut, lat: latOut };
    },
  };
}

/** Точно ли точка на передней полусфере (с небольшим запасом от горизонта). */
export function isVisible(view: GlobeView, lon: number, lat: number, margin = 0.02): boolean {
  return view.project(lon, lat).depth > margin;
}

/** Дельта в пикселях на градус поворота при текущем радиусе. */
export function degreesPerPixel(view: GlobeView): number {
  return DEG / Math.max(view.R, 1);
}

/**
 * Зум, при котором ядро облака (2–98 % по осям касательной плоскости) входит
 * в кадр с запасом. Возвращает `null` для пустого облака.
 *
 * Касательные координаты в радианах: `dx = Δλ·cos φ`, `dy = Δφ`. При малых
 * углах ортографическая проекция масштабирует их на R, поэтому требование к
 * R — `min(w/(spanX·padding), h/(spanY·padding))`. Пол — 0.09° на ось, как
 * `Math.max(…, 0.25)` в прежнем `zoomToCity`: одна координатная куча не
 * превращается в планету.
 */
export function fitZoomForPoints(
  lonCenter: number,
  latCenter: number,
  points: ReadonlyArray<readonly [number, number]>,
  frame: GlobeFrame,
  options: { trim?: number; padding?: number; minSpanRad?: number } = {},
): number | null {
  if (!points.length) return null;
  const trim = options.trim ?? 0.02;
  const padding = options.padding ?? 1.35;
  const minSpan = options.minSpanRad ?? (0.09 * RAD);
  const cosLat = Math.max(Math.cos(latCenter * RAD), 0.08);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [lon, lat] of points) {
    xs.push(lonDelta(lonCenter, lon) * RAD * cosLat);
    ys.push((lat - latCenter) * RAD);
  }
  xs.sort((a, b) => a - b);
  ys.sort((a, b) => a - b);
  const q = (values: number[], p: number): number => {
    const index = Math.min(values.length - 1, Math.max(0, Math.round(p * (values.length - 1))));
    return values[index];
  };
  const spanX = Math.max(q(xs, 1 - trim) - q(xs, trim), minSpan);
  const spanY = Math.max(q(ys, 1 - trim) - q(ys, trim), minSpan);
  const radius = Math.min(frame.w / (spanX * padding), frame.h / (spanY * padding));
  if (!Number.isFinite(radius) || radius <= 0) return null;
  return radius / Math.max(baseRadius(frame), 0.001);
}

/* ---------- гекс-сетка суши ---------- */

export interface GlobeLandPayload {
  readonly encoding?: string;
  readonly quant?: number;
  readonly vertsPerCell?: number;
  readonly cells?: number;
  readonly keys?: readonly string[];
  readonly data: string;
}

export interface GlobeLand {
  readonly cellCount: number;
  readonly vertsPerCell: number;
  readonly quant: number;
  readonly keys: readonly string[];
  readonly lons: Float32Array;
  readonly lats: Float32Array;
  readonly cellKeys: Uint8Array;
}

function readVarint(bytes: Uint8Array, cursor: { at: number }): number {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (cursor.at >= bytes.length) throw new Error("globe-land: varint оборван");
    const byte = bytes[cursor.at++];
    value |= (byte & 0x7f) << shift;
    if (byte < 0x80) return value;
    shift += 7;
    if (shift > 35) throw new Error("globe-land: varint переполнен");
  }
}

/**
 * Синхронный разбор распакованных байтов `globe-land`. Формат:
 *   u8 версия (1), varint nCells, u8 vertsPerCell,
 *   nCells*vertsPerCell пар zigzag varint (dlon, dlat) в единицах 1/quant,
 *   nCells байт ключа региона.
 */
export function decodeGlobeLandBytes(
  bytes: Uint8Array,
  meta: { quant?: number; keys?: readonly string[]; cells?: number; vertsPerCell?: number } = {},
): GlobeLand {
  const cursor = { at: 0 };
  const version = bytes[cursor.at++];
  if (version !== 1) throw new Error(`globe-land: неизвестная версия ${version}`);
  const cellCount = readVarint(bytes, cursor);
  const vertsPerCell = bytes[cursor.at++];
  if (meta.cells !== undefined && meta.cells !== cellCount) {
    throw new Error(`globe-land: ячеек ${cellCount}, в мете ${meta.cells}`);
  }
  if (meta.vertsPerCell !== undefined && meta.vertsPerCell !== vertsPerCell) {
    throw new Error(`globe-land: вершин ${vertsPerCell}, в мете ${meta.vertsPerCell}`);
  }
  if (!(vertsPerCell > 0) || cellCount <= 0) throw new Error("globe-land: пустая сетка");
  const quant = meta.quant ?? 1000;
  const total = cellCount * vertsPerCell;
  const lons = new Float32Array(total);
  const lats = new Float32Array(total);
  let qlon = 0;
  let qlat = 0;
  for (let index = 0; index < total; index += 1) {
    const zlon = readVarint(bytes, cursor);
    const zlat = readVarint(bytes, cursor);
    qlon += (zlon >>> 1) ^ -(zlon & 1);
    qlat += (zlat >>> 1) ^ -(zlat & 1);
    lons[index] = qlon / quant;
    lats[index] = qlat / quant;
  }
  if (cursor.at + cellCount > bytes.length) throw new Error("globe-land: нет ключей ячеек");
  const cellKeys = bytes.slice(cursor.at, cursor.at + cellCount);
  for (let index = 0; index < cellKeys.length; index += 1) {
    if (cellKeys[index] >= (meta.keys?.length ?? 2)) {
      throw new Error(`globe-land: ключ ${cellKeys[index]} вне списка регионов`);
    }
  }
  return {
    cellCount,
    vertsPerCell,
    quant,
    keys: meta.keys ?? ["world", "ru"],
    lons,
    lats,
    cellKeys,
  };
}

/** zlib+base64 → готовая сетка. Работает в браузере и в Bun (DecompressionStream). */
export async function inflateGlobeLand(payload: GlobeLandPayload): Promise<GlobeLand> {
  const binary = atob(payload.data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
  const buffer = await new Response(stream).arrayBuffer();
  return decodeGlobeLandBytes(new Uint8Array(buffer), payload);
}

export interface GlobeMesh {
  readonly cellCount: number;
  readonly verticesPerCell: number;
  readonly vertexX: Float32Array;
  readonly vertexY: Float32Array;
  readonly vertexZ: Float32Array;
  readonly cellX: Float32Array;
  readonly cellY: Float32Array;
  readonly cellZ: Float32Array;
  readonly cellKeys: Uint8Array;
  readonly keys: readonly string[];
}

/** Векторы вершин и нормированные центроиды ячеек — считаются один раз. */
export function buildGlobeMesh(land: GlobeLand): GlobeMesh {
  const vertexCount = land.cellCount * land.vertsPerCell;
  const vertexX = new Float32Array(vertexCount);
  const vertexY = new Float32Array(vertexCount);
  const vertexZ = new Float32Array(vertexCount);
  for (let index = 0; index < vertexCount; index += 1) {
    const [x, y, z] = llToVec(land.lons[index], land.lats[index]);
    vertexX[index] = x;
    vertexY[index] = y;
    vertexZ[index] = z;
  }
  const cellX = new Float32Array(land.cellCount);
  const cellY = new Float32Array(land.cellCount);
  const cellZ = new Float32Array(land.cellCount);
  for (let cell = 0; cell < land.cellCount; cell += 1) {
    let sx = 0;
    let sy = 0;
    let sz = 0;
    const start = cell * land.vertsPerCell;
    for (let k = 0; k < land.vertsPerCell; k += 1) {
      sx += vertexX[start + k];
      sy += vertexY[start + k];
      sz += vertexZ[start + k];
    }
    const length = Math.hypot(sx, sy, sz) || 1;
    cellX[cell] = sx / length;
    cellY[cell] = sy / length;
    cellZ[cell] = sz / length;
  }
  return {
    cellCount: land.cellCount,
    verticesPerCell: land.vertsPerCell,
    vertexX,
    vertexY,
    vertexZ,
    cellX,
    cellY,
    cellZ,
    cellKeys: land.cellKeys,
    keys: land.keys,
  };
}
