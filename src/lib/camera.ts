/**
 * Камера карты без d3: колесо, панорама указателем, пинч, перелёт и
 * ограничения — тот же контракт, что раньше давал `d3.zoom`.
 *
 * Смысл отдельного модуля: 19 КБ gz d3 на критическом пути ради одной
 * камеры и нескольких join'ов. Здесь — только математика камеры, без DOM-
 * запросов: элемент приходит снаружи, координаты берутся из его рамки.
 *
 * Модель — как у d3: экран = мир · k + (x, y). `Transform.apply` — это
 * `[wx * k + x, wy * k + y]`.
 */

export interface Transform {
  readonly k: number;
  readonly x: number;
  readonly y: number;
  apply(point: readonly [number, number]): [number, number];
}

export function transform(k: number, x: number, y: number): Transform {
  return {
    k,
    x,
    y,
    apply: ([wx, wy]) => [wx * k + x, wy * k + y],
  };
}

export const identity = (): Transform => transform(1, 0, 0);

export type Box = [[number, number], [number, number]];

const clamp = (value: number, min: number, max: number) =>
  value < min ? min : value > max ? max : value;

/**
 * Держит кадр внутри мира — дословный порт `constrain` из d3-zoom: если мир
 * уже кадра по оси, он центрируется, иначе кадр прижимается к его краю.
 */
export function constrain(t: Transform, extent: Box, world: Box): Transform {
  const [[vx0, vy0], [vx1, vy1]] = extent;
  const [[wx0, wy0], [wx1, wy1]] = world;
  const dx0 = (vx0 - t.x) / t.k - wx0;
  const dx1 = (vx1 - t.x) / t.k - wx1;
  const dy0 = (vy0 - t.y) / t.k - wy0;
  const dy1 = (vy1 - t.y) / t.k - wy1;
  // Кадр шире мира — мир центрируется; иначе кадр прижимается к краю.
  const tx = (dx1 > dx0 ? (dx0 + dx1) / 2 : Math.min(0, dx0) || Math.max(0, dx1)) * t.k;
  const ty = (dy1 > dy0 ? (dy0 + dy1) / 2 : Math.min(0, dy0) || Math.max(0, dy1)) * t.k;
  return tx || ty ? transform(t.k, t.x + tx, t.y + ty) : t;
}

/** Зум вокруг точки кадра: мир под `[px, py]` остаётся под ней. */
export function scaleAround(t: Transform, k: number, [px, py]: [number, number]): Transform {
  const ratio = k / t.k;
  return transform(k, px - (px - t.x) * ratio, py - (py - t.y) * ratio);
}

export interface CameraOptions {
  element: Element;
  /** Кадр (экран) в пикселях: обычно `[[0,0],[width,height]]`. */
  extent: () => Box;
  /** Пределы масштаба — пересчитываются на resize. */
  scaleExtent: () => [number, number];
  /** Мир, за который камера не уезжает. */
  translateExtent: () => Box;
  onStart?: () => void;
  onZoom: (t: Transform) => void;
  onEnd?: () => void;
}

export interface Camera {
  get(): Transform;
  /** Поставить кадр: без `constrain` (программный кадр законен за краем мира). */
  apply(t: Transform): void;
  /** Перелёт: `duration` мс, плавное приближение по масштабу. */
  fly(target: Transform, duration: number, done?: () => void): void;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function createCamera(options: CameraOptions): Camera {
  const { element } = options;
  let current = identity();
  let frame = 0;
  let pointers = new Map<number, [number, number]>();
  let gesture:
    | { kind: "pan"; start: Transform; from: [number, number] }
    | { kind: "pinch"; start: Transform; mid: [number, number]; dist: number }
    | null = null;

  const local = (event: { clientX: number; clientY: number }): [number, number] => {
    const rect = element.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };

  /** Ограничения: масштаб — в пределы, кадр — в мир. Один вход для всех жестов. */
  const settle = (t: Transform): Transform => {
    const [min, max] = options.scaleExtent();
    const k = clamp(t.k, min, max);
    const scaled = k === t.k ? t : scaleAround(t, k, [
      options.extent()[0][0] + (options.extent()[1][0] - options.extent()[0][0]) / 2,
      options.extent()[0][1] + (options.extent()[1][1] - options.extent()[0][1]) / 2,
    ]);
    return constrain(scaled, options.extent(), options.translateExtent());
  };

  const emit = (t: Transform) => {
    const next = settle(t);
    current = next;
    options.onZoom(next);
    return next;
  };

  /* Программный кадр (`apply`, финал перелёта) идёт без `constrain`: стартовый
   * кадр карты намеренно показывает полосу за правым краем мира (Тихий океан),
   * и прижимание к миру сдвигало бы «Всю Россию» на 145 px. Ровно так же вёл
   * себя `d3-zoom`: `zoom.transform` не ограничивает, ограничивают только
   * жесты. */
  const commit = (t: Transform) => {
    current = t;
    options.onZoom(t);
    return t;
  };

  /* ---------- колесо ---------- */

  const wheel = (event: WheelEvent) => {
    event.preventDefault();
    // Дельта — как у d3: строка за строкой, страница за страницей или пиксели;
    // `ctrlKey` приходит от тачпада при щипке и потому считается сильнее.
    const unit = event.deltaMode === 1 ? 0.05 : event.deltaMode ? 1 : 0.002;
    const delta = -event.deltaY * unit * (event.ctrlKey ? 10 : 1);
    if (!delta) return;
    const [min, max] = options.scaleExtent();
    emit(scaleAround(current, clamp(current.k * 2 ** delta, min, max), local(event)));
  };
  element.addEventListener("wheel", wheel as EventListener, { passive: false });

  /* ---------- указатели: панорама и пинч ---------- */

  const distances = () => {
    const [a, b] = [...pointers.values()];
    return {
      mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as [number, number],
      dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1,
    };
  };

  const begin = () => {
    const points = [...pointers.values()];
    if (points.length === 1) {
      gesture = { kind: "pan", start: current, from: points[0] };
    } else if (points.length >= 2) {
      const { mid, dist } = distances();
      gesture = { kind: "pinch", start: current, mid, dist };
    } else {
      gesture = null;
    }
  };

  const down = (event: PointerEvent) => {
    // Правая и средняя кнопки не панорамируют: контекстное меню остаётся меню.
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (!pointers.size) options.onStart?.();
    pointers.set(event.pointerId, local(event));
    begin();
  };

  const move = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, local(event));
    if (!gesture) begin();

    if (gesture?.kind === "pan" && pointers.size === 1) {
      const point = [...pointers.values()][0];
      emit(
        transform(
          gesture.start.k,
          gesture.start.x + point[0] - gesture.from[0],
          gesture.start.y + point[1] - gesture.from[1]
        )
      );
      return;
    }

    if (pointers.size >= 2) {
      // Второй палец мог лечь позже первого — тогда жест начинается с этой пары.
      if (gesture?.kind !== "pinch") {
        const { mid, dist } = distances();
        gesture = { kind: "pinch", start: current, mid, dist };
      }
      const { mid, dist } = distances();
      const [min, max] = options.scaleExtent();
      const k = clamp((gesture.start.k * dist) / gesture.dist, min, max);
      // Мир под стартовой серединой пальцев остаётся под текущей серединой.
      const wx = (gesture.mid[0] - gesture.start.x) / gesture.start.k;
      const wy = (gesture.mid[1] - gesture.start.y) / gesture.start.k;
      emit(transform(k, mid[0] - wx * k, mid[1] - wy * k));
    }
  };

  const up = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (!pointers.size) {
      gesture = null;
      options.onEnd?.();
      return;
    }
    // Остался палец — панорама продолжается от того места, где камера стоит.
    begin();
  };

  /* Нажатие — на самой карте, движение и отпускание — на `window`: так панорама
   * не обрывается за краем холста (как было у d3-drag). `setPointerCapture`
   * здесь не годится: он переадресует `pointerup` контейнеру, и `click` после
   * него приходит на карту, а не на марку — марки перестают открываться. */
  element.addEventListener("pointerdown", down as EventListener);
  window.addEventListener("pointermove", move as EventListener);
  window.addEventListener("pointerup", up as EventListener);
  window.addEventListener("pointercancel", up as EventListener);

  /* ---------- перелёт ---------- */

  const stop = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
  };

  const fly = (target: Transform, duration: number, done?: () => void) => {
    stop();
    const from = current;
    const to = target;
    const start = performance.now();
    options.onStart?.();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / Math.max(1, duration));
      const e = easeInOut(t);
      // Масштаб интерполируется геометрически: иначе на длинном перелёте
      // середина пути уезжает в мир, которого не видно ни в начале, ни в конце.
      const k = from.k * (to.k / from.k) ** e;
      const x = from.x + (to.x - from.x) * e;
      const y = from.y + (to.y - from.y) * e;
      current = transform(k, x, y);
      options.onZoom(current);
      if (t < 1) {
        frame = requestAnimationFrame(step);
      } else {
        frame = 0;
        commit(to);
        options.onEnd?.();
        done?.();
      }
    };
    frame = requestAnimationFrame(step);
  };

  return {
    get: () => current,
    apply(t) {
      stop();
      commit(transform(t.k, t.x, t.y));
    },
    fly,
  };
}
