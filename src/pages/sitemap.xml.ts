/**
 * `/sitemap.xml` — every prerendered URL, one `<url>` each, in both languages.
 *
 * Hand-rolled instead of `@astrojs/sitemap`: the sitemap is a loop over the
 * routes the build already knows, and a dependency here would have to be
 * version-matched against Astro for no gain.
 *
 * Два языка — не два sitemap'а, а по два `<url>` на страницу с `xhtml:link`
 * друг на друга: так поисковик видит пару и не считает английскую страницу
 * дублем русского текста. `x-default` ведёт на русскую версию — она дефолтная.
 *
 * `lastmod` is the snapshot date, not the build date — the pages change when
 * the data does, and a sitemap that claims "changed today" every morning trains
 * crawlers to ignore it.
 */
import type { APIContext } from "astro";
import { getCollection } from "astro:content";
import { externalVacancies, hasSnapshotPair, stats } from "../lib/site";
import { cityIndex, companyIndex, ROLES, uniqueSlugs } from "../lib/aggregates";
import { LANGS } from "../i18n/lang";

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

  const absolute = (lang: "ru" | "en", path: string) =>
    `${origin}${base}${lang === "en" ? "/en" : ""}${path === "/" ? "/" : path}`.replace(
      /([^:])\/{2,}/g,
      "$1/",
    );

  // Один блок на путь: русский `<url>` и английский `<url>` с взаимными
  // `xhtml:link`. `x-default` — на русскую версию.
  const urls = paths
    .flatMap((path) =>
      LANGS.map((lang) => {
        const alternates = [
          `<xhtml:link rel="alternate" hreflang="ru" href="${absolute("ru", path)}"/>`,
          `<xhtml:link rel="alternate" hreflang="en" href="${absolute("en", path)}"/>`,
          `<xhtml:link rel="alternate" hreflang="x-default" href="${absolute("ru", path)}"/>`,
        ].join("");
        return `  <url><loc>${absolute(lang, path)}</loc><lastmod>${lastmod}</lastmod>${alternates}</url>`;
      }),
    )
    .join("\n");

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
    `${urls}\n` +
    `</urlset>\n`;

  return new Response(xml, {
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
