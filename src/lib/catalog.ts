/**
 * Каталог всех вакансий сайта: снимок hh (`src/content/vacancies/`) плюс
 * строки других источников (`public/assets/external.json`).
 *
 * Один источник правды для страниц, которые считают вакансии: доска, города,
 * компании, роли. Строка источника приводится к форме строки снимка:
 *   - роль и грейд — из заголовка (`data/build_web.py`), как у hh;
 *   - опыт — «не указан»: источник его не заполняет, и подставлять «без опыта»
 *     или «1–3 года» значило бы выдумать требование к кандидату;
 *   - дата — из источника или пустая: у Авито даты публикации нет, и дата
 *     съёмки не должна притворяться датой публикации;
 *   - вилка, валюта и gross — null: источники вилку не отдают, медианы её не
 *     видят (как и у вакансий hh без вилки).
 *
 * Файл серверный (читает файлы и `astro:content`): клиентские скрипты его не
 * импортируют.
 */
import { getCollection } from "astro:content";
import type { Experience, Role, Row } from "./aggregates";
import { externalVacancies, type ExternalVacancy } from "./site";

export type CatalogRow = Row & { title: string; source?: string; url?: string };

const ROLES: readonly string[] = ["продуктовый", "данные", "BI и веб", "системный", "другое"];

function roleOf(item: ExternalVacancy): Role {
  return (ROLES.includes(item.role ?? "") ? item.role : "другое") as Role;
}

export function externalRow(item: ExternalVacancy): CatalogRow {
  const grade = item.grade && item.grade !== "не указан" ? item.grade : null;
  return {
    id: item.id,
    title: item.title,
    company: item.company ?? "",
    city: item.city_primary || "Без города",
    role: roleOf(item),
    grade: grade as Row["grade"],
    experience: "не указан" as Experience,
    workplace: item.workplace || "не указан",
    salaryFrom: null,
    salaryTo: null,
    mid: null,
    currency: null,
    gross: null,
    published: item.published ?? "",
    source: item.source,
    url: item.url,
  };
}

export function externalRows(): CatalogRow[] {
  return (externalVacancies()?.items ?? []).map(externalRow);
}

/** Все строки сайта: вакансии снимка hh + другие источники. */
export async function allRows(): Promise<CatalogRow[]> {
  const entries = await getCollection("vacancies");
  return [...entries.map((entry) => entry.data), ...externalRows()];
}
