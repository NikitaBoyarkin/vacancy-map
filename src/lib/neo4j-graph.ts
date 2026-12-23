/**
 * Build-time адаптер Neo4j → `GraphData` для `/graph/`.
 *
 * Узел остаётся коллекцией вакансий (каждый узел обязан иметь страницу), а
 * латеральные связи приходят из Neo4j:
 *   - `[:SIMILAR_TO]` между вакансиями (причина `city`/`role`/`company`,
 *     топ-4 по `pickNeighbours` из `mini-graph.ts`) — для графа вакансий;
 *   - агрегаты `HAS_ROLE` / `IN_CITY` / `AT_COMPANY` — для графа рынка.
 *
 * Без `NEO4J_URI` (например, в CI на GitHub Pages) модуль возвращает `null`,
 * и страница собирается прежним статическим билдером: сборка не требует БД.
 * Все значения приходят параметрами, идентификаторы не интерполируются.
 */

import neo4j from "neo4j-driver";
import { REASON_WEIGHT } from "./related";
import type { GraphLink } from "./vacancy-graph";

export interface Neo4jGraphData {
  /** Версия ядра, например `5.26.35` — для подписи источника на странице. */
  server: string;
  /** Ребра `vacancy:<id>` ↔ `vacancy:<id>` для графа вакансий. */
  vacancySignals: GraphLink[];
  /** Ребра `company:<name>` / `city:<name>` → `role:<name>` / `city:<name>`. */
  marketSignals: GraphLink[];
  /** Уникальных пар `:SIMILAR_TO` (после схлопывания встречных). */
  pairs: number;
}

const REASON_WEIGHT_NEO4J: Record<string, number> = {
  city: REASON_WEIGHT["city-role"],
  role: REASON_WEIGHT.role,
  company: REASON_WEIGHT.company,
};

const signalWeight = (count: number): number => Math.min(1, 0.35 + 0.12 * count);

export async function loadNeo4jGraph(): Promise<Neo4jGraphData | null> {
  const uri = process.env.NEO4J_URI?.trim();
  if (!uri) return null;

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
        (await session.run(
          "CALL dbms.components() YIELD versions RETURN versions[0] AS version LIMIT 1",
        ))
          .records[0]?.get("version") ?? "unknown",
      );

      // :SIMILAR_TO строится для каждой вакансии отдельно, поэтому встречные
      // пары схлопываем: в графе одно ребро на пару, вес — по сильной причине.
      const similar = await session.run(`
        MATCH (a:Vacancy)-[s:SIMILAR_TO]->(b:Vacancy)
        WHERE a.role = b.role
        RETURN a.id AS src, b.id AS dst, s.reason AS reason
      `);
      const vacancyPairs = new Map<string, GraphLink>();
      for (const record of similar.records) {
        const src = Number(record.get("src"));
        const dst = Number(record.get("dst"));
        if (!Number.isFinite(src) || !Number.isFinite(dst) || src === dst) continue;
        const reason = String(record.get("reason") ?? "role");
        const weight = REASON_WEIGHT_NEO4J[reason] ?? REASON_WEIGHT.role;
        const key = src < dst ? `${src}\0${dst}` : `${dst}\0${src}`;
        const existing = vacancyPairs.get(key);
        if (!existing || weight > existing.weight) {
          vacancyPairs.set(key, {
            source: `vacancy:${src}`,
            target: `vacancy:${dst}`,
            weight,
            type: "signal",
          });
        }
      }

      // Латеральные связи рынка: компания → роль/город, город → роль.
      // Те же три агрегата, что в buildMarketGraph, но посчитанные в Neo4j.
      const companyRole = await session.run(`
        MATCH (v:Vacancy)-[:HAS_ROLE]->(r:Role)
        MATCH (v)-[:AT_COMPANY]->(c:Company)
        WITH c.name AS company, r.name AS role, count(v) AS n
        RETURN company, role, n
      `);
      const companyCity = await session.run(`
        MATCH (v:Vacancy)-[:AT_COMPANY]->(c:Company)
        MATCH (v)-[:IN_CITY]->(ci:City)
        WITH c.name AS company, ci.name AS city, count(v) AS n
        RETURN company, city, n
      `);
      const cityRole = await session.run(`
        MATCH (v:Vacancy)-[:HAS_ROLE]->(r:Role)
        MATCH (v)-[:IN_CITY]->(ci:City)
        WITH ci.name AS city, r.name AS role, count(v) AS n
        RETURN city, role, n
      `);
      const marketSignals: GraphLink[] = [];
      for (const [records, fromKey, toKey, fromPrefix, toPrefix] of [
        [companyRole.records, "company", "role", "company:", "role:"],
        [companyCity.records, "company", "city", "company:", "city:"],
        [cityRole.records, "city", "role", "city:", "role:"],
      ] as const) {
        for (const record of records) {
          const from = String(record.get(fromKey) ?? "");
          const to = String(record.get(toKey) ?? "");
          const n = Number(record.get("n") ?? 0);
          if (!from || !to || n <= 0) continue;
          marketSignals.push({
            source: `${fromPrefix}${from}`,
            target: `${toPrefix}${to}`,
            weight: signalWeight(n),
            type: "signal",
          });
        }
      }

      return {
        server: version,
        vacancySignals: [...vacancyPairs.values()],
        marketSignals,
        pairs: vacancyPairs.size,
      };
    } finally {
      await session.close();
    }
  } catch (error) {
    console.warn("[neo4j-graph] недоступна, граф собирается из снимка:", error);
    return null;
  } finally {
    await driver.close();
  }
}
