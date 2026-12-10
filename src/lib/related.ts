/**
 * Латеральные связи вакансий — блок «Похожие» по модели zettelkasten.
 *
 * Правило базы знаний: у атомарной заметки есть входящие и исходящие ссылки,
 * связь объяснена и двусторонняя. Здесь это значит три вещи:
 *
 * 1. Причина связи берётся из данных, а не из «похоже по названию»: та же
 *    компания → тот же город и роль → та же роль и опыт → та же роль.
 * 2. Ребро взаимное по построению: если A показывает B, то B показывает A.
 *    Иначе 64% связей были односторонними (`reciprocity` 36% до правила).
 * 3. У каждой вакансии не меньше `MIN_DEGREE` связей, если кандидатов на них
 *    хватает, а степень не больше `limit`. Пасс 2 добирает до `limit`, поэтому
 *    пол держится не везением отбора, а порядком пассов; пассы идут от самых
 *    бедных кандидатами узлов, так что вакансия без компании и без соседей по
 *    городу всё равно получает соседей по роли.
 *
 * Модуль чистый: ни `fs`, ни `astro:content`, ни DOM. Инварианты проверяет
 * `tests/related.test.ts` — в том числе на реальном снимке из `public/assets`.
 */
import type { Row } from "./aggregates";

/** Почему две вакансии связаны. Порядок в объявлении — порядок приоритета. */
export type RelatedReason = "company" | "city-role" | "role-experience" | "role";

export const REASON_LABEL: Record<RelatedReason, string> = {
  company: "та же компания",
  "city-role": "тот же город и роль",
  "role-experience": "та же роль и опыт",
  role: "та же роль",
};

const REASON_RANK: Record<RelatedReason, number> = {
  company: 0,
  "city-role": 1,
  "role-experience": 2,
  role: 3,
};

export interface RelatedItem {
  id: number;
  title: string;
  company: string;
  city: string;
  reason: RelatedReason;
}

/** Поля, которых достаточно для связи: фронтматтер заметки плюс заголовок. */
export type RelatableRow = Pick<Row, "id" | "company" | "city" | "role" | "experience" | "mid"> & {
  title: string;
};

/** Сколько соседей показывает одна страница. Шесть — как было до правила. */
export const RELATED_LIMIT = 6;

/**
 * Нижняя граница степени: меньше двух соседей — это тупик, а не заметка.
 * Модель zettelkasten требует, чтобы у атомарной заметки были связи с другими
 * заметками, а не только с оглавлением: вакансия, связанная одной ролью, в
 * графе читается как лист без продолжения. Держится пассом 2, который
 * добирает степень до `limit` (и, значит, не ниже этой границы), а проверяется
 * на реальном снимке — `tests/related.test.ts`.
 */
export const MIN_DEGREE = 2;

/**
 * Вес ребра по причине связи: та же компания — сильнее всего, «та же роль» —
 * слабее. Один словарь на «Похожие» и на граф `/graph/`, иначе толщина линии
 * на графе и порядок в блоке разошлись бы.
 */
export const REASON_WEIGHT: Record<RelatedReason, number> = {
  company: 1,
  "city-role": 0.7,
  "role-experience": 0.5,
  role: 0.35,
};

interface Candidate {
  id: number;
  reason: RelatedReason;
}

function key(...parts: string[]): string {
  return parts.join("\u0000");
}

/**
 * Индекс «похожих»: `id → соседи`, отсортированные по силе причины, затем по
 * вилке (дорогие первыми), затем по `id` — порядок детерминирован, поэтому
 * сборка не мерцает между запусками.
 */
export function buildRelated(
  rows: readonly RelatableRow[],
  limit = RELATED_LIMIT,
): Map<number, RelatedItem[]> {
  const byId = new Map(rows.map((row) => [row.id, row]));

  // Пары-кандидаты: одна пара — одна связь, причина — самая сильная из общих.
  const pairs = new Map<string, { a: number; b: number; reason: RelatedReason }>();
  const addBucket = (bucket: RelatableRow[], reason: RelatedReason) => {
    for (let i = 0; i < bucket.length; i += 1) {
      for (let j = i + 1; j < bucket.length; j += 1) {
        const left = bucket[i].id;
        const right = bucket[j].id;
        if (left === right) continue;
        const [a, b] = left < right ? [left, right] : [right, left];
        const pairKey = key(String(a), String(b));
        const known = pairs.get(pairKey);
        if (!known || REASON_RANK[reason] < REASON_RANK[known.reason]) {
          pairs.set(pairKey, { a, b, reason });
        }
      }
    }
  };

  const groups = new Map<string, RelatableRow[]>();
  const push = (bucket: string, row: RelatableRow) => {
    const list = groups.get(bucket);
    if (list) list.push(row);
    else groups.set(bucket, [row]);
  };

  for (const row of rows) {
    const company = row.company.trim();
    if (company) push(`c:${company}`, row);
    push(`cr:${key(row.city, row.role)}`, row);
    push(`re:${key(row.role, row.experience)}`, row);
    push(`r:${row.role}`, row);
  }
  for (const [bucket, list] of groups) {
    if (list.length < 2) continue;
    const reason: RelatedReason = bucket.startsWith("c:")
      ? "company"
      : bucket.startsWith("cr:")
        ? "city-role"
        : bucket.startsWith("re:")
          ? "role-experience"
          : "role";
    addBucket(list, reason);
  }

  // Списки кандидатов на узел.
  const candidates = new Map<number, Candidate[]>();
  for (const row of rows) candidates.set(row.id, []);
  const rank = (candidate: Candidate) => REASON_RANK[candidate.reason];
  const better = (x: Candidate, y: Candidate) => {
    if (rank(x) !== rank(y)) return rank(x) - rank(y);
    const mx = byId.get(x.id)?.mid ?? -1;
    const my = byId.get(y.id)?.mid ?? -1;
    if (mx !== my) return my - mx;
    return x.id - y.id;
  };
  for (const { a, b, reason } of pairs.values()) {
    candidates.get(a)?.push({ id: b, reason });
    candidates.get(b)?.push({ id: a, reason });
  }
  for (const list of candidates.values()) list.sort(better);

  const degree = new Map(rows.map((row) => [row.id, 0]));
  const chosen = new Map<number, Candidate[]>(rows.map((row) => [row.id, []]));
  const connect = (from: number, to: number, reason: RelatedReason) => {
    if (from === to) return;
    if ((degree.get(from) ?? 0) >= limit || (degree.get(to) ?? 0) >= limit) return;
    if (chosen.get(from)!.some((item) => item.id === to)) return;
    chosen.get(from)!.push({ id: to, reason });
    chosen.get(to)!.push({ id: from, reason });
    degree.set(from, (degree.get(from) ?? 0) + 1);
    degree.set(to, (degree.get(to) ?? 0) + 1);
  };

  // Пасс 1 — покрытие: первыми берут те, у кого кандидатов меньше всего.
  const byScarcity = [...rows].sort(
    (a, b) => (candidates.get(a.id)?.length ?? 0) - (candidates.get(b.id)?.length ?? 0) || a.id - b.id,
  );
  for (const row of byScarcity) {
    if ((degree.get(row.id) ?? 0) > 0) continue;
    for (const candidate of candidates.get(row.id) ?? []) {
      if ((degree.get(candidate.id) ?? 0) >= limit) continue;
      connect(row.id, candidate.id, candidate.reason);
      break;
    }
  }

  // Пасс 2 — добор до лимита. Партнёр выбирается по силе причины, затем по
  // самой свободной степени: без второго критерия последние узлы в списке
  // остаются с тремя связями, потому что все дешёвые партнёры уже набрали шесть.
  for (const row of rows) {
    while ((degree.get(row.id) ?? 0) < limit) {
      let best: Candidate | null = null;
      for (const candidate of candidates.get(row.id) ?? []) {
        if (chosen.get(row.id)!.some((item) => item.id === candidate.id)) continue;
        if ((degree.get(candidate.id) ?? 0) >= limit) continue;
        if (
          !best ||
          rank(candidate) < rank(best) ||
          (rank(candidate) === rank(best) &&
            (degree.get(candidate.id) ?? 0) < (degree.get(best.id) ?? 0)) ||
          (rank(candidate) === rank(best) &&
            (degree.get(candidate.id) ?? 0) === (degree.get(best.id) ?? 0) &&
            better(candidate, best) < 0)
        ) {
          best = candidate;
        }
      }
      if (!best) break;
      connect(row.id, best.id, best.reason);
    }
  }

  const out = new Map<number, RelatedItem[]>();
  for (const row of rows) {
    const list = (chosen.get(row.id) ?? [])
      .slice()
      .sort(better)
      .map((candidate) => {
        const other = byId.get(candidate.id)!;
        return {
          id: other.id,
          title: other.title,
          company: other.company,
          city: other.city,
          reason: candidate.reason,
        };
      });
    out.set(row.id, list);
  }
  return out;
}

export interface RelatedStats {
  /** Сколько вакансий в индексе. */
  total: number;
  /** Хотя бы одна латеральная связь. */
  linked: number;
  /** Ни одной — то, что в базе знаний называется orphan. */
  orphans: number;
  /** Пар связей: неориентированных рёбер. */
  edges: number;
  medianDegree: number;
  /** Наименьшая степень: сколько соседей у самой бедной вакансии. */
  minDegree: number;
  maxDegree: number;
  /** Сколько связей объяснено каждой причиной (сумма по рёбрам). */
  byReason: Record<RelatedReason, number>;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function relatedStats(
  rows: readonly RelatableRow[],
  index: Map<number, RelatedItem[]>,
): RelatedStats {
  const degrees = rows.map((row) => index.get(row.id)?.length ?? 0);
  const byReason: Record<RelatedReason, number> = {
    company: 0,
    "city-role": 0,
    "role-experience": 0,
    role: 0,
  };
  for (const row of rows) {
    for (const item of index.get(row.id) ?? []) byReason[item.reason] += 1;
  }
  const linked = degrees.filter((value) => value > 0).length;
  return {
    total: rows.length,
    linked,
    orphans: rows.length - linked,
    edges: degrees.reduce((sum, value) => sum + value, 0) / 2,
    medianDegree: median(degrees),
    minDegree: degrees.length ? Math.min(...degrees) : 0,
    maxDegree: Math.max(0, ...degrees),
    byReason,
  };
}
