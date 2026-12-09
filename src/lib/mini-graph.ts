/**
 * Мини-граф выбранной вакансии: сама вакансия в центре, три хаба
 * (роль, город, компания) и до четырёх соседей по этим связям.
 *
 * Зачем: плавающая карточка называла вакансию, но не показывала, где она
 * стоит на рынке. Граф отвечает на второй вопрос тем же материалом, который
 * уже загружен страницей, — новых данных не требуется.
 *
 * Здесь нет ни DOM, ни `state`: раскладка чистая, поэтому проверяется
 * bun-тестом, а не глазами в браузере. Рисует `src/scripts/map.ts`.
 *
 * Три правила дороже остальных:
 *   - раскладка детерминирована: тот же `seed` и тот же `pool` дают те же
 *     координаты. Иначе граф «прыгает» при каждом повторном выборе;
 *   - сосед — это вакансия, а не подпись: у узла есть `vacancy`, и клик по нему
 *     должен вести к выбору, а не в никуда;
 *   - `mid === null` — не ноль: вакансия без вилки не притворяется дешёвой,
 *     поэтому в раскладке и в подписи это отдельное состояние.
 */

export type MiniKind = "vacancy" | "role" | "city" | "company";

/** Минимум полей точки, который нужен раскладке. */
export interface MiniVacancy {
  readonly id: number | string;
  readonly name: string;
  readonly company: string;
  readonly role: number;
  readonly city: number;
  readonly mid: number | null;
}

export interface MiniSeed extends MiniVacancy {}

export interface MiniNode {
  /** Уникальный ключ узла: `v:<id>`, `role`, `city`, `company`. */
  readonly key: string;
  readonly kind: MiniKind;
  readonly label: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** Сосед-вакансия: по нему можно перейти. У хаба и центра — `null`. */
  readonly vacancy: MiniVacancy | null;
  /** Узел, из которого пришло ребро; `null` — центр. */
  readonly parent: string | null;
  /** Направление от центра в радианах: по нему ставится подпись хаба. */
  readonly angle: number;
}

export interface MiniLink {
  readonly from: string;
  readonly to: string;
  readonly kind: MiniKind;
}

export interface MiniGraph {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly MiniNode[];
  readonly links: readonly MiniLink[];
  /** Текст для `aria-describedby`: что именно нарисовано. */
  readonly summary: string;
  /** Сколько соседей попало в граф (0 — вокруг только хабы). */
  readonly neighbours: number;
}

/* Кадр широкий и низкий: панель выбора стоит над картой, и высотный граф
   выталкивает кнопки за нижнюю кромку экрана. */
export const MINI_WIDTH = 320;
export const MINI_HEIGHT = 172;

const CX = MINI_WIDTH / 2;
const CY = MINI_HEIGHT / 2;
const R_HUB = 52;
const R_SIBLING = 76;
const R_CENTER = 11;
const R_HUB_NODE = 9;
const R_SIBLING_NODE = 5;
export const MINI_NEIGHBOURS = 4;

/** Порядок хаба на кольце: роль сверху, город справа-снизу, компания слева-снизу. */
const HUB_ANGLE: Record<"role" | "city" | "company", number> = {
  role: -Math.PI / 2,
  city: Math.PI / 6,
  company: (5 * Math.PI) / 6,
};

export function shortLabel(value: string, limit = 18): string {
  const text = (value ?? "").trim();
  if (text.length <= limit) return text;
  return text.slice(0, limit - 1).trimEnd() + "…";
}

/**
 * Соседи по связям, в порядке приоритета: сначала «тот же город и роль»
 * (вакансия действительно рядом), потом «та же роль», потом «та же компания».
 * Одна и та же вакансия не попадает дважды, и сам `seed` не попадает вовсе.
 */
export function pickNeighbours(
  seed: MiniSeed,
  pool: readonly MiniVacancy[],
  limit = MINI_NEIGHBOURS,
): { point: MiniVacancy; reason: "city" | "role" | "company" }[] {
  const taken = new Set<string>([String(seed.id)]);
  const out: { point: MiniVacancy; reason: "city" | "role" | "company" }[] = [];
  const company = seed.company.trim();

  const passes: { reason: "city" | "role" | "company"; match: (row: MiniVacancy) => boolean }[] = [
    { reason: "city", match: (row) => row.city === seed.city && row.role === seed.role },
    { reason: "role", match: (row) => row.role === seed.role },
    { reason: "company", match: (row) => company !== "" && row.company.trim() === company },
  ];

  for (const pass of passes) {
    for (const row of pool) {
      if (out.length >= limit) return out;
      const key = String(row.id);
      if (taken.has(key) || !pass.match(row)) continue;
      taken.add(key);
      out.push({ point: row, reason: pass.reason });
    }
  }
  return out;
}

export interface BuildMiniGraphInput {
  readonly seed: MiniSeed;
  readonly pool: readonly MiniVacancy[];
  readonly roleName: string;
  readonly cityName: string;
  readonly limit?: number;
}

export function buildMiniGraph(input: BuildMiniGraphInput): MiniGraph {
  const { seed, pool, roleName, cityName } = input;
  const limit = input.limit ?? MINI_NEIGHBOURS;

  const hubs: { kind: "role" | "city" | "company"; label: string }[] = [
    { kind: "role", label: shortLabel(roleName || "роль не указана") },
    { kind: "city", label: shortLabel(cityName || "город не указан") },
    { kind: "company", label: shortLabel(seed.company.trim() || "без компании") },
  ];

  const nodes: MiniNode[] = [
    {
      key: "center",
      kind: "vacancy",
      label: seed.name,
      x: CX,
      y: CY,
      r: R_CENTER,
      vacancy: null,
      parent: null,
      angle: 0,
    },
  ];
  const links: MiniLink[] = [];

  for (const hub of hubs) {
    const angle = HUB_ANGLE[hub.kind];
    nodes.push({
      key: hub.kind,
      kind: hub.kind,
      label: hub.label,
      x: round(CX + Math.cos(angle) * R_HUB),
      y: round(CY + Math.sin(angle) * R_HUB),
      r: R_HUB_NODE,
      vacancy: null,
      parent: "center",
      angle,
    });
    links.push({ from: "center", to: hub.kind, kind: hub.kind });
  }

  const neighbours = pickNeighbours(seed, pool, limit);
  neighbours.forEach((entry, index) => {
    // Соседи расходятся шире, чем ±26°: подпись верхнего хаба стоит ровно там,
    // куда они попадали при узком веере, и читалась как подпись соседа.
    const angle =
      HUB_ANGLE[entry.reason] + (index % 2 === 0 ? -0.85 : 0.85) + Math.floor(index / 2) * 0.14;
    const key = `v:${entry.point.id}`;
    nodes.push({
      key,
      kind: "vacancy",
      label: entry.point.name,
      x: round(CX + Math.cos(angle) * R_SIBLING),
      y: round(CY + Math.sin(angle) * R_SIBLING),
      r: R_SIBLING_NODE,
      vacancy: entry.point,
      parent: entry.reason,
      angle,
    });
    links.push({ from: entry.reason, to: key, kind: entry.reason });
  });

  const reasonWord = { city: "тот же город и роль", role: "та же роль", company: "та же компания" };
  const reasons = [...new Set(neighbours.map((entry) => reasonWord[entry.reason]))];
  const summary =
    `Связи вакансии: роль «${roleName || "не указана"}», город ${cityName || "не указан"}, ` +
    `компания ${seed.company.trim() || "не указана"}. ` +
    (neighbours.length
      ? `Рядом ${neighbours.length} ${plural(neighbours.length, "вакансия", "вакансии", "вакансий")} по связям: ${reasons.join(", ")}.`
      : "Соседей по этим связям в снимке нет.");

  return {
    width: MINI_WIDTH,
    height: MINI_HEIGHT,
    nodes,
    links,
    summary,
    neighbours: neighbours.length,
  };
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

function plural(n: number, one: string, few: string, many: string): string {
  if (n % 10 === 1 && n % 100 !== 11) return one;
  if (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) return few;
  return many;
}
