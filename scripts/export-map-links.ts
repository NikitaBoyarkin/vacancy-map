#!/usr/bin/env bun
/**
 * Экспорт рёбер связей вакансий для слоя «Связи» на карте `/`.
 *
 * Источник — ровно тот `buildRelated` (`src/lib/related.ts`), что кормит блок
 * «Похожие» на странице вакансии, граф `/graph/` и `:RELATED_TO` в Neo4j.
 * Никакого второго алгоритма «похожести»: причина ребра и взаимность не могут
 * разойтись между картой и остальным сайтом.
 *
 * Вход — `public/assets/vacancies.json`, тот же снимок, что грузит карта:
 * набор id совпадает по построению и не зависит от того, успели ли пересобрать
 * заметки `src/content/vacancies/`. Запускается в `prebuild`.
 */

import { readFileSync, writeFileSync } from "node:fs";
import {
  REASON_WEIGHT,
  buildRelated,
  type RelatedReason,
  type RelatableRow,
} from "../src/lib/related";

const REASONS = Object.keys(REASON_WEIGHT) as RelatedReason[];
const snapshot = JSON.parse(
  readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
);

// Кортеж `vacancies`: 0 id, 1 название, 2 индекс города, 5 компания,
// 8 середина вилки, 13 индекс роли, 14 индекс опыта. Подписи берём из тех же
// массивов снимка, что и `map.ts`, — без второй таблицы соответствий.
const rows: RelatableRow[] = snapshot.vacancies.map((row: (string | number | null)[]) => ({
  id: Number(row[0]),
  title: String(row[1] ?? ""),
  company: String(row[5] ?? ""),
  city: String(snapshot.cities[Number(row[2])]?.[0] ?? ""),
  role: String(snapshot.roles[Number(row[13])] ?? ""),
  experience: String(snapshot.experience[Number(row[14])] ?? ""),
  mid: row[8] == null ? null : Number(row[8]),
}));

const related = buildRelated(rows);
/** Одно неориентированное ребро на пару, причина — самая сильная из `buildRelated`. */
const edges = new Map<string, [number, number, number]>();
for (const [src, items] of related) {
  for (const item of items) {
    const [a, b] = src < item.id ? [src, item.id] : [item.id, src];
    const key = `${a}\0${b}`;
    const reasonIndex = REASONS.indexOf(item.reason);
    const prev = edges.get(key);
    if (!prev || reasonIndex < prev[2]) edges.set(key, [a, b, reasonIndex]);
  }
}

const sorted = [...edges.values()].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
writeFileSync(
  new URL("../public/assets/related-links.json", import.meta.url),
  `${JSON.stringify({ reasons: REASONS, nodes: rows.length, edges: sorted })}\n`,
);
console.log(`related-links: ${sorted.length} рёбер из ${rows.length} вакансий`);
