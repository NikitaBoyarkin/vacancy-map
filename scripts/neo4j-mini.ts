#!/usr/bin/env bun
/**
 * Снимок `:SIMILAR_TO` из Neo4j для мини-графа панели карты на клиенте.
 *
 * При `NEO4J_URI` пишет `public/assets/neo4j-mini.json` (Astro скопирует его
 * в `docs/assets/`). Без `NEO4J_URI` удаляет старый файл: клиент не должен
 * показывать связи из прошлой базы, когда сайт собран без неё.
 */

import { existsSync, unlinkSync, writeFileSync } from "node:fs";
import neo4j from "neo4j-driver";

const out = new URL("../public/assets/neo4j-mini.json", import.meta.url);
const uri = process.env.NEO4J_URI?.trim();

if (!uri) {
  if (existsSync(out)) unlinkSync(out);
  console.log("neo4j-mini: NEO4J_URI не задан, клиентский файл не создаётся");
  process.exit(0);
}

const driver = neo4j.driver(
  uri,
  neo4j.auth.basic(process.env.NEO4J_USERNAME ?? "neo4j", process.env.NEO4J_PASSWORD ?? ""),
  { disableLosslessIntegers: true },
);
try {
  await driver.getServerInfo();
  const session = driver.session();
  try {
    const version = String(
      (
        await session.run(
          "CALL dbms.components() YIELD versions RETURN versions[0] AS version LIMIT 1",
        )
      ).records[0]?.get("version") ?? "unknown",
    );
    const rows = (
      await session.run(`
        MATCH (a:Vacancy)-[s:SIMILAR_TO]->(b:Vacancy)
        RETURN a.id AS src, b.id AS dst, s.reason AS reason, s.rank AS rank
        ORDER BY a.id, s.rank
      `)
    ).records;
    const neighbours: Record<string, { id: number; reason: string; rank: number }[]> = {};
    for (const r of rows) {
      const src = String(r.get("src"));
      (neighbours[src] ??= []).push({
        id: Number(r.get("dst")),
        reason: String(r.get("reason")),
        rank: Number(r.get("rank") ?? 0),
      });
    }
    writeFileSync(
      out,
      `${JSON.stringify({ source: "neo4j", server: version, neighbours }, null, 1)}\n`,
    );
    console.log(`neo4j-mini: ${rows.length} связей из Neo4j ${version}`);
  } finally {
    await session.close();
  }
} finally {
  await driver.close();
}
