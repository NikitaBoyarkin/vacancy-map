/**
 * Крошечный слой над DOM вместо `d3-selection`: создать SVG-узел, поставить
 * атрибут/стиль, обновить keyed-набор.
 *
 * Зачем: `d3-selection` тянет ~4 КБ gz и всю цепочку d3, а страница карты
 * пользуется ровно этими пятью операциями. Здесь они названы явно, и поведение
 * видно в одном месте: `null`/`undefined` снимают атрибут или стиль, как в d3.
 *
 * Данные узла лежат в `__data`, ключ join'а — в `__key`. Обработчики на марках
 * читают данные через `datum(node)`, а не через замыкание: узел переиспользуется,
 * когда меняется город под тем же ключом.
 */

const SVG = "http://www.w3.org/2000/svg";

/** SVG-узел с правильным namespace: `createElement` дал бы HTML-тег. */
export function svgEl<K extends keyof SVGElementTagNameMap>(name: K): SVGElementTagNameMap[K] {
  return document.createElementNS(SVG, name);
}

/** Атрибут: `null`/`undefined` — снять (как `selection.attr` в d3). */
export function attr(node: Element, name: string, value: string | number | null | undefined): void {
  if (value === null || value === undefined) node.removeAttribute(name);
  else node.setAttribute(name, String(value));
}

/** Стиль: `null`/`undefined` — снять; строка — поставить. */
export function style(node: Element | null, name: string, value: string | null | undefined): void {
  if (!(node instanceof HTMLElement || node instanceof SVGElement)) return;
  if (value === null || value === undefined) node.style.removeProperty(name);
  else node.style.setProperty(name, String(value));
}

/** Текст целиком (d3: `.text()`); узел не создаётся, если его нет. */
export function text(node: Element | null, value: string | number): void {
  if (node) node.textContent = String(value);
}

/** Класс-переключатель (d3: `.classed()`). */
export function cls(node: Element | null, name: string, on: boolean): void {
  node?.classList.toggle(name, on);
}

export function datum<T>(node: Element): T {
  return (node as Element & { __data: T }).__data;
}

/**
 * Keyed join без d3: существующие узлы с тем же ключом обновляются, новые
 * создаются и добавляются в конец, лишние удаляются.
 *
 * Порядок узлов не переставляется — ровно как у `selection.join`: карта рисует
 * марки поверх уже стоящих, и стабильный порядок здесь часть картинки.
 */
export function join<T>(
  parent: Element,
  selector: string,
  data: readonly T[],
  keyOf: (value: T) => string,
  create: (value: T) => Element,
  update: (node: Element, value: T) => void
): void {
  const existing = new Map<string, Element>();
  for (const node of Array.from(parent.querySelectorAll(selector))) {
    const key = (node as Element & { __key?: string }).__key;
    if (key !== undefined) existing.set(key, node);
  }

  const seen = new Set<string>();
  for (const value of data) {
    const key = keyOf(value);
    seen.add(key);
    let node = existing.get(key);
    if (!node) {
      node = create(value);
      (node as Element & { __key?: string }).__key = key;
      parent.appendChild(node);
    }
    (node as Element & { __data?: T }).__data = value;
    update(node, value);
  }

  for (const [key, node] of existing) {
    if (!seen.has(key)) node.remove();
  }
}
