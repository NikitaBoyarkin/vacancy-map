/**
 * Латеральные связи «Похожие»: то, что иначе видно только глазами в браузере.
 *
 * Держим три обещания модели zettelkasten: причина связи названа, ребро взаимное,
 * у вакансии есть хотя бы один сосед — и всё это на реальном снимке, а не только
 * на синтетике. Плюс потолок в шесть связей: без него популярная компания
 * превращает страницу вакансии в список из тридцати пунктов.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { Experience, Role } from "../src/lib/aggregates";
import {
  MIN_DEGREE,
  RELATED_LIMIT,
  REASON_LABEL,
  buildRelated,
  relatedStats,
  type RelatableRow,
} from "../src/lib/related";

const row = (over: Partial<RelatableRow>): RelatableRow => ({
  id: 1,
  title: "Аналитик",
  company: "Компания",
  city: "Москва",
  role: "данные" as Role,
  experience: "1–3 года" as Experience,
  mid: null,
  ...over,
});

function assertSymmetric(rows: RelatableRow[], index: ReturnType<typeof buildRelated>) {
  const byId = new Map(rows.map((item) => [item.id, item]));
  for (const item of rows) {
    const list = index.get(item.id) ?? [];
    expect(list.length).toBeGreaterThan(0);
    expect(list.length).toBeLessThanOrEqual(RELATED_LIMIT);
    for (const neighbor of list) {
      expect(neighbor.id).not.toBe(item.id);
      expect(byId.has(neighbor.id)).toBe(true);
      const back = (index.get(neighbor.id) ?? []).find((entry) => entry.id === item.id);
      expect(back).toBeDefined();
      // Причина у пары одна с обеих сторон, иначе подпись зависит от того,
      // с какой страницы читатель пришёл.
      expect(back?.reason).toBe(neighbor.reason);
    }
  }
}

describe("buildRelated", () => {
  const rows: RelatableRow[] = [
    row({ id: 1, company: "А", city: "Москва", role: "данные" as Role, mid: 100000 }),
    row({ id: 2, company: "А", city: "Москва", role: "данные" as Role, mid: 200000 }),
    row({ id: 3, company: "Б", city: "Казань", role: "BI и веб" as Role, mid: 150000 }),
    row({ id: 4, company: "Б", city: "Казань", role: "BI и веб" as Role, experience: "3–6 лет" as Experience }),
    row({ id: 5, company: "В", city: "Сочи", role: "системный" as Role }),
    row({ id: 6, company: "Г", city: "Сочи", role: "системный" as Role }),
  ];
  const index = buildRelated(rows);

  test("каждая вакансия имеет соседа, и связь взаимна", () => {
    assertSymmetric(rows, index);
  });

  test("причина — самая сильная из общих признаков", () => {
    const pair = (a: number, b: number) =>
      (index.get(a) ?? []).find((item) => item.id === b)?.reason;
    expect(pair(1, 2)).toBe("company");
    expect(pair(3, 4)).toBe("company");
    // Разные компании, но одинаковые город, роль и опыт — связь по городу и роли.
    const twins = buildRelated([
      row({ id: 7, company: "Д", city: "Казань", role: "BI и веб" as Role }),
      row({ id: 8, company: "Е", city: "Казань", role: "BI и веб" as Role }),
    ]);
    expect(twins.get(7)?.[0].reason).toBe("city-role");
    expect(REASON_LABEL[twins.get(7)![0].reason]).toBe("тот же город и роль");
  });

  test("сирота без компании и без соседей по городу держится на роли", () => {
    const lonely = buildRelated([
      row({ id: 10, company: "", city: "Анапа", role: "другое" as Role }),
      row({ id: 11, company: "", city: "Тула", role: "другое" as Role, experience: "6+ лет" as Experience }),
    ]);
    expect(lonely.get(10)?.[0].id).toBe(11);
    expect(["role-experience", "role"]).toContain(lonely.get(10)![0].reason);
  });

  test("степень не превышает лимит даже в большой компании", () => {
    const crowd = Array.from({ length: 40 }, (_, i) =>
      row({ id: 100 + i, company: "Ozon", city: "Москва", role: "данные" as Role }),
    );
    const graph = buildRelated(crowd);
    assertSymmetric(crowd, graph);
    // Потолок — ограничение, пол — гарантия. Добивать каждого ровно до шести
    // значит требовать от жадного отбора совершенной регуляризации: тест
    // проверяет обе границы, а не удачу конкретного прохода.
    for (const list of graph.values()) {
      expect(list.length).toBeLessThanOrEqual(RELATED_LIMIT);
      expect(list.length).toBeGreaterThanOrEqual(MIN_DEGREE);
    }
  });

  test("порядок детерминирован", () => {
    const first = buildRelated(rows);
    const second = buildRelated(rows);
    expect([...first.entries()]).toEqual([...second.entries()]);
  });
});

describe("relatedStats", () => {
  const rows: RelatableRow[] = [
    row({ id: 1, company: "А" }),
    row({ id: 2, company: "А" }),
    row({ id: 3, company: "Б", city: "Казань", role: "BI и веб" as Role }),
    row({ id: 4, company: "Б", city: "Казань", role: "BI и веб" as Role }),
    row({ id: 5, company: "В", city: "Сочи", role: "системный" as Role }),
    row({ id: 6, company: "Г", city: "Анапа", role: "системный" as Role }),
  ];
  const stats = relatedStats(rows, buildRelated(rows));

  test("сирот нет, счётчики сходятся", () => {
    expect(stats.total).toBe(rows.length);
    expect(stats.orphans).toBe(0);
    expect(stats.linked).toBe(rows.length);
    // В этой синтетике у двух системных вакансий ровно по одному кандидату:
    // пол из двух держится там, где кандидатов на него хватает. Гарантия на
    // реальном снимке — в блоке «реальный снимок» ниже.
    expect(stats.minDegree).toBeGreaterThanOrEqual(1);
    expect((stats.byReason.company + stats.byReason["city-role"] +
      stats.byReason["role-experience"] + stats.byReason.role) / 2).toBe(stats.edges);
  });
});

describe("реальный снимок", () => {
  const snapshot = JSON.parse(
    readFileSync(new URL("../public/assets/vacancies.json", import.meta.url), "utf8"),
  ) as {
    roles: string[];
    experience: string[];
    cities: [string, ...unknown[]][];
    vacancies: [number, string, number, number, number, string, ...unknown[]][];
  };
  const rows: RelatableRow[] = snapshot.vacancies.map((item) => ({
    id: item[0],
    title: item[1],
    city: snapshot.cities[item[2]][0],
    company: (item[5] ?? "").trim(),
    mid: (item[8] as number | null) ?? null,
    role: snapshot.roles[item[13] as number] as Role,
    experience: snapshot.experience[item[14] as number] as Experience,
  }));

  test("ни одной вакансии без соседей, пол из двух держится, все связи взаимны", () => {
    const index = buildRelated(rows);
    const stats = relatedStats(rows, index);
    expect(stats.orphans).toBe(0);
    expect(stats.minDegree).toBeGreaterThanOrEqual(MIN_DEGREE);
    expect(stats.maxDegree).toBeLessThanOrEqual(RELATED_LIMIT);
    assertSymmetric(rows, index);
  });
});
