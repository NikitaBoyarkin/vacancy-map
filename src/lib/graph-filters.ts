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
 *
 * Подписи осей и узлов — текст, а не данные: «Роли» на английской странице
 * это «Roles». Поэтому `lang` приходит аргументом (по умолчанию русский), а не
 * читается из адреса: модуль импортируют и тесты, и серверная разметка.
 * `key` значения при этом остаётся ключом узла (`city:Москва`): по нему граф
 * находит узел, и переводить его нельзя.
 */
import { binder } from "../i18n/t";
import { graph as graphDict } from "../i18n/dict/graph";
import { cityLabel, roleLabel } from "../i18n/vocabulary";
import type { Lang } from "../i18n/lang";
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
const AXES = [
  { key: "role", kind: "role" },
  { key: "city", kind: "city" },
  { key: "company", kind: "company" },
] as const satisfies readonly { key: string; kind: NodeKind }[];

/** Ключ оси: он же суффикс ключа словаря (`axis.role`). */
export type AxisKey = (typeof AXES)[number]["key"];

function isAxisKey(value: string): value is AxisKey {
  return AXES.some((axis) => axis.key === value);
}

/**
 * Подпись узла для читателя. Здесь, а не в `vacancy-graph.ts`: тот модуль
 * строит данные и не знает про язык, а подпись — часть показа.
 *
 * Функция идемпотентна: повторный проход по уже переведённому графу не портит
 * метки (`roleLabel("en", "Data")` → `Data`). Это важно, потому что
 * `buildGraphFilters` зовёт её по графу, который страница могла уже перевести.
 */
/** Заглушка `companyIndex()`: пустое имя поля — наша подпись, а не бренд. */
const NO_COMPANY = "Без компании";

export function nodeLabel(lang: Lang, node: GraphNode): string {
  const t = binder(lang, graphDict);
  switch (node.kind) {
    case "root":
      return t("node.root");
    case "type": {
      // У узла-оси `group` — это `type` (ключ цвета), а сама ось — в id
      // (`type:role`). Мелочь, но без неё на английской странице остаётся
      // «Роли — Роли: 5»: подпись берётся не оттуда.
      const key = node.id.replace("type:", "");
      return isAxisKey(key) ? t(`axis.${key}`) : node.label;
    }
    case "role":
      // У рынка `group` — это `role` (ключ цвета), а сама роль — в `label`;
      // у графа вакансий и `label`, и `group` — роль. Поэтому берём `label`.
      return roleLabel(lang, node.label);
    case "city":
      return cityLabel(lang, node.label);
    // «Без компании» — не название работодателя, а наша заглушка для пустого
    // поля (`companyIndex`), поэтому она переводится. Страница этой компании
    // подписана так же (`dict/company.ts`), и узел ведёт именно на неё.
    case "company":
      return node.label === NO_COMPANY ? t("node.noCompany") : node.label;
    default:
      return node.label;
  }
}

/**
 * Граф с подписями и подсказками на языке страницы.
 *
 * `meta` у хабов — это «вакансий: 12», то есть наш текст, а не данные, поэтому
 * он пересобирается из `count`, а не переводится по кускам. У листьев `meta`
 * собирается из данных (компания, город, опыт, вилка), и её формат знает
 * страница — она передаёт `vacancyMeta`, потому что только у неё есть строки
 * снимка (город нужен как экзоним, вилка — как деньги).
 *
 * Русская ветка возвращает граф байт в байт: `node.jobs` и `node.root` в
 * словаре совпадают с литералами `vacancy-graph.ts`, и это проверяет тест.
 */
export function localizeGraph(
  data: GraphData,
  lang: Lang,
  vacancyMeta?: (id: number) => string | undefined,
): GraphData {
  const t = binder(lang, graphDict);
  const nodes = data.nodes.map((node) => {
    const label = nodeLabel(lang, node);
    if (node.kind === "vacancy") {
      const id = Number(node.id.replace("vacancy:", ""));
      return { ...node, label, meta: vacancyMeta?.(id) ?? node.meta };
    }
    if (node.count == null) return { ...node, label };
    const meta = node.kind === "type" ? `${label}: ${node.count}` : t("node.jobs", { n: node.count });
    return { ...node, label, meta };
  });
  return { ...data, nodes };
}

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
export function buildGraphFilters(graph: GraphData, lang: Lang = "ru"): GraphFilterAxis[] {
  const t = binder(lang, graphDict);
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
        label: nodeLabel(lang, hub),
        count: hub.count ?? leaves.length,
        ids: [hub.id, ...leaves.map((leaf) => leaf.id)],
      };
    });

    axes.push({ key: axis.key, label: t(`axis.${axis.key}`), values });
  }
  return axes;
}
