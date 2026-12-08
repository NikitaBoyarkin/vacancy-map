/**
 * `/sitemap.xml` — every prerendered URL, one `<url>` each.
 *
 * Hand-rolled instead of `@astrojs/sitemap`: the sitemap is a loop over the
 * routes the build already knows, and a dependency here would have to be
 * version-matched against Astro for no gain.
 *
 * `lastmod` is the snapshot date, not the build date — the pages change when
 * the data does, and a sitemap that claims "changed today" every morning trains
 * crawlers to ignore it.
 */
import type { APIContext } from "astro";
import { getCollection } from "astro:content";
import { externalVacancies, hasSnapshotPair, stats } from "../lib/site";
import { cityIndex, companyIndex, ROLES, uniqueSlugs } from "../lib/aggregates";

const STATIC_PAGES = ["/", "/about/", "/eda/", "/role/", "/city/", "/company/", "/graph/", "/vacancy/"];

/** Must match the roles `src/pages/role/[role].astro` builds. */

export async function GET({ site }: APIContext): Promise<Response> {
  const origin = (site ?? new URL("https://nikitaboyarkin.github.io")).href.replace(/\/$/, "");
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const lastmod = stats().generated;

  const entries = await getCollection("vacancies");
  const rows = entries.map((entry) => entry.data);
  const ids = rows.map((row) => row.id).sort((a, b) => a - b);

  // The same slug maps the pages use — a sitemap with a different slug is a
  // sitemap full of 404s.
  const roleSlugs = uniqueSlugs([...ROLES]);
  const rolePaths = ROLES.map((role) => `/role/${roleSlugs.get(role) ?? role}/`);
  const cityPaths = cityIndex(rows).map((city) => `/city/${city.slug}/`);
  const companyPaths = companyIndex(rows, 60).map((item) => `/company/${item.slug}/`);
  const changePaths = hasSnapshotPair() ? ["/changes/"] : [];
  // Второй источник: у каждой карточки свой адрес, поэтому он в sitemap так же
  // обязателен, как страницы снимка — иначе тест паритета поймает «собрано, но
  // не объявлено».
  const sourcePaths = (externalVacancies()?.items ?? []).map(
    (item) => `/vacancy/source/${item.id}/`,
  );

  const paths = [
    ...STATIC_PAGES,
    ...rolePaths,
    ...cityPaths,
    ...companyPaths,
    ...changePaths,
    ...ids.map((id) => `/vacancy/${id}/`),
    ...sourcePaths,
  ];

  const urls = paths
    .map(
      (path) =>
        `  <url><loc>${origin}${base}${path}</loc><lastmod>${lastmod}</lastmod></url>`,
    )
    .join("\n");

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urls}\n` +
    `</urlset>\n`;

  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
