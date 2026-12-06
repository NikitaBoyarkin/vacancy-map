/**
 * Состояние просмотра графа: чистые функции для пан/зума и поиска.
 *
 * Модуль ничего не знает про DOM и SVG: сюда приходят числа, отсюда — числа.
 * Поэтому правила («граф нельзя утащить за кадр», «Enter идёт по совпадениям
 * по кругу») проверяются bun-тестом, а не глазами в браузере, — тот же приём,
 * что у `filters.ts` и `sort.ts`.
 */

export interface Pan {
  tx: number;
  ty: number;
}

/** Насколько можно вытащить мир за кадр: четверть кадра. Меньше — жест
 *  «не отвечает», больше — сцена теряется. */
const EDGE_SLACK = 0.25;

/**
 * Не дать утащить граф за пределы сцены.
 *
 * `tx`/`ty` — смещение группы в мировых единицах, `k` — масштаб: точка мира
 * `p` попадает в кадр `p * k + t`. Правило одного измерения:
 *
 *  - мир меньше кадра (`span < size`) — держим его целиком внутри, иначе
 *    вокруг графа появляется пустое поле, которое читается как «граф пропал»;
 *  - мир больше кадра — край мира не заходит глубже четверти кадра: пустой
 *    сцены не бывает, но перетаскивание остаётся отзывчивым.
 *
 * При `k = 1` мир ровно по кадру, поэтому смещение ограничено четвертью: вся
 * карта и так видна, но жест не выглядит сломанным.
 */
export function clampPan(tx: number, ty: number, k: number, worldW: number, worldH: number): Pan {
  const fit = (value: number, span: number, size: number) => {
    if (!Number.isFinite(value) || !Number.isFinite(span) || span <= 0) return 0;
    const slack = size * EDGE_SLACK;
    if (span < size) {
      // Мир меньше кадра: держим его целиком внутри — без пустого поля.
      return Math.min(size - span, Math.max(0, value));
    }
    // Мир больше кадра: край мира не заходит внутрь, пустой полосы не бывает.
    return Math.min(slack, Math.max(size - span - slack, value));
  };

  return {
    tx: fit(tx, worldW * k, worldW),
    ty: fit(ty, worldH * k, worldH),
  };
}

/**
 * Следующий индекс в списке совпадений по кругу.
 *
 * `current` = -1 значит «ещё не выбирали»: первый Enter открывает первое
 * совпадение, а не второе. При пустом списке возвращается -1 — вызывающий код
 * не должен центрировать ничего.
 */
export function nextMatchIndex(current: number, total: number, step: number): number {
  if (!Number.isFinite(total) || total <= 0) return -1;
  const size = Math.floor(total);
  const dir = step < 0 ? -1 : 1;
  const from = Number.isFinite(current) ? Math.floor(current) : -1;
  if (from < 0 || from >= size) return dir < 0 ? size - 1 : 0;
  return (from + dir + size) % size;
}
