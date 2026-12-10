/**
 * Граф знаний рынка: узлы и рёбра для `/graph/`.
 *
 * Модель zettelkasten в данных: вакансия — атомарная заметка, а роль, город и
 * компания — хаб-заметки. Ребро существует только там, где есть адрес, на
 * который читатель может перейти: `role/<slug>/`, `city/<slug>/`,
 * `company/<slug>/`, `vacancy/<id>/`. Поэтому в графе нет узла без страницы.
 *
 * Тупиков нет и на уровне листьев: у вакансии кроме хаба роли есть соседи —
 * те же вакансии, что в блоке «Похожие» (`related.ts`), с той же причиной
 * связи. Иначе вакансия в графе — лист со степенью один, то есть заметка,
 * которая ссылается только на оглавление.
 *
 * Модуль чистый: ни `fs`, ни `astro:content`, ни DOM. Поэтому инварианты
 * (каждая вакансия привязана к своей роли, у каждой не меньше двух соседей,
 * нет висячих рёбер, нет дублей) проверяются bun-тестом, а не глазами на
 * странице.
 */
import { ROLES, type CityEntry, type CompanyEntry, type Role, type Row } from "./aggregates";
import {
  MIN_DEGREE,
  REASON_WEIGHT,
  buildRelated,
  type RelatedItem,
} from "./related";

/** Запись коллекции: `Row` плюс название вакансии. `Row` его не несёт —
 *  агрегатам название не нужно, а граф подписывает лист заголовком. */
export type VacancyRow = Row & { title: string };

export type NodeKind = "root" | "type" | "role" | "city" | "company" | "vacancy";

/** `core` — иерархия (корень → тип → хаб), `member` — вакансия → хаб,
 *  `signal` — латеральная связь «компания → роль/город», посчитанная по данным. */
export type LinkType = "core" | "member" | "signal";

export interface GraphNode {
  id: string;
  label: string;
  kind: NodeKind;
  /** Ключ цвета: роль для вакансий, иначе `kind`. */
  group: string;
  /** Путь от корня сайта без `base`; пустая строка — главная. */
  url: string;
  /** Компания, город, опыт, вилка — для подсказки и поиска. */
  meta?: string;
  /** Подпись видна всегда (хаб), а не только на hover. */
  anchorLabel?: boolean;
  /** Сколько вакансий стоит за хабом: число в фильтре и в индексе. */
  count?: number;
  size?: number;
  x?: number;
  y?: number;
}

export interface GraphLink {
  source: string;
  target: string;
  /** 0..1: сила связи, толщина линии. */
  weight: number;
  type: LinkType;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

/** Порядок ролей один для сайта, графа и легенды — как в `src/pages/role/`. */
export const ROLE_ORDER: Role[] = [...ROLES];

/** Цвета ролей. Средняя светлота: читаются и на индиго, и на кремовой теме. */
export const ROLE_COLORS: Record<string, string> = {
  продуктовый: "#e06c6c",
  данные: "#5b9bd5",
  "BI и веб": "#4caf78",
  системный: "#c9a24a",
  другое: "#9d7bd8",
};

/** Цвета типов хабов: совпадают с `ROLE_COLORS` только у роли — это разные оси. */
export const KIND_COLORS: Record<string, string> = {
  root: "#ff8569",
  type: "#f8f2da",
  role: "#5b9bd5",
  city: "#4caf78",
  company: "#e08a5b",
  vacancy: "#8fa3b8",
};

function companyName(raw: string): string {
  return raw.trim() || "Без компании";
}

function vacancyMeta(row: Row, nf: Intl.NumberFormat): string {
  const parts = [companyName(row.company), row.city, row.experience];
  if (row.mid != null && row.currency === "RUR") parts.push(`${nf.format(Math.round(row.mid))}\u00a0₽`);
  return parts.filter(Boolean).join(" · ");
}

export interface MarketInputs {
  rows: VacancyRow[];
  companies: CompanyEntry[];
  cities: CityEntry[];
  /** role → slug, из `uniqueSlugs(ROLE_ORDER)`. */
  roleSlugs: Map<string, string>;
}

/**
 * Граф рынка: корень → три оси (роли, города, компании) → их хабы.
 * Латеральные рёбра считаются по вакансиям: компания связана с ролью и
 * городом, город — с ролью. Это и есть ответ «как всё связано» на уровне
 * рынка: вакансия здесь не узел, а голос за связь.
 */
export function buildMarketGraph(input: MarketInputs): GraphData {
  const { rows, companies, cities, roleSlugs } = input;
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];
  const nodeIds = new Set<string>();
  const linkKeys = new Set<string>();

  const addNode = (node: GraphNode) => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };

  const addLink = (source: string, target: string, weight: number, type: LinkType) => {
    if (source === target || !nodeIds.has(source) || !nodeIds.has(target)) return;
    const key = [source, target].sort().join("\u0000");
    if (linkKeys.has(key)) return;
    linkKeys.add(key);
    links.push({ source, target, weight, type });
  };

  const roleCount = new Map<Role, number>();
  for (const role of ROLE_ORDER) roleCount.set(role, 0);
  for (const row of rows) roleCount.set(row.role, (roleCount.get(row.role) ?? 0) + 1);
  const maxRole = Math.max(1, ...roleCount.values());
  const maxCity = Math.max(1, ...cities.map((city) => city.n));
  const maxCompany = Math.max(1, ...companies.map((company) => company.n));

  addNode({
    id: "root",
    label: "Рынок аналитики",
    kind: "root",
    group: "root",
    url: "",
    meta: `вакансий: ${rows.length}`,
    count: rows.length,
    size: 18,
  });

  const types: { id: string; label: string; url: string; count: number }[] = [
    { id: "type:role", label: "Роли", url: "role/", count: ROLE_ORDER.length },
    { id: "type:city", label: "Города", url: "city/", count: cities.length },
    { id: "type:company", label: "Компании", url: "company/", count: companies.length },
  ];
  for (const type of types) {
    addNode({
      id: type.id,
      label: type.label,
      kind: "type",
      group: "type",
      url: type.url,
      meta: `${type.label}: ${type.count}`,
      count: type.count,
      size: 14,
    });
    addLink("root", type.id, 1, "core");
  }

  for (const role of ROLE_ORDER) {
    if (!roleSlugs.has(role)) continue;
    const n = roleCount.get(role) ?? 0;
    const id = `role:${role}`;
    addNode({
      id,
      label: role,
      kind: "role",
      group: "role",
      url: `role/${roleSlugs.get(role)}/`,
      meta: `вакансий: ${n}`,
      count: n,
      size: 9 + 7 * Math.sqrt(n / maxRole),
    });
    addLink("type:role", id, 1, "core");
  }

  for (const city of cities) {
    const id = `city:${city.city}`;
    addNode({
      id,
      label: city.city,
      kind: "city",
      group: "city",
      url: `city/${city.slug}/`,
      meta: `вакансий: ${city.n}`,
      // Подписываем только города с пятью и более вакансиями: 15 подписей на
      // дуге сливаются, а остальные доступны наведением и в индексе.
      anchorLabel: city.n >= 5,
      count: city.n,
      size: 6 + 6 * Math.sqrt(city.n / maxCity),
    });
    addLink("type:city", id, 1, "core");
  }

  for (const company of companies) {
    const id = `company:${company.company}`;
    addNode({
      id,
      label: company.company,
      kind: "company",
      group: "company",
      url: `company/${company.slug}/`,
      meta: `вакансий: ${company.n}`,
      count: company.n,
      size: 3.5 + 3 * Math.sqrt(company.n / maxCompany),
    });
    addLink("type:company", id, 1, "core");
  }

  const weight = (count: number) => Math.min(1, 0.35 + 0.12 * count);

  // Компания → роль и город: сколько её вакансий в этой роли/городе.
  const companyRows = new Map<string, Row[]>();
  for (const row of companies) companyRows.set(companyName(row.company), []);
  for (const row of rows) {
    const company = companyName(row.company);
    if (companyRows.has(company)) companyRows.get(company)!.push(row);
  }

  // Город → роль: та же логика на уровне города.
  const cityRows = new Map<string, Row[]>();
  for (const city of cities) cityRows.set(city.city, []);
  for (const row of rows) {
    if (cityRows.has(row.city)) cityRows.get(row.city)!.push(row);
  }

  for (const [company, list] of companyRows) {
    const byRole = new Map<Role, number>();
    const byCity = new Map<string, number>();
    for (const row of list) {
      byRole.set(row.role, (byRole.get(row.role) ?? 0) + 1);
      byCity.set(row.city, (byCity.get(row.city) ?? 0) + 1);
    }
    for (const [role, count] of byRole) {
      addLink(`company:${company}`, `role:${role}`, weight(count), "signal");
    }
    for (const [city, count] of byCity) {
      addLink(`company:${company}`, `city:${city}`, weight(count), "signal");
    }
  }

  for (const [city, list] of cityRows) {
    const byRole = new Map<Role, number>();
    for (const row of list) byRole.set(row.role, (byRole.get(row.role) ?? 0) + 1);
    for (const [role, count] of byRole) {
      addLink(`city:${city}`, `role:${role}`, weight(count), "signal");
    }
  }

  return { nodes, links };
}

export interface VacancyInputs {
  rows: VacancyRow[];
  roleSlugs: Map<string, string>;
  /**
   * Индекс «Похожих», уже посчитанный страницей. Без него модуль считает его
   * сам: тот же расчёт на 729 вакансий повторять второй раз незачем, а
   * результат обязан быть тем же — иначе граф и блок «Похожие» разойдутся.
   */
  related?: Map<number, RelatedItem[]>;
}

/** Потолок соседей у вакансии на графе: больше трёх листьев в звезду не
 *  собираются, и хорды начинают читаться как шум. */
const SIBLING_CEIL = 3;

/**
 * Граф вакансий: пять хабов ролей и листья-вакансии. Цвет листа — роль,
 * адрес — страница вакансии. Компания и город остаются в `meta` и в поиске,
 * а не отдельными узлами: иначе листья утонули бы в хабах.
 *
 * Кроме ребра «вакансия → роль» у листа есть латеральные рёбра к похожим
 * вакансиям: те же пары, что в блоке «Похожие» на странице вакансии, с той же
 * причиной (вес линии — `REASON_WEIGHT`). Соседи берутся только внутри роли:
 * сектор графа — это роль, и хорда через полмира читается как другая связь.
 * Нижняя граница — `MIN_DEGREE` соседей, то есть у вакансии на графе минимум
 * три ребра (роль плюс два похожих соседа).
 */
export function buildVacancyGraph(input: VacancyInputs): GraphData {
  const { rows, roleSlugs } = input;
  const nf = new Intl.NumberFormat("ru-RU");
  const nodes: GraphNode[] = [];
  const links: GraphLink[] = [];

  const byRole = new Map<Role, VacancyRow[]>();
  for (const role of ROLE_ORDER) byRole.set(role, []);
  for (const row of rows) byRole.get(row.role)?.push(row);
  for (const list of byRole.values()) {
    list.sort(
      (a, b) => (b.mid ?? -1) - (a.mid ?? -1) || b.id - a.id,
    );
  }
  const maxRole = Math.max(1, ...[...byRole.values()].map((list) => list.length));

  for (const role of ROLE_ORDER) {
    const list = byRole.get(role) ?? [];
    if (list.length === 0) continue;
    const id = `role:${role}`;
    nodes.push({
      id,
      label: role,
      kind: "role",
      group: role,
      url: `role/${roleSlugs.get(role) ?? role}/`,
      meta: `вакансий: ${list.length}`,
      count: list.length,
      size: 10 + 8 * Math.sqrt(list.length / maxRole),
    });
    for (const row of list) {
      nodes.push({
        id: `vacancy:${row.id}`,
        label: row.title,
        kind: "vacancy",
        group: role,
        url: `vacancy/${row.id}/`,
        meta: vacancyMeta(row, nf),
        size: 2.6,
      });
      links.push({ source: `vacancy:${row.id}`, target: id, weight: 1, type: "member" });
    }
  }

  links.push(...buildSiblingLinks(rows, input.related ?? buildRelated(rows), byRole));
  return { nodes, links };
}

/**
 * Латеральные рёбра графа вакансий: по одному на пару, взаимные по построению.
 *
 * Пасс 1 берёт пары там, где оба конца ещё ниже пола (как в `related.ts`):
 * так самые бедные кандидатами листья получают соседа первыми. Пасс 2
 * добирает остальных до пола, разрешая партнёру подняться до `SIBLING_CEIL`.
 * Пасс 3 — ремонт: у крупного работодателя все шесть связей «Похожих» могут
 * оказаться межролевыми, и внутри роли кандидатов не остаётся. Тогда сосед
 * берётся по кольцу сектора с причиной «та же роль» — она у пары есть всегда,
 * и ребро не выдумано.
 */
function buildSiblingLinks(
  rows: readonly VacancyRow[],
  related: Map<number, RelatedItem[]>,
  ringByRole: Map<Role, VacancyRow[]>,
): GraphLink[] {
  const roleOf = new Map(rows.map((row) => [row.id, row.role]));
  const siblingCandidates = new Map<number, RelatedItem[]>(
    rows.map((row) => [
      row.id,
      (related.get(row.id) ?? []).filter((item) => roleOf.get(item.id) === row.role),
    ]),
  );
  /** Пол по роли: роль из одной вакансии соседей иметь не может, поэтому
   *  обещание — `min(два, сколько соседей по роли вообще есть)`. */
  const floorByRole = new Map<Role, number>(
    [...ringByRole].map(([role, list]) => [role, Math.min(MIN_DEGREE, list.length - 1)]),
  );
  const degree = new Map<number, number>(rows.map((row) => [row.id, 0]));
  const linked = new Set<string>();
  const out: GraphLink[] = [];
  const pairKey = (a: number, b: number) => (a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`);

  const connect = (a: number, b: number, weight: number) => {
    const key = pairKey(a, b);
    if (a === b || linked.has(key)) return false;
    linked.add(key);
    out.push({ source: `vacancy:${a}`, target: `vacancy:${b}`, weight, type: "signal" });
    degree.set(a, (degree.get(a) ?? 0) + 1);
    degree.set(b, (degree.get(b) ?? 0) + 1);
    return true;
  };

  const fill = (id: number, cap: number) => {
    const floor = floorByRole.get(roleOf.get(id) as Role) ?? 0;
    for (const candidate of siblingCandidates.get(id) ?? []) {
      if ((degree.get(id) ?? 0) >= floor) break;
      if ((degree.get(candidate.id) ?? 0) >= cap) continue;
      connect(id, candidate.id, REASON_WEIGHT[candidate.reason]);
    }
  };

  const order = [...rows].sort(
    (a, b) =>
      (siblingCandidates.get(a.id)?.length ?? 0) - (siblingCandidates.get(b.id)?.length ?? 0) ||
      a.id - b.id,
  );
  for (const row of order) fill(row.id, MIN_DEGREE);
  for (const row of rows) fill(row.id, SIBLING_CEIL);

  // Пасс 3 — ремонт по кольцу сектора: порядок кольца тот же, что у раскладки,
  // поэтому добавленная связь идёт к визуальному соседу, а не через полмира.
  for (const [role, list] of ringByRole) {
    const floor = floorByRole.get(role) ?? 0;
    const ids = list.map((row) => row.id);
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      while ((degree.get(id) ?? 0) < floor) {
        const pick = (cap: number) => {
          for (let step = 1; step < ids.length; step += 1) {
            const other = ids[(i + step) % ids.length];
            if ((degree.get(other) ?? 0) >= cap) continue;
            if (linked.has(pairKey(id, other))) continue;
            return other;
          }
          return -1;
        };
        let partner = pick(SIBLING_CEIL);
        if (partner === -1) partner = pick(Number.POSITIVE_INFINITY);
        if (partner === -1) break;
        connect(id, partner, REASON_WEIGHT.role);
      }
    }
  }

  return out;
}

