/**
 * Группы фильтров графа: оси (роли, города, компании) и значения внутри оси.
 *
 * Фильтр графа — не «спрятать весь тип узла», а «спрятать один хаб»: на рынке
 * 60 компаний и полтора десятка городов, и снять одну из них дешевле, чем всю
 * ось. Поэтому модель двухступенчатая: ось (что фильтруем) и значение (что
 * именно).
 *
 * Одно правило дороже остальных: значение роли на графе вакансий покрывает не
 * только хаб, но и все листья этой роли. Иначе снятая «данные» гасила бы одну
 * точку из 267, и фильтр выглядел бы сломанным. Поэтому `ids` значения — все
 * узлы, которые скрывает галочка, а не один хаб.
 *
 * Модуль чистый: ни DOM, ни `astro:content`. Инварианты (каждый фильтруемый
 * узел принадлежит ровно одному значению, пустых осей нет, ключи уникальны)
 * проверяются bun-тестом, а не глазами в браузере.
 */
import {
  KIND_COLORS,
  ROLE_COLORS,
  type GraphData,
  type GraphNode,
  type NodeKind,
} from "./vacancy-graph";

/** Пункт легенды страницы: ключ цвета, подпись и сколько за ним стоит. */
export interface LegendItem {
  key: string;
  label: string;
  color: string;
  count: number;
}

/**
 * Цвет узла: сначала легенда страницы (роль на графе вакансий — свой цвет),
 * затем роль, затем вид. Одно место, чтобы фильтр и граф не разошлись.
 */
export function nodeColor(node: GraphNode, legend: readonly LegendItem[]): string {
  return (
    legend.find((item) => item.key === node.group)?.color ??
    ROLE_COLORS[node.group] ??
    KIND_COLORS[node.kind] ??
    "#8fa3b8"
  );
}

export interface GraphFilterValue {
  /** Идентификатор значения = id узла-хаба (`city:Москва`). */
  key: string;
  label: string;
  /** Сколько вакансий стоит за значением — число рядом с галочкой. */
  count: number;
  /** Узлы, которые скрывает снятая галочка. */
  ids: string[];
}

export interface GraphFilterAxis {
  /** `role` | `city` | `company` — совпадает с `kind` узлов оси. */
  key: string;
  label: string;
  values: GraphFilterValue[];
}

/** Порядок осей фиксирован: роли, города, компании — тот же, что в легенде. */
const AXES: readonly { key: string; label: string; kind: NodeKind }[] = [
  { key: "role", label: "Роли", kind: "role" },
  { key: "city", label: "Города", kind: "city" },
  { key: "company", label: "Компании", kind: "company" },
];

/** К ключу какого значения относится узел. Пустая строка — узел не фильтруется. */
export function filterKeyOf(node: GraphNode): string {
  switch (node.kind) {
    case "role":
    case "city":
    case "company":
      return node.id;
    // Лист графа вакансий фильтруется своей ролью, а не собой: сотни галочек —
    // это не фильтр, а второй список узлов.
    case "vacancy":
      return `role:${node.group}`;
    default:
      return "";
  }
}

/**
 * Оси фильтра для конкретного графа. Ось без узлов не рендерится: у графа
 * вакансий нет городов и компаний, и пустая группа «Города» была бы ложью.
 */
export function buildGraphFilters(graph: GraphData): GraphFilterAxis[] {
  const axes: GraphFilterAxis[] = [];
  for (const axis of AXES) {
    const hubs = graph.nodes.filter((node) => node.kind === axis.kind);
    if (hubs.length === 0) continue;

    // Листья есть только у графа вакансий, и принадлежат они роли через
    // `group`: отдельного ребра «лист → значение» в модели фильтра нет.
    const leavesOf = (group: string) =>
      axis.kind === "role"
        ? graph.nodes.filter((node) => node.kind === "vacancy" && node.group === group)
        : [];

    const values = hubs.map((hub) => {
      const leaves = leavesOf(hub.group);
      return {
        key: hub.id,
        label: hub.label,
        count: hub.count ?? leaves.length,
        ids: [hub.id, ...leaves.map((leaf) => leaf.id)],
      };
    });

    axes.push({ key: axis.key, label: axis.label, values });
  }
  return axes;
}
