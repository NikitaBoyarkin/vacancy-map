/**
 * `getStaticPaths` для динамических маршрутов — один генератор на язык.
 *
 * У каждой такой страницы теперь два файла: русский в корне и английский под
 * `/en/`. Скопировать `getStaticPaths` в оба — значит завести вторую копию
 * правды: слаг, разошедшийся между версиями, даёт английскую страницу по
 * адресу, которого нет по-русски, и наоборот. Поэтому параметры считаются
 * здесь, а файлы маршрутов только ссылаются на функцию.
 *
 * Импортированная функция переживает вынос `getStaticPaths` в отдельный
 * prerender-чанк — в отличие от локального хелпера в frontmatter, который
 * Astro оттуда выбрасывает и падает с «X is not defined».
 */

import { getCollection } from "astro:content";
import { cityIndex, companyIndex, ROLES, uniqueSlugs } from "./aggregates";
import type { VacancyRow } from "./vacancy-graph";
import { externalVacancies, hasSnapshotPair } from "./site";

/** `/city/<slug>/` — города, у которых есть вакансии сверх порога. */
export async function cityStaticPaths() {
  const entries = await getCollection("vacancies");
  const rows: VacancyRow[] = entries.map((entry) => entry.data);
  return cityIndex(rows).map((city) => ({
    params: { slug: city.slug },
    props: { city: city.city, slug: city.slug },
  }));
}

/** `/company/<slug>/` — работодатели с `n >= 3` по снимку. */
export async function companyStaticPaths() {
  const entries = await getCollection("vacancies");
  const rows: VacancyRow[] = entries.map((entry) => entry.data);
  return companyIndex(rows, 60).map((entry) => ({
    params: { slug: entry.slug },
    props: { company: entry.company, slug: entry.slug },
  }));
}

/** `/role/<slug>/` — пять ролей снимка и их индексы. */
export function roleStaticPaths() {
  const slugs = uniqueSlugs([...ROLES]);
  return ROLES.map((role, index) => ({
    params: { role: slugs.get(role) ?? role },
    props: { role, index },
  }));
}

/** `/vacancy/source/<id>/` — другие источники (карьерные сайты Авито и Хабра). */
export function sourceStaticPaths() {
  const source = externalVacancies();
  if (!source) return [];
  return source.items.map((item) => ({
    params: { id: String(item.id) },
    props: {
      item,
      // «Похожие» и подпись источника — внутри своего источника: строка Авито
      // не должна вести на карточку Хабра и наоборот.
      others: source.items.filter((other) => other.source === item.source),
      generated: source.generated,
      origin: item.source,
    },
  }));
}

/** `/changes/` — существует только пока есть два снимка для сравнения. */
export function changesStaticPaths() {
  return hasSnapshotPair() ? [{ params: { slug: undefined } }] : [];
}
