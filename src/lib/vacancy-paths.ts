/**
 * `getStaticPaths` страницы вакансии снимка — один генератор на два языка.
 *
 * У `/vacancy/<id>/` теперь два файла-маршрута (русский в корне и английский под
 * `/en/`), и параметры у них обязаны совпадать: слаг, разошедшийся между
 * версиями, даёт английскую страницу по адресу, которого нет по-русски.
 * Поэтому список считается здесь, а маршруты только ссылаются на функцию —
 * так же, как `src/lib/routes.ts` для города, компании и роли.
 *
 * Почему отдельный модуль, а не функция в `frontmatter` страницы: `getStaticPaths`
 * уезжает в собственный prerender-чанк, и всё, на что он ссылается, должно быть
 * импортом. Локальный хелпер или module-scope `const` бандлер вырезает вместе с
 * чанком, и сборка падает `X is not defined`. Здесь локального контекста нет
 * вовсе: только импорты.
 */
import { getCollection } from "astro:content";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildRelated } from "./related";
import { loadNeo4jMini } from "./neo4j-mini";
import type { VacancyDescription } from "./description";
import { cellFor, cityIndex, companyIndex, ROLES, uniqueSlugs, type Row } from "./aggregates";

export async function vacancyStaticPaths() {
  const entries = await getCollection("vacancies");
  // Кэш описаний читается один раз на билд: `getCollection` и разбор JSON на
  // каждую из ~730 вакансий превратили бы сборку в квадратичную.
  const descriptionFile = join(process.cwd(), "data", "descriptions", `${entries[0]?.data.snapshot}.json`);
  const descriptions: Record<string, VacancyDescription> = existsSync(descriptionFile)
    ? (JSON.parse(readFileSync(descriptionFile, "utf8")).items ?? {})
    : {};
  const rows: (Row & { entry: (typeof entries)[number]; title: string })[] = entries.map((entry) => ({
    entry,
    title: entry.data.title,
    id: entry.data.id,
    company: entry.data.company,
    city: entry.data.city,
    role: entry.data.role,
    grade: entry.data.grade,
    experience: entry.data.experience,
    workplace: entry.data.workplace,
    salaryFrom: entry.data.salaryFrom,
    salaryTo: entry.data.salaryTo,
    mid: entry.data.mid,
    currency: entry.data.currency,
    gross: entry.data.gross,
    published: entry.data.published,
  }));

  // Один индекс на весь билд: ссылка на компанию обязана вести на существующий
  // адрес, а страница есть только при n >= 3 (`companyIndex`).
  const companySlugs = new Map(
    companyIndex(rows, 60).map((item) => [item.company.trim() || "Без компании", item.slug]),
  );
  const citySlugs = new Map(cityIndex(rows).map((item) => [item.city, item.slug]));
  const roleSlugs = uniqueSlugs([...ROLES]);

  // Латеральные связи считаются один раз на весь билд: `buildRelated` держит
  // двусторонность и объясняет причину («та же компания» и т.д.), а не просто
  // «похоже по названию». Инварианты — в `tests/related.test.ts`.
  const mini = await loadNeo4jMini();
  const relatedIndex = mini?.related ?? buildRelated(rows);
  const relatedSource = mini ? `Neo4j ${mini.server} · :RELATED_TO` : undefined;

  return rows.map((row) => {
    // Медиана ступени считается один раз на билд, а не на каждый рендер.
    const cell = cellFor(rows, { role: row.role, experience: row.experience });

    const companySlug = companySlugs.get(row.company.trim() || "Без компании");
    const roleSlug = roleSlugs.get(row.role);
    const citySlug = citySlugs.get(row.city);

    return {
      params: { id: String(row.id) },
      props: {
        entry: row.entry,
        related: relatedIndex.get(row.id) ?? [],
        relatedSource,
        cell,
        // Пути без `base` и без языка: префикс ставит страница через `href()`.
        companyHref: companySlug ? `/company/${companySlug}/` : null,
        roleHref: roleSlug ? `/role/${roleSlug}/` : null,
        cityHref: citySlug ? `/city/${citySlug}/` : null,
        vacancyDescription: descriptions[String(row.id)] ?? null,
      },
    };
  });
}
