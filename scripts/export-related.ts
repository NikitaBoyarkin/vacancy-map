#!/usr/bin/env bun
/**
 * Экспорт индекса `src/lib/related.ts` в плоский JSON для Neo4j.
 *
 * Не переписываем алгоритм на Python: `:RELATED_TO` в БД строится ровно тем
 * же `buildRelated`, что кормит блок «Похожие» и мини-граф на странице
 * вакансии. Поэтому инварианты (взаимность, объяснённая причина, минимум
 * два соседа) в Neo4j не могут разойтись с сайтом.
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import YAML from "yaml";
import { buildRelated, type RelatableRow } from "../src/lib/related";

const notesDir = new URL("../src/content/vacancies/", import.meta.url);
const rows: RelatableRow[] = [];

for (const name of readdirSync(notesDir)) {
  if (!/^[0-9]+\.md$/.test(name)) continue;
  const text = readFileSync(new URL(name, notesDir), "utf8");
  const frontmatter = text.match(/^---\s*\n(.*?)\n---\s*\n/s)?.[1];
  if (!frontmatter) continue;
  const data = YAML.parse(frontmatter);
  rows.push({
    id: data.id,
    title: data.title,
    company: data.company,
    city: data.city,
    role: data.role,
    experience: data.experience,
    mid: data.mid ?? null,
  });
}

const related = buildRelated(rows);
const out: { src: number; dst: number; reason: string; rank: number }[] = [];
for (const [src, items] of [...related.entries()].sort((a, b) => a[0] - b[0])) {
  items.forEach((item, rank) => {
    out.push({ src, dst: item.id, reason: item.reason, rank });
  });
}

writeFileSync(
  new URL("../neo4j/sources/related_to.json", import.meta.url),
  `${JSON.stringify(out, null, 1)}\n`,
);
console.log(`related_to: ${out.length} связей из ${rows.length} вакансий`);
