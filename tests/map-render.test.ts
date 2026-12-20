/**
 * Чистые функции карты: проекция, радиус, шкала вилки, гексагон и подписи.
 *
 * Тест повторяет формулу `toWorld` из `src/scripts/map.ts:156-171` независимо
 * (импортировать `map.ts` нельзя — там canvas и `document`) и проверяет четыре
 * обещания, которые иначе видно только глазами:
 *   - ни один из 81 города не съезжает с подложки больше 0.01 px;
 *   - Москва упирается в предел радиуса и помечается переливом;
 *   - гексагон не теряет и не задваивает точки;
 *   - подпись не пересекает чужое кольцо и другую подпись.
 *
 * Данные — инлайн: снимок 81 города (координаты, число вакансий, медианы) и
 * детерминированное облако 704 точек для сетки. Ни сети, ни файлов.
 */
import { describe, expect, test } from "bun:test";
import {
  HEX_SIDE,
  HEX_SIDE_NARROW,
  LABEL_INSET,
  LABEL_LIMIT_NARROW,
  LABEL_LIMIT_WIDE,
  MARKER_CLUSTER_MAX,
  MARKER_GAP,
  MARKER_RADIUS,
  MARKER_SHIFT_MAX,
  MARKER_SHIFT_WIDE,
  NARROW_WIDTH,
  RADIUS_CAP,
  RADIUS_MIN,
  SALARY_COLORS,
  SALARY_DOMAIN,
  coreBounds,
  hexbins,
  isOverflow,
  labelLimit,
  layoutLabels,
  layoutMarkers,
  markerRadius,
  projectFrame,
  radius,
  salaryColor,
} from "../src/lib/map-render";

/** `public/assets/map-meta.json` как есть: проекция и подложка зафиксированы. */
const META = {
  width: 1000.0,
  height: 657.9,
  lonMin: -180.0,
  lonMax: 180.0,
  latMin: -56.0,
  latMax: 84.0,
  mercTop: 2.9487002390741552,
  mercBottom: -1.1850506905200975,
  wrapLon: false,
  focus: { lonMin: 19.64, lonMax: 180, latMin: 41.19, latMax: 81.86 },
} as const;

/** 81 город снимка: `[широта, долгота]` в порядке `cities` из `vacancies.json`. */
const COORDS: ReadonlyArray<readonly [number, number]> = [
  [55.6642, 37.5987],
  [59.9315, 30.2993],
  [56.8531, 60.6433],
  [55.0188, 82.9339],
  [55.8259, 49.4218],
  [56.2927, 43.9267],
  [56.8439, 53.2138],
  [45.034, 39.0195],
  [58.002, 56.2573],
  [55.1556, 61.445],
  [57.1576, 65.544],
  [51.656, 39.1876],
  [56.1273, 40.3903],
  [54.9936, 73.3669],
  [43.1803, 131.9168],
  [52.2903, 104.2553],
  [48.7615, 44.475],
  [53.282, 50.2565],
  [53.2093, 45.0619],
  [55.37, 37.5779],
  [54.7116, 20.4645],
  [57.6312, 39.841],
  [58.5672, 49.6088],
  [56.882, 35.859],
  [54.8099, 56.0939],
  [55.3532, 86.0644],
  [56.0102, 92.8719],
  [55.8268, 38.0961],
  [55.8268, 38.0961],
  [48.002, 37.8534],
  [42.8955, 47.6293],
  [57.7335, 40.969],
  [55.8758, 37.4453],
  [56.4548, 84.9705],
  [55.4164, 42.5262],
  [59.7516, 30.5969],
  [59.2101, 39.8781],
  [45.045, 41.9961],
  [55.8104, 37.3364],
  [53.4546, 34.4126],
  [54.6353, 39.7223],
  [64.5449, 40.5577],
  [53.2323, 34.3603],
  [55.1192, 36.6439],
  [57.0335, 53.9387],
  [55.9214, 37.6655],
  [55.37, 37.5779],
  [59.6577, 28.2666],
  [54.1857, 45.2264],
  [59.6577, 28.2666],
  [50.2932, 127.5333],
  [57.8109, 28.3431],
  [55.1249, 36.579],
  [56.966, 60.5779],
  [54.1848, 37.6275],
  [43.0219, 44.6582],
  [55.7521, 48.7446],
  [55.8268, 38.0961],
  [51.5666, 46.032],
  [44.9403, 34.0697],
  [56.2384, 43.4616],
  [56.0122, 37.2021],
  [46.9115, 142.7458],
  [58.5367, 31.2712],
  [54.0173, 38.0744],
  [52.5892, 39.5563],
  [51.8167, 85.8081],
  [51.8167, 85.8081],
  [53.7633, 87.1185],
  [44.4952, 34.1663],
  [53.3332, 83.6672],
  [55.6091, 38.09],
  [53.4879, 49.3103],
  [52.9715, 36.0877],
  [50.5693, 36.5896],
  [55.8206, 52.0663],
  [51.7227, 36.1771],
  [55.6161, 51.9198],
  [56.1072, 47.4558],
  [52.7283, 41.4421],
  [62.0327, 129.75],
];

/** Вакансий в городе — в том же порядке. Сумма 704. */
const COUNTS: readonly number[] = [
  468, 68, 17, 12, 10, 10, 8, 6, 6, 4, 4, 4, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
  1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1,
];

/** Медиана вилки города (`cities[4]`), `null` — вилку назвали меньше трёх раз. */
const MEDIANS: ReadonlyArray<number | null> = [
  200000, 158200, 97462, 113000, 161025, 124300, 64975, null, 259750, 113000, null, null, null,
  101700, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
  null, null, null, null,
];

/** Названия городов — в том же порядке: они задают текст и порядок подписей. */
const NAMES: readonly string[] = [
  "Москва",
  "Санкт-Петербург",
  "Екатеринбург",
  "Новосибирск",
  "Казань",
  "Нижний Новгород",
  "Ижевск",
  "Краснодар",
  "Пермь",
  "Челябинск",
  "Тюмень",
  "Воронеж",
  "Владимир",
  "Омск",
  "Владивосток",
  "Иркутск",
  "Волгоград",
  "Самара",
  "Пенза",
  "Подольск (Московская область)",
  "Калининград",
  "Ярославль",
  "Киров (Кировская область)",
  "Тверь",
  "Уфа",
  "Кемерово",
  "Красноярск",
  "Балашиха (Московская область)",
  "Ногинск (Московская область)",
  "Донецк",
  "Махачкала",
  "Кострома",
  "Химки (Московская область)",
  "Томск",
  "Кулебаки",
  "Колпино",
  "Вологда",
  "Ставрополь",
  "Красногорск (Московская область)",
  "Фокино (Брянская область)",
  "Рязань",
  "Архангельск",
  "Брянск",
  "Калуга",
  "Воткинск",
  "Мытищи (Московская область)",
  "Щербинка (Москва)",
  "Кингисепп",
  "Саранск",
  "Усть-Луга",
  "Благовещенск (Амурская область)",
  "Псков",
  "Обнинск",
  "Верхняя Пышма",
  "Тула",
  "Владикавказ",
  "Иннополис",
  "Щелково (Московская область)",
  "Саратов",
  "Симферополь",
  "Дзержинск (Нижегородская область)",
  "Зеленоград",
  "Южно-Сахалинск",
  "Великий Новгород",
  "Новомосковск (Тульская область)",
  "Липецк",
  "Манжерок",
  "Горно-Алтайск",
  "Новокузнецк",
  "Ялта",
  "Барнаул",
  "Жуковский",
  "Тольятти",
  "Орел",
  "Белгород",
  "Набережные Челны",
  "Курск",
  "Нижнекамск",
  "Новочебоксарск",
  "Тамбов",
  "Якутск",
];

/* ---------- независимая формула `toWorld` (map.ts:154-171) ---------- */

const mercator = (lat: number): number => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));

const worldX = (lng: number): number => {
  const lon = META.wrapLon === false ? lng : lng < 0 ? lng + 360 : lng;
  return ((lon - META.lonMin) / (META.lonMax - META.lonMin)) * META.width;
};

const worldY = (lat: number): number =>
  ((META.mercTop - mercator(lat)) / (META.mercTop - META.mercBottom)) * META.height;

/** Кадр как `fitWorld` в map.ts:201-215: окно фокуса с запасом 6%. */
function expectedFrame(w: number, h: number): { k: number; tx: number; ty: number; screen: (lat: number, lng: number) => readonly [number, number] } {
  const ax = worldX(META.focus.lonMin);
  const bx = worldX(META.focus.lonMax);
  const ay = worldY(META.focus.latMax);
  const by = worldY(META.focus.latMin);
  const spanX = Math.abs(bx - ax) || 1;
  const spanY = Math.abs(by - ay) || 1;
  const k = Math.min(w / (spanX * 1.06), h / (spanY * 1.06));
  const tx = w / 2 - ((ax + bx) / 2) * k;
  const ty = h / 2 - ((ay + by) / 2) * k;
  return { k, tx, ty, screen: (lat, lng) => [worldX(lng) * k + tx, worldY(lat) * k + ty] };
}

describe("projectFrame — проекция совпадает с toWorld", () => {
  test("81 город: мировые координаты в пределах 0.01 px", () => {
    const frame = projectFrame(META, { w: 1000, h: 620 });
    for (const [lat, lng] of COORDS) {
      const [wx, wy] = frame.world(lng, lat);
      expect(Math.abs(wx - worldX(lng))).toBeLessThanOrEqual(0.01);
      expect(Math.abs(wy - worldY(lat))).toBeLessThanOrEqual(0.01);
    }
  });

  test("81 город: экран кадра — та же формула с масштабом и сдвигом", () => {
    const frame = projectFrame(META, { w: 1000, h: 620 });
    const expected = expectedFrame(1000, 620);
    expect(frame.k).toBeCloseTo(expected.k, 10);
    expect(frame.tx).toBeCloseTo(expected.tx, 10);
    expect(frame.ty).toBeCloseTo(expected.ty, 10);
    for (const [lat, lng] of COORDS) {
      const [x, y] = frame.project(lng, lat);
      const [wantX, wantY] = expected.screen(lat, lng);
      expect(Math.abs(x - wantX)).toBeLessThanOrEqual(0.01);
      expect(Math.abs(y - wantY)).toBeLessThanOrEqual(0.01);
      expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
    }
  });

  test("другой кадр меняет масштаб, но не мир", () => {
    const small = projectFrame(META, { w: 1000, h: 620 });
    const big = projectFrame(META, { w: 1440, h: 900 });
    const [lat, lng] = COORDS[0];
    expect(big.k).toBeGreaterThan(small.k);
    expect(big.world(lng, lat)).toEqual(small.world(lng, lat));
    const expected = expectedFrame(1440, 900);
    const [x, y] = big.project(lng, lat);
    expect(Math.abs(x - expected.screen(lat, lng)[0])).toBeLessThanOrEqual(0.01);
    expect(Math.abs(y - expected.screen(lat, lng)[1])).toBeLessThanOrEqual(0.01);
  });

  test("Москва в кадре России, а не за его краем", () => {
    const frame = projectFrame(META, { w: 1000, h: 620 });
    const [x, y] = frame.project(COORDS[0][1], COORDS[0][0]);
    expect(x).toBeGreaterThan(0);
    expect(x).toBeLessThan(1000);
    expect(y).toBeGreaterThan(0);
    expect(y).toBeLessThan(620);
  });

  test("без focus кадр — весь мир с запасом 0.92", () => {
    const frame = projectFrame({ ...META, focus: undefined }, { w: 1000, h: 620 });
    const k = Math.min(1000 / META.width, 620 / META.height) * 0.92;
    expect(frame.k).toBeCloseTo(k, 10);
    expect(frame.worldWidth).toBe(1000);
    expect(frame.worldHeight).toBe(657.9);
    const [x, y] = frame.project(-180, 84);
    expect(x).toBeCloseTo(1000 / 2 - 500 * k, 10);
    expect(y).toBeCloseTo(620 / 2 - (657.9 / 2) * k, 10);
  });
});

describe("radius — предел и перелив", () => {
  test("Москва упирается в 26, а 104 вакансии — ещё нет", () => {
    expect(radius(468)).toBe(RADIUS_CAP);
    expect(radius(104)).toBeLessThan(RADIUS_CAP);
    expect(radius(105)).toBe(RADIUS_CAP);
    let boundary = -1;
    for (let n = 1; n < 1000; n += 1) {
      if (isOverflow(n)) {
        boundary = n;
        break;
      }
    }
    expect(boundary).toBe(105);
  });

  test("isOverflow — ровно там, где radius упёрся", () => {
    expect(isOverflow(468)).toBe(true);
    expect(isOverflow(105)).toBe(true);
    expect(isOverflow(104)).toBe(false);
    expect(isOverflow(1)).toBe(false);
  });

  test("снизу клампится в 4, а не в 3.5", () => {
    expect(radius(0)).toBe(RADIUS_MIN);
    expect(radius(1)).toBeCloseTo(5.7, 10);
    expect(radius(-5)).toBe(RADIUS_MIN);
    expect(radius(Number.NaN)).toBe(RADIUS_MIN);
  });

  test("монотонно растёт до капа и дальше не растёт", () => {
    for (let n = 0; n < 104; n += 1) {
      expect(radius(n + 1)).toBeGreaterThanOrEqual(radius(n));
    }
    expect(radius(1_000_000)).toBe(RADIUS_CAP);
    expect(radius(105)).toBe(radius(1_000_000));
  });

  test("радиус — из формулы 3.5 + 2.2·√n до капа", () => {
    expect(radius(6)).toBeCloseTo(3.5 + 2.2 * Math.sqrt(6), 10);
    expect(radius(68)).toBeCloseTo(3.5 + 2.2 * Math.sqrt(68), 10);
  });
});

describe("salaryColor — шкала вилки", () => {
  test("три ступени домена — три цвета", () => {
    expect(salaryColor(SALARY_DOMAIN[0])).toBe(SALARY_COLORS[0]);
    expect(salaryColor(SALARY_DOMAIN[1])).toBe(SALARY_COLORS[1]);
    expect(salaryColor(SALARY_DOMAIN[2])).toBe(SALARY_COLORS[2]);
  });

  test("края клампятся, а не уезжают в тёмный или светлый", () => {
    expect(salaryColor(0)).toBe(SALARY_COLORS[0]);
    expect(salaryColor(79_999)).toBe(SALARY_COLORS[0]);
    expect(salaryColor(320_001)).toBe(SALARY_COLORS[2]);
    expect(salaryColor(1_000_000)).toBe(SALARY_COLORS[2]);
  });

  test("между ступенями — линейная смесь, а не скачок", () => {
    expect(salaryColor(100_000)).toBe("#5ccfb2");
    expect(salaryColor(150_000)).not.toBe(salaryColor(100_000));
    expect(salaryColor(250_000)).not.toBe(salaryColor(320_000));
  });

  test("нет медианы — пустая строка, а не «дёшево»", () => {
    expect(salaryColor(null)).toBe("");
    expect(salaryColor(null)).not.toBe(salaryColor(80_000));
    expect(salaryColor(Number.NaN)).toBe("");
  });

  test("каждый непустой ответ — валидный #rrggbb", () => {
    for (const median of [80_000, 100_000, 212_000, 260_000, 320_000]) {
      expect(salaryColor(median)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe("hexbins — сетка плотности", () => {
  /** Детерминированный ЛКГ: 704 точки облака, без сети и файлов. */
  function cloud(size: number): Array<[number, number]> {
    let seed = 20_261_207;
    const next = (): number => {
      seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
      return seed / 4_294_967_296;
    };
    const points: Array<[number, number]> = [];
    for (let index = 0; index < size; index += 1) {
      points.push([next() * 1000, next() * 620]);
    }
    return points;
  }

  const points = cloud(704);
  const sum = (bins: ReadonlyArray<{ n: number }>): number =>
    bins.reduce((total, bin) => total + bin.n, 0);

  test("704 точки — сумма n равна 704", () => {
    expect(points.length).toBe(704);
    expect(sum(hexbins(points, HEX_SIDE))).toBe(704);
    expect(sum(hexbins(points, HEX_SIDE_NARROW))).toBe(704);
  });

  test("два прогона дают одно и то же число ячеек и те же ячейки", () => {
    const first = hexbins(points, HEX_SIDE);
    const second = hexbins(points, HEX_SIDE);
    expect(second.length).toBe(first.length);
    expect(second).toEqual(first);
  });

  test("порядок входа не важен: ячейки и счётчики те же", () => {
    const forward = hexbins(points, HEX_SIDE);
    const backward = hexbins([...points].reverse(), HEX_SIDE);
    expect(backward).toEqual(forward);
  });

  test("ячейки сидят на решётке и не пустые", () => {
    const stepY = (1.5 * HEX_SIDE) / Math.sqrt(3);
    for (const bin of hexbins(points, HEX_SIDE)) {
      expect(bin.n).toBeGreaterThanOrEqual(1);
      expect(Number.isInteger(bin.n)).toBe(true);
      const rows = bin.y / stepY;
      expect(Math.abs(rows - Math.round(rows))).toBeLessThanOrEqual(1e-9);
    }
  });

  test("пустой вход и нулевая сторона не дают ячеек", () => {
    expect(hexbins([], HEX_SIDE)).toEqual([]);
    expect(hexbins(points, 0)).toEqual([]);
  });
});

/* ---------- раскладка подписей на настоящих 81 городе ---------- */

const FRAME = { w: 1000, h: 620 };
/** Кадр в терминах `layoutLabels`: `width`/`height`, не `w`/`h`. */
const FRAME_OPTIONS = { width: FRAME.w, height: FRAME.h };

/** Города на экране: координаты из проекции, число вакансий и медиана из снимка. */
function screenCities(): Array<{ name: string; x: number; y: number; count: number; median: number | null }> {
  const frame = projectFrame(META, FRAME);
  return COORDS.map(([lat, lng], index) => {
    const [x, y] = frame.project(lng, lat);
    return { name: NAMES[index], x, y, count: COUNTS[index], median: MEDIANS[index] };
  });
}

type Box = { x1: number; y1: number; x2: number; y2: number };

const boxesIntersect = (a: Box, b: Box): boolean =>
  a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;

/** Коробка против круга: расстояние от центра до ближайшей точки коробки. */
const boxHitsCircle = (box: Box, circle: { x: number; y: number; r: number }): boolean => {
  const nx = Math.min(Math.max(circle.x, box.x1), box.x2);
  const ny = Math.min(Math.max(circle.y, box.y1), box.y2);
  const dx = circle.x - nx;
  const dy = circle.y - ny;
  return dx * dx + dy * dy < circle.r * circle.r;
};

describe("layoutLabels — подписи не наезжают", () => {
  test("«плотность»: 12 кандидатов, Москва первая, наездов нет", () => {
    const cities = screenCities();
    const placed = layoutLabels(cities, { ...FRAME_OPTIONS, limit: LABEL_LIMIT_WIDE });
    const named = [...cities]
      .sort((a, b) => b.count - a.count || (a.name < b.name ? -1 : 1))
      .slice(0, LABEL_LIMIT_WIDE);

    expect(placed.length).toBe(11);
    expect(placed.length).toBeLessThanOrEqual(LABEL_LIMIT_WIDE);
    expect(placed[0].name).toBe("Москва");
    expect(placed[0].weight).toBe(600);
    expect(placed[0].text).toBe("Москва · 468");

    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(boxesIntersect(placed[i].box, placed[j].box)).toBe(false);
      }
    }

    const rings = named.map((city) => ({ x: city.x, y: city.y, r: radius(city.count) }));
    for (const label of placed) {
      expect(label.forced).toBe(false);
      for (const ring of rings) {
        expect(boxHitsCircle(label.box, ring)).toBe(false);
      }
      expect(label.box.x1).toBeGreaterThanOrEqual(6);
      expect(label.box.x2).toBeLessThanOrEqual(FRAME.w - 6);
      expect(label.box.y1).toBeGreaterThanOrEqual(6);
      expect(label.box.y2).toBeLessThanOrEqual(FRAME.h - 6);
    }
  });

  test("«вилка»: одинаковые кружки, полый город подписан без числа", () => {
    const cities = screenCities();
    const placed = layoutLabels(cities, { ...FRAME_OPTIONS, limit: LABEL_LIMIT_WIDE, mode: "salary" });

    expect(placed[0].name).toBe("Москва");
    expect(placed[0].text).toBe("Москва · 200 тыс.");
    expect(placed.every((label) => label.ring === 7)).toBe(true);
    for (const label of placed) {
      for (const label2 of placed) {
        if (label === label2) continue;
        expect(boxesIntersect(label.box, label2.box)).toBe(false);
      }
    }

    // Принудительная подпись — единственное исключение из правила о кольцах.
    const dots = cities.map((city) => ({ x: city.x, y: city.y, r: 7 }));
    for (const label of placed) {
      if (label.forced) continue;
      for (const dot of dots) {
        expect(boxHitsCircle(label.box, dot)).toBe(false);
      }
    }
    expect(placed.filter((label) => label.forced).length).toBeLessThanOrEqual(1);
  });

  test("узкий кадр: не больше шести подписей", () => {
    const narrow = projectFrame(META, { w: 520, h: 400 });
    const cities = COORDS.map(([lat, lng], index) => {
      const [x, y] = narrow.project(lng, lat);
      return { name: NAMES[index], x, y, count: COUNTS[index], median: MEDIANS[index] };
    });
    const placed = layoutLabels(cities, { width: 520, height: 400, limit: LABEL_LIMIT_NARROW });
    expect(placed.length).toBeLessThanOrEqual(LABEL_LIMIT_NARROW);
    expect(placed[0].name).toBe("Москва");
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        expect(boxesIntersect(placed[i].box, placed[j].box)).toBe(false);
      }
    }
  });

  test("телефон: подпись остаётся внутри кадра, а не уезжает за кромку", () => {
    for (const { w, h } of [
      { w: 390, h: 844 },
      { w: 360, h: 780 },
    ]) {
      const frame = projectFrame(META, { w, h });
      const cities = COORDS.map(([lat, lng], index) => {
        const [x, y] = frame.project(lng, lat);
        return { name: NAMES[index], x, y, count: COUNTS[index], median: MEDIANS[index] };
      });
      const placed = layoutLabels(cities, { width: w, height: h, limit: LABEL_LIMIT_NARROW });
      expect(placed.length).toBeGreaterThan(0);
      // Пиним сам сдвиг, а не только границы: без `place()` Санкт-Петербург
      // уезжает на `start` (x1 = 69), с ним — центрируется на кромке кадра.
      const spb = placed.find((label) => label.name === "Санкт-Петербург");
      expect(spb).toBeDefined();
      expect(spb!.anchor).toBe("middle");
      expect(Math.abs(spb!.box.x1 - LABEL_INSET)).toBeLessThan(0.01);
      for (const label of placed) {
        expect(label.box.x1).toBeGreaterThanOrEqual(0);
        expect(label.box.x2).toBeLessThanOrEqual(w);
        expect(label.box.y1).toBeGreaterThanOrEqual(0);
        expect(label.box.y2).toBeLessThanOrEqual(h);
      }
    }
  });

  test("порядок городов на входе не меняет результат", () => {
    const cities = screenCities();
    const forward = layoutLabels(cities, { ...FRAME_OPTIONS, limit: LABEL_LIMIT_WIDE });
    const backward = layoutLabels([...cities].reverse(), { ...FRAME_OPTIONS, limit: LABEL_LIMIT_WIDE });
    expect(backward).toEqual(forward);
  });

  test("пустой вход и нулевой лимит — пустая раскладка", () => {
    expect(layoutLabels([], { ...FRAME_OPTIONS })).toEqual([]);
    expect(layoutLabels(screenCities(), { ...FRAME_OPTIONS, limit: 0 })).toEqual([]);
  });

  test("ширина кадра выбирает лимит: 6 до 860, 12 после", () => {
    expect(labelLimit(NARROW_WIDTH)).toBe(LABEL_LIMIT_NARROW);
    expect(labelLimit(500)).toBe(6);
    expect(labelLimit(NARROW_WIDTH + 1)).toBe(LABEL_LIMIT_WIDE);
    expect(labelLimit(1440)).toBe(12);
  });
});

/* ---------- марки вакансий: слипания быть не должно ---------- */

/** Пары марок, которые физически касаются: `dist < r1 + r2 + MARKER_GAP`. */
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

/** Детерминированный ЛКГ: облако точек без сети и файлов. */
function spread(size: number, width = 1000, height = 620): Array<{ key: string; x: number; y: number }> {
  let seed = 20_261_211;
  const next = (): number => {
    seed = (Math.imul(seed, 1_664_525) + 1_013_904_223) >>> 0;
    return seed / 4_294_967_296;
  };
  const points = [];
  for (let index = 0; index < size; index += 1) {
    points.push({ key: `p:${index}`, x: next() * width, y: next() * height });
  }
  return points;
}

describe("layoutMarkers — марки не слипаются", () => {
  test("радиус марки: точка 4.4, кружок 9…22 и не больше", () => {
    expect(markerRadius(1)).toBe(MARKER_RADIUS);
    expect(markerRadius(0)).toBe(MARKER_RADIUS);
    expect(markerRadius(4)).toBeCloseTo(9 + 1.9 * 2, 10);
    expect(markerRadius(94)).toBe(MARKER_CLUSTER_MAX);
    expect(markerRadius(10_000)).toBe(MARKER_CLUSTER_MAX);
  });

  test("точки на расстоянии больше диаметра остаются на своих координатах", () => {
    const points = [];
    for (let row = 0; row < 6; row += 1) {
      for (let column = 0; column < 8; column += 1) {
        points.push({ key: `p:${row * 8 + column}`, x: 60 + column * 40, y: 60 + row * 40 });
      }
    }
    const markers = layoutMarkers(points);
    expect(markers.length).toBe(points.length);
    expect(touching(markers)).toBe(0);
    for (const point of points) {
      expect(markers.some((mark) => mark.x === point.x && mark.y === point.y)).toBe(true);
    }
  });

  test("плотное облако: 704 точки, 0 касаний, сумма ключей сходится", () => {
    const points = spread(704);
    for (const density of [1, 4, 10]) {
      const tight = points.map((point) => ({
        key: point.key,
        x: point.x / density,
        y: point.y / density,
      }));
      const markers = layoutMarkers(tight);
      expect(touching(markers)).toBe(0);
      expect(markers.reduce((total, mark) => total + mark.keys.length, 0)).toBe(points.length);
      const keys = markers.flatMap((mark) => mark.keys).sort();
      expect(keys).toEqual(points.map((point) => point.key).sort());
      for (const mark of markers) expect(mark.r).toBeLessThanOrEqual(MARKER_CLUSTER_MAX);
    }
  });

  test("одинаковые координаты — кружок с числом, а не стопка точек", () => {
    const pile = Array.from({ length: 94 }, (_, index) => ({ key: `p:${index}`, x: 500, y: 300 }));
    const markers = layoutMarkers(pile);
    expect(touching(markers)).toBe(0);
    const biggest = [...markers].sort((a, b) => b.keys.length - a.keys.length)[0];
    expect(biggest.keys.length).toBeGreaterThan(40);
    expect(biggest.r).toBeGreaterThan(MARKER_RADIUS);
    // Все 94 — в раскладке, ни один ключ не потерян и не задвоен.
    expect(markers.reduce((total, mark) => total + mark.keys.length, 0)).toBe(94);
  });

  test("сдвиг не выносит вакансию дальше MARKER_SHIFT_MAX", () => {
    const pile = Array.from({ length: 12 }, (_, index) => ({ key: `p:${index}`, x: 500, y: 300 }));
    for (const mark of layoutMarkers(pile)) {
      // Марка либо на своей координате, либо влилась в чужую: и то и другое
      // не уводит точку дальше кольца сдвига.
      expect(Math.hypot(mark.x - 500, mark.y - 300)).toBeLessThanOrEqual(MARKER_SHIFT_MAX + 1e-9);
    }
  });

  test("зажатая точка отходит не дальше второго эшелона", () => {
    // Решётка через 10.2 px: своё место занято, ближние кольца тоже, остаётся
    // второй эшелон — и он ограничен MARKER_SHIFT_WIDE.
    const points = [];
    for (let row = 0; row < 6; row += 1) {
      for (let column = 0; column < 6; column += 1) {
        points.push({ key: `p:${row * 6 + column}`, x: 300 + column * 10.2, y: 300 + row * 10.2 });
      }
    }
    const markers = layoutMarkers(points);
    expect(touching(markers)).toBe(0);
    for (const mark of markers) {
      const origin = points.find((point) => point.key === mark.key)!;
      expect(Math.hypot(mark.x - origin.x, mark.y - origin.y)).toBeLessThanOrEqual(MARKER_SHIFT_WIDE + 1e-9);
    }
  });

  test("выбранная вакансия — препятствие: марки её не накрывают", () => {
    const points = spread(120, 400, 300);
    const obstacles = [{ x: 200, y: 150, r: 7 }];
    const markers = layoutMarkers(points, { obstacles });
    expect(touching(markers)).toBe(0);
    for (const mark of markers) {
      const distance = Math.hypot(mark.x - 200, mark.y - 150);
      expect(distance).toBeGreaterThanOrEqual(mark.r + 7 + MARKER_GAP);
    }
  });

  test("порядок входа не меняет раскладку", () => {
    const points = spread(300);
    expect(layoutMarkers([...points].reverse())).toEqual(layoutMarkers(points));
  });

  test("пустой вход — пустая раскладка", () => {
    expect(layoutMarkers([])).toEqual([]);
  });
});

describe("coreBounds — кадр города по ядру облака", () => {
  test("крайние точки-выбросы не растягивают кадр", () => {
    const cloud: Array<[number, number]> = [];
    for (let i = 0; i < 98; i += 1) cloud.push([100 + (i % 10), 100 + Math.floor(i / 10)]);
    cloud.push([1000, 100], [100, 1000]);
    const box = coreBounds(cloud);
    expect(box).not.toBeNull();
    // Полный размах — 900 по обеим осям; ядро 2–98 % остаётся в пределах сетки.
    expect(box!.x1 - box!.x0).toBeLessThan(20);
    expect(box!.y1 - box!.y0).toBeLessThan(20);
  });

  test("мало точек — полный размах, а не пустая коробка", () => {
    expect(coreBounds([[0, 0], [10, 20], [5, 7]])).toEqual({ x0: 0, y0: 0, x1: 10, y1: 20 });
  });

  test("одна точка — коробка вырождается в неё, пустой вход — null", () => {
    expect(coreBounds([[7, 9]])).toEqual({ x0: 7, y0: 9, x1: 7, y1: 9 });
    expect(coreBounds([])).toBeNull();
  });

  test("детерминизм и независимость от порядка входа", () => {
    const points: Array<[number, number]> = [
      [4, 1], [9, 8], [2, 6], [7, 3], [5, 5], [1, 9], [8, 2], [3, 7], [6, 4],
    ];
    expect(coreBounds(points)).toEqual(coreBounds([...points].reverse()));
  });
});
