/**
 * Детерминированная раскладка графов `/graph/`. Ни силы, ни случайности:
 * позиция узла — чистая функция от его группы и порядка входа, поэтому
 * SSR-SVG и повторная сборка совпадают до координаты.
 *
 * Две раскладки:
 *   - `layoutMarket` — квадранты: роли, города и компании в своих секторах,
 *     хабы ближе к центру, листья дальше. Латеральные рёбра идут хордами;
 *   - `layoutVacancies` — сектор на роль: хаб в вершине сектора, вакансии
 *     кольцами вокруг него. Кольца не пересекают границы сектора.
 */
import { ROLE_ORDER, type GraphData, type GraphNode } from "./vacancy-graph";

const TAU = Math.PI * 2;

export interface LayoutOptions {
  width?: number;
  height?: number;
  /** Отступ от края в мировых единицах. */
  pad?: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function place(node: GraphNode, x: number, y: number) {
  node.x = round2(x);
  node.y = round2(y);
}

/**
 * Привести раскладку к радиусу мира: не только сжать вылезшую, но и растянуть
 * слишком компактную. Иначе сектор на сотни листьев занимает половину высоты, а
 * вторая половина SVG — пустое поле.
 */
function fitToRadius(nodes: GraphNode[], cx: number, cy: number, maxRadius: number) {
  let used = 0;
  for (const node of nodes) {
    const d = Math.hypot((node.x ?? cx) - cx, (node.y ?? cy) - cy);
    if (d > used) used = d;
  }
  if (used === 0) return;
  const scale = maxRadius / used;
  for (const node of nodes) {
    place(node, cx + ((node.x ?? cx) - cx) * scale, cy + ((node.y ?? cy) - cy) * scale);
  }
}

/** Позиции участников группы по дуге сектора. */
function spread(start: number, width: number, count: number, onPoint: (angle: number, index: number) => void) {
  for (let index = 0; index < count; index += 1) {
    const t = count === 1 ? 0.5 : (index + 0.5) / count;
    onPoint(start + width * t, index);
  }
}

/**
 * Рынок: три сектора по 120°. Порядок фиксирован, чтобы роли всегда были
 * сверху, города — справа, компании — снизу: читатель запоминает ориентацию
 * между сборками.
 */
export function layoutMarket(graph: GraphData, opts: LayoutOptions = {}): GraphData {
  const width = opts.width ?? 1200;
  const height = opts.height ?? 880;
  const cx = width / 2;
  const cy = height / 2;

  const byKind = (kind: string) => graph.nodes.filter((node) => node.kind === kind && node.id !== "root");
  const root = graph.nodes.find((node) => node.kind === "root");
  if (root) place(root, cx, cy);

  const sectors: { kind: string; from: number }[] = [
    // Роли сверху, города справа, компании слева. Порядок фиксирован, чтобы
    // ориентация запоминалась между сборками; города справа не случайно — их
    // подписи идут вниз по дуге и не сталкиваются, как на нижней дуге.
    { kind: "role", from: (-5 * Math.PI) / 6 },
    { kind: "city", from: -Math.PI / 6 },
    { kind: "company", from: Math.PI / 2 },
  ];
  const gap = 0.12;
  const sectorWidth = TAU / 3 - gap;
  const typeRadius = 128;
  const memberRadius: Record<string, number> = { role: 258, city: 322, company: 386 };

  for (const sector of sectors) {
    const type = graph.nodes.find((node) => node.id === `type:${sector.kind}`);
    const start = sector.from + gap / 2;
    if (type) {
      const angle = sector.from + (TAU / 3) / 2;
      place(type, cx + Math.cos(angle) * typeRadius, cy + Math.sin(angle) * typeRadius);
    }

    const members = byKind(sector.kind);
    // Компании — двумя кольцами: 60 подписей на одной дуге слипаются в одну.
    if (sector.kind === "company") {
      const even = members.filter((_, index) => index % 2 === 0);
      const odd = members.filter((_, index) => index % 2 === 1);
      spread(start, sectorWidth, even.length, (angle, index) =>
        place(even[index], cx + Math.cos(angle) * (memberRadius.company - 22), cy + Math.sin(angle) * (memberRadius.company - 22)),
      );
      spread(start, sectorWidth, odd.length, (angle, index) =>
        place(odd[index], cx + Math.cos(angle) * (memberRadius.company + 22), cy + Math.sin(angle) * (memberRadius.company + 22)),
      );
      continue;
    }

    spread(start, sectorWidth, members.length, (angle, index) => {
      const radius = memberRadius[sector.kind] ?? 320;
      place(members[index], cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    });
  }

  fitToRadius(graph.nodes, cx, cy, Math.min(width, height) / 2 - 24);
  return graph;
}

/**
 * Вакансии: сектор на роль. Площадь сектора пропорциональна числу вакансий,
 * поэтому «данные» с 267 листьями занимают больше места, чем «системный»
 * с 18. Внутри сектора — кольца; шаг по дуге больше диаметра точки, поэтому
 * листья не наезжают друг на друга.
 */
export function layoutVacancies(graph: GraphData, opts: LayoutOptions = {}): GraphData {
  const width = opts.width ?? 1200;
  const height = opts.height ?? 760;
  const pad = opts.pad ?? 44;
  const cx = width / 2;
  const cy = height / 2;
  const maxRadius = Math.min(width, height) / 2 - pad;

  const roles = ROLE_ORDER.filter((role) => graph.nodes.some((node) => node.id === `role:${role}`));
  const leaves = new Map<string, GraphNode[]>();
  for (const role of roles) leaves.set(role, []);
  for (const node of graph.nodes) {
    if (node.kind === "vacancy") leaves.get(node.group)?.push(node);
  }

  const total = graph.nodes.filter((node) => node.kind === "vacancy").length;
  const gap = 0.05;
  let start = -Math.PI / 2;

  const placeAll = (ringStep: number, arcStep: number, hubRadius: number) => {
    start = -Math.PI / 2;
    for (const role of roles) {
      const list = leaves.get(role) ?? [];
      const share = total > 0 ? list.length / total : 1 / roles.length;
      const sector = Math.max(0.12, share * TAU);
      const a0 = start + gap / 2;
      const usable = Math.max(0.04, sector - gap);

      const hub = graph.nodes.find((node) => node.id === `role:${role}`);
      if (hub) {
        const hubAngle = a0 + usable / 2;
        place(hub, cx + Math.cos(hubAngle) * hubRadius, cy + Math.sin(hubAngle) * hubRadius);
      }

      let remaining = list.length;
      let index = 0;
      let radius = hubRadius + 56;
      while (remaining > 0) {
        const capacity = Math.max(1, Math.floor((usable * radius) / arcStep));
        const take = Math.min(capacity, remaining);
        for (let k = 0; k < take; k += 1) {
          const t = take === 1 ? 0.5 : (k + 0.5) / take;
          const angle = a0 + usable * t;
          place(list[index], cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
          index += 1;
        }
        remaining -= take;
        radius += ringStep;
      }

      start += sector;
    }
  };

  // Первый проход — номинальный шаг. Если сектор «данных» раздул картинку за
  // мир, сжимаем шаг и пересчитываем целиком: частичный `fit` сделал бы
  // плотность неравномерной.
  for (const scale of [1, 0.92, 0.85, 0.78, 0.72, 0.66, 0.6, 0.55, 0.5]) {
    placeAll(15 * scale, 13 * scale, 72 * scale);
    let used = 0;
    for (const node of graph.nodes) {
      used = Math.max(used, Math.hypot((node.x ?? cx) - cx, (node.y ?? cy) - cy));
    }
    if (used <= maxRadius) break;
  }

  fitToRadius(graph.nodes, cx, cy, maxRadius);
  return graph;
}
