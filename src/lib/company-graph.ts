/**
 * Мини-граф работодателя: компания в центре, роли — секторами, вакансии —
 * точками внутри сектора своей роли.
 *
 * Зачем: раздел «Вакансии» на `/company/<slug>/` был плоским списком и
 * отвечал «что есть», но не «как это устроено». Тот же материал, разложенный
 * по ролям, показывает структуру найма: один сектор — одна роль, одна точка —
 * одна вакансия со ссылкой на карточку.
 *
 * Здесь нет ни DOM, ни `astro:content`, ни словарей: только геометрия и отбор.
 * Поэтому раскладка проверяется bun-тестом, а не глазами в браузере, а рисует
 * её `src/components/CompanyGraph.astro` (SSR-SVG, без клиентского JS).
 *
 * Три правила дороже остальных:
 *   - раскладка детерминирована: тот же набор вакансий даёт те же координаты,
 *     иначе граф «прыгает» между сборками и тест на снимке нестабилен;
 *   - точка — вакансия, а не подпись: у листа есть `vacancy`, и клик обязан
 *     вести на существующую страницу;
 *   - сектор — роль. Цвет берётся из канонического `ROLES`, а не из порядка
 *     вакансий, поэтому «данные» одного цвета у всех работодателей.
 */

import { ROLES } from "./aggregates";

export type CompanyGraphKind = "company" | "role" | "vacancy";

/** Минимум полей вакансии, который нужен раскладке и подписи. */
export interface CompanyGraphVacancy {
  readonly id: number | string;
  readonly title: string;
  readonly role: string;
  /** Вилка словами на языке страницы: «от 120 000 ₽» / «вилка не указана». */
  readonly pay: string;
  /** Источник строки: у других источников ведёт на `/vacancy/source/<id>/`. */
  readonly source?: string | null;
}

export interface CompanyGraphNode {
  /** Уникальный ключ: `company`, `role:<роль>`, `v:<id>`. */
  readonly key: string;
  readonly kind: CompanyGraphKind;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Индекс роли в каноническом `ROLES`; у центра — `-1`. */
  readonly roleIndex: number;
  /** Значение роли из данных (`данные`, `BI и веб`) — у хаба и его листьев;
   *  у центра `null`. По нему строится ссылка на страницу роли. */
  readonly role: string | null;
  /** Подпись узла: у хаба роли — имя роли, у остальных `null` (лист подписан
   *  по наведению, центр — отдельной строкой под кружком). */
  readonly label: string | null;
  readonly labelX: number;
  readonly labelY: number;
  readonly labelAnchor: "start" | "middle" | "end";
  /** Направление от центра в радианах: по нему ставится подпись листа. */
  readonly angle: number;
  /** Сосед-вакансия: по нему строится ссылка. У хаба и центра — `null`. */
  readonly vacancy: CompanyGraphVacancy | null;
}

export interface CompanyGraphLink {
  readonly from: string;
  readonly to: string;
  readonly roleIndex: number;
}

export interface CompanyGraphSector {
  readonly role: string;
  readonly roleIndex: number;
  readonly label: string;
  readonly count: number;
  /** Контур сектора: от центра по дуге на радиусе самой дальней точки. */
  readonly path: string;
}

export interface CompanyGraphRole {
  readonly role: string;
  readonly roleIndex: number;
  readonly label: string;
  readonly count: number;
}

export interface CompanyGraph {
  readonly width: number;
  readonly height: number;
  readonly cx: number;
  readonly cy: number;
  /** Название работодателя как есть: подпись центра может быть сокращена. */
  readonly company: string;
  readonly nodes: readonly CompanyGraphNode[];
  readonly links: readonly CompanyGraphLink[];
  readonly sectors: readonly CompanyGraphSector[];
  /** Роли в порядке секторов: этот же список — легенда рядом с графом. */
  readonly roles: readonly CompanyGraphRole[];
  /** Сколько вакансий попало в граф. */
  readonly count: number;
}

export interface BuildCompanyGraphInput {
  readonly company: string;
  readonly vacancies: readonly CompanyGraphVacancy[];
  /** Подпись роли на языке страницы (`roleLabel` из `i18n/vocabulary`). */
  readonly roleName: (role: string) => string;
  /** Предел длины подписи хаба; длинное имя роли выходит за сектор. */
  readonly labelLimit?: number;
}

/**
 * Цвет роли: индекс в каноническом `ROLES`, значения — токены темы, поэтому
 * граф перекрашивается вместе с темой, а «данные» остаются одного цвета на
 * всех страницах работодателей. «Другое» — нейтральный: это остаток, а не срез.
 */
const ROLE_INK = [
  "var(--data-cool)",
  "var(--data-warm)",
  "var(--map-ramp-mid)",
  "var(--text-accent)",
  "var(--text-muted)",
] as const;

export function roleInk(index: number): string {
  return ROLE_INK[index] ?? "var(--text-muted)";
}

/* Кадр широкий: граф стоит плиткой в bento-сетке, и квадрат оставлял бы по
   бокам пустые поля. Поля под подписи ролей — по горизонтали больше, потому
   что подпись стоит сбоку от своей дуги, а не над ней. */
const HUB_RADIUS = 58;
const FIRST_RING = 98;
const RING_GAP = 26;
/** Минимальный шаг между точками по дуге: 13 px — точка 8 px и зазор. */
const MIN_ARC = 13;
const LABEL_PAD_X = 112;
const LABEL_PAD_Y = 30;
/** Сектор чуть больше самой дальней точки, чтобы точка не легла на его край. */
const SECTOR_PAD = 8;
const COMPANY_R = 15;
const HUB_NODE_R = 9;
const LEAF_R = 4;
const HUB_LABEL_LIMIT = 14;
/** Предел подписи листа: длиннее — она пересекает соседний сектор. */
const LEAF_LABEL_LIMIT = 24;

/** Подпись в кадре: длинное имя обрезается по пределу, а не вылезает за сектор. */
export function shortLabel(value: string, limit = 22): string {
  const text = (value ?? "").trim();
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).trimEnd() + "…";
}

/**
 * Роли компании: канонический порядок `ROLES` первый, неизвестное значение
 * (в данных его быть не должно) — в конце. Секторы идут по числу вакансий:
 * большая роль получает больший кусок круга.
 */
function groupRoles(
  vacancies: readonly CompanyGraphVacancy[],
): { role: string; roleIndex: number; rows: CompanyGraphVacancy[] }[] {
  const buckets = new Map<string, CompanyGraphVacancy[]>();
  for (const vacancy of vacancies) {
    const bucket = buckets.get(vacancy.role);
    if (bucket) bucket.push(vacancy);
    else buckets.set(vacancy.role, [vacancy]);
  }

  const canonical = (role: string) => {
    const index = (ROLES as readonly string[]).indexOf(role);
    return index === -1 ? ROLES.length : index;
  };

  return [...buckets]
    .map(([role, rows]) => ({
      role,
      roleIndex: (ROLES as readonly string[]).indexOf(role),
      rows,
    }))
    .sort((a, b) => b.rows.length - a.rows.length || canonical(a.role) - canonical(b.role));
}

/** Дуга сектора: круг при единственной роли, иначе «пирог» от центра. */
function sectorPath(
  cx: number,
  cy: number,
  radius: number,
  from: number,
  span: number,
): string {
  const full = span >= Math.PI * 2 - 1e-6;
  if (full) {
    // Две полудуги: путь с совпавшими концами браузер не рисует вовсе.
    const x0 = round(cx + Math.cos(from) * radius);
    const y0 = round(cy + Math.sin(from) * radius);
    const x1 = round(cx + Math.cos(from + Math.PI) * radius);
    const y1 = round(cy + Math.sin(from + Math.PI) * radius);
    return `M ${x0} ${y0} A ${radius} ${radius} 0 1 1 ${x1} ${y1} A ${radius} ${radius} 0 1 1 ${x0} ${y0} Z`;
  }
  const to = from + span;
  const x0 = round(cx + Math.cos(from) * radius);
  const y0 = round(cy + Math.sin(from) * radius);
  const x1 = round(cx + Math.cos(to) * radius);
  const y1 = round(cy + Math.sin(to) * radius);
  const large = span > Math.PI ? 1 : 0;
  return `M ${round(cx)} ${round(cy)} L ${x0} ${y0} A ${radius} ${radius} 0 ${large} 1 ${x1} ${y1} Z`;
}

export function buildCompanyGraph(input: BuildCompanyGraphInput): CompanyGraph {
  const { company, vacancies, roleName } = input;
  const labelLimit = input.labelLimit ?? HUB_LABEL_LIMIT;
  const groups = groupRoles(vacancies);
  const total = vacancies.length;
  const span = groups.length > 0 ? (Math.PI * 2) / groups.length : Math.PI * 2;
  const start = -Math.PI / 2;

  /* Кольца: пока в сектор не влезает весь счёт роли, добавляем следующее.
     Ёмкость кольца считается по длине дуги, поэтому редкая роль занимает одну
     линию, а роль с двадцатью вакансиями — две-три. */
  const rings = groups.map((group) => {
    const plan: { radius: number; count: number }[] = [];
    let left = group.rows.length;
    let ring = 0;
    while (left > 0) {
      const radius = FIRST_RING + ring * RING_GAP;
      const capacity = Math.max(1, Math.floor((span * radius) / MIN_ARC));
      const count = Math.min(capacity, left);
      plan.push({ radius, count });
      left -= count;
      ring += 1;
    }
    return plan;
  });

  const maxRing = rings.reduce(
    (max, plan) => Math.max(max, plan.length ? plan[plan.length - 1].radius : 0),
    FIRST_RING,
  );

  const width = round(2 * (maxRing + LABEL_PAD_X));
  const height = round(2 * (maxRing + LABEL_PAD_Y));
  const cx = round(width / 2);
  const cy = round(height / 2);

  const nodes: CompanyGraphNode[] = [];
  const links: CompanyGraphLink[] = [];
  const sectors: CompanyGraphSector[] = [];
  const roleRows: CompanyGraphRole[] = [];

  nodes.push({
    key: "company",
    kind: "company",
    x: cx,
    y: cy,
    r: COMPANY_R,
    roleIndex: -1,
    role: null,
    label: shortLabel(company),
    labelX: cx,
    labelY: round(cy + COMPANY_R + 15),
    labelAnchor: "middle",
    angle: 0,
    vacancy: null,
  });

  let cursor = start;
  groups.forEach((group, groupIndex) => {
    const mid = cursor + span / 2;
    const label = roleName(group.role);

    sectors.push({
      role: group.role,
      roleIndex: group.roleIndex,
      label,
      count: group.rows.length,
      path: sectorPath(cx, cy, maxRing + SECTOR_PAD, cursor, span),
    });
    roleRows.push({
      role: group.role,
      roleIndex: group.roleIndex,
      label,
      count: group.rows.length,
    });

    const hubKey = `role:${group.role}`;
    nodes.push({
      key: hubKey,
      kind: "role",
      x: round(cx + Math.cos(mid) * HUB_RADIUS),
      y: round(cy + Math.sin(mid) * HUB_RADIUS),
      r: HUB_NODE_R,
      roleIndex: group.roleIndex,
      role: group.role,
      label: shortLabel(label, labelLimit),
      labelX: round(cx + Math.cos(mid) * (maxRing + 14)),
      labelY: round(labelYAt(cy, mid, maxRing)),
      labelAnchor: labelAnchor(mid),
      angle: round(mid),
      vacancy: null,
    });
    links.push({ from: "company", to: hubKey, roleIndex: group.roleIndex });

    let taken = 0;
    for (const ring of rings[groupIndex]) {
      for (let i = 0; i < ring.count; i += 1) {
        const vacancy = group.rows[taken];
        taken += 1;
        const angle = cursor + ((i + 0.5) * span) / ring.count;
        const key = `v:${vacancy.id}`;
        // Подпись листа — внутрь по своему лучу: «над точкой» она попадала в
        // полосу подписи хаба на кромке, и две подписи резали друг друга.
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const leafAnchor: CompanyGraphNode["labelAnchor"] =
          Math.abs(cos) < 0.3 ? "middle" : cos > 0 ? "end" : "start";
        nodes.push({
          key,
          kind: "vacancy",
          x: round(cx + Math.cos(angle) * ring.radius),
          y: round(cy + Math.sin(angle) * ring.radius),
          r: LEAF_R,
          roleIndex: group.roleIndex,
          role: group.role,
          label: shortLabel(vacancy.title, LEAF_LABEL_LIMIT),
          labelX: round(cx + cos * ring.radius - cos * (LEAF_R + 6)),
          labelY: round(cy + sin * ring.radius - sin * (LEAF_R + 6) + 4),
          labelAnchor: leafAnchor,
          angle: round(angle),
          vacancy,
        });
        links.push({ from: hubKey, to: key, roleIndex: group.roleIndex });
      }
    }

    cursor += span;
  });

  return {
    width,
    height,
    cx,
    cy,
    company: company.trim(),
    nodes,
    links,
    sectors,
    roles: roleRows,
    count: total,
  };
}

/**
 * Подпись роли стоит на внешней кромке кадра, по направлению своего хаба.
 * Наружу, а не внутрь: внутри подпись ложилась на точки соседнего кольца.
 */
function labelAnchor(angle: number): "start" | "middle" | "end" {
  const cos = Math.cos(angle);
  if (Math.abs(cos) < 0.2) return "middle";
  return cos > 0 ? "start" : "end";
}

function labelYAt(cy: number, angle: number, radius: number): number {
  const sin = Math.sin(angle);
  const y = cy + sin * (radius + 14);
  // Сверху подпись прижимается под кромку кадра, снизу — поднимается: базовая
  // линия текста иначе вылезает за кадр на верхней и нижней дугах.
  if (Math.abs(Math.cos(angle)) < 0.2) return sin < 0 ? y - 4 : y + 10;
  return y + 4;
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}
