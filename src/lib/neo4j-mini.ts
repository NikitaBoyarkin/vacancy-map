/**
 * Build-time чтение мини-графов из Neo4j.
 *
 * Один кэш на процесс (`Symbol.for` на `globalThis`) — страниц вакансий и
 * компаний больше тысячи, а данные мини-графов одинаковы для всех: три запроса
 * на всю сборку вместо трёх на каждую страницу.
 *
 * Без `NEO4J_URI` возвращает `null`: мини-графы собираются из снимка, и CI
 * на GitHub Pages не зависит от базы.
 */

import neo4j from "neo4j-driver";
import type { RelatedItem, RelatedReason } from "./related";

export interface MiniNeighbour {
  id: number;
  reason: "city" | "role" | "company";
  rank: number;
}

export interface Neo4jMiniData {
  server: string;
  /** `:SIMILAR_TO` — соседи панели карты (`mini-graph.ts`), топ-4 на вакансию. */
  similar: Map<number, MiniNeighbour[]>;
  /** `:RELATED_TO` — блок «Похожие» и `related-graph.ts`, экспорт `related.ts`. */
  related: Map<number, RelatedItem[]>;
  /** `:AT_COMPANY` — вакансии работодателя для `company-graph.ts`. */
  companyVacancies: Map<string, number[]>;
}

const CACHE = Symbol.for("vacancy-map.neo4j-mini");

async function connect(): Promise<Neo4jMiniData> {
  const driver = neo4j.driver(
    process.env.NEO4J_URI!.trim(),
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

      const similar: Map<number, MiniNeighbour[]> = new Map();
      for (const r of (
        await session.run(`
          MATCH (a:Vacancy)-[s:SIMILAR_TO]->(b:Vacancy)
          RETURN a.id AS src, b.id AS dst, s.reason AS reason, s.rank AS rank
          ORDER BY a.id, s.rank
        `)
      ).records) {
        const src = Number(r.get("src"));
        const list = similar.get(src) ?? [];
        list.push({
          id: Number(r.get("dst")),
          reason: String(r.get("reason")) as MiniNeighbour["reason"],
          rank: Number(r.get("rank") ?? 0),
        });
        similar.set(src, list);
      }

      const related: Map<number, RelatedItem[]> = new Map();
      for (const r of (
        await session.run(`
          MATCH (a:Vacancy)-[s:RELATED_TO]->(b:Vacancy)
          RETURN a.id AS src, b.id AS dst, b.title AS title,
                 b.company AS company, b.city AS city, s.reason AS reason
          ORDER BY a.id, s.rank
        `)
      ).records) {
        const src = Number(r.get("src"));
        const list = related.get(src) ?? [];
        list.push({
          id: Number(r.get("dst")),
          title: String(r.get("title") ?? ""),
          company: String(r.get("company") ?? ""),
          city: String(r.get("city") ?? ""),
          reason: String(r.get("reason")) as RelatedReason,
        });
        related.set(src, list);
      }

      const companyVacancies: Map<string, number[]> = new Map();
      for (const r of (
        await session.run(`
          MATCH (v:Vacancy)-[:AT_COMPANY]->(c:Company)
          RETURN c.name AS company, v.id AS id
          ORDER BY company, id
        `)
      ).records) {
        const company = String(r.get("company") ?? "");
        if (!company) continue;
        const list = companyVacancies.get(company) ?? [];
        list.push(Number(r.get("id")));
        companyVacancies.set(company, list);
      }

      return { server: version, similar, related, companyVacancies };
    } finally {
      await session.close();
    }
  } finally {
    await driver.close();
  }
}

export function loadNeo4jMini(): Promise<Neo4jMiniData | null> {
  if (!process.env.NEO4J_URI?.trim()) return Promise.resolve(null);
  const store = globalThis as typeof globalThis & {
    [CACHE]?: Promise<Neo4jMiniData | null>;
  };
  if (!store[CACHE]) {
    store[CACHE] = connect().catch((error) => {
      console.warn("[neo4j-mini] недоступна, мини-графы собираются из снимка:", error);
      return null;
    });
  }
  return store[CACHE];
}
