/**
 * Камера карты — чистые функции, которые иначе видно только глазами.
 *
 * `d3-zoom` убран с критического пути (19 КБ gz), и его ограничения —
 * `constrain` и зум вокруг точки — переписаны здесь. Тест держит три
 * обещания, на которых стоит вся карта:
 *   - кадр не уезжает за мир: марки не отрываются от подложки;
 *   - масштаб остаётся в пределах, а точка под курсором не двигается;
 *   - мир уже кадра центрируется, а не прижимается к краю.
 *
 * Ожидания посчитаны на бумаге, а не сняты с реализации: `constrain` —
 * дословный порт `defaultConstrain` из d3-zoom/3.0.1.
 */
import { describe, expect, test } from "bun:test";
import { constrain, scaleAround, transform } from "../src/lib/camera";

const frame = (): [[number, number], [number, number]] => [
  [0, 0],
  [1000, 700],
];
const world = (): [[number, number], [number, number]] => [
  [0, 0],
  [400, 200],
];

describe("transform", () => {
  test("экран = мир · k + (x, y)", () => {
    const t = transform(2, 30, -10);
    expect(t.apply([10, 20])).toEqual([50, 30]);
  });

  test("k = 1 и нулевая трансляция — тождество", () => {
    const t = transform(1, 0, 0);
    expect(t.apply([12.5, -3])).toEqual([12.5, -3]);
  });
});

describe("scaleAround", () => {
  test("точка под курсором остаётся под ним", () => {
    const before = transform(2, -100, -50);
    const point: [number, number] = [340, 210];
    // Мир под курсором: обратная трансформация экрана.
    const worldPoint: [number, number] = [
      (point[0] - before.x) / before.k,
      (point[1] - before.y) / before.k,
    ];
    const after = scaleAround(before, 4, point);
    const screen = after.apply(worldPoint);
    expect(screen[0]).toBeCloseTo(point[0], 6);
    expect(screen[1]).toBeCloseTo(point[1], 6);
    expect(after.k).toBe(4);
  });

  test("зум наружу вокруг центра кадра не двигает центр", () => {
    const before = transform(3, -400, -300);
    const after = scaleAround(before, 2, [500, 350]);
    // Мир под центром кадра: (500 + 400) / 3 = 300; после — тот же.
    expect((500 - after.x) / after.k).toBeCloseTo((500 - before.x) / before.k, 6);
  });
});

describe("constrain", () => {
  test("кадр больше мира по обеим осям — мир центрируется", () => {
    // k=1, мир 400×200, кадр 1000×700: сдвиг = (кадр − мир) / 2.
    const t = constrain(transform(1, 0, 0), frame(), world());
    expect(t.x).toBeCloseTo(300, 6);
    expect(t.y).toBeCloseTo(250, 6);
    expect(t.k).toBe(1);
  });

  test("кадр левее мира — прижимается к левому краю", () => {
    // k=3: видимая часть мира 333 px; мир сдвинут вправо на 200 px, то есть
    // его левый край внутри кадра — камера возвращает его к краю.
    const t = constrain(transform(3, 200, -60), frame(), world());
    expect(t.x).toBe(0);
    // По вертикали мир (600 px) короче кадра (700) — он центрируется.
    expect(t.y).toBeCloseTo(50, 6);
  });

  test("кадр правее мира — прижимается к правому краю", () => {
    // k=3, кадр 1000 px → 333 px мира; мир 400 px. Кадр уехал вправо:
    // правый край мира встаёт вплотную к правому краю кадра.
    const t = constrain(transform(3, -700, -400), frame(), world());
    expect((1000 - t.x) / t.k).toBeCloseTo(400, 6);
    // По вертикали мир снова короче кадра и центрируется: 700 / 2 − 600 / 2.
    expect(t.y).toBeCloseTo(50, 6);
  });

  test("кадр внутри мира не сдвигается", () => {
    // k=4: видимая часть 250×175 мира, мир 400×200. Центр — внутри.
    const inside = transform(4, -200, -100);
    expect(constrain(inside, frame(), world())).toEqual(inside);
  });

  test("масштаб не трогается: ограничение — про положение, не про k", () => {
    const t = constrain(transform(7, 5000, 5000), frame(), world());
    expect(t.k).toBe(7);
  });
});
