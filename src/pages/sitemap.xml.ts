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
import { stats } from "../lib/site";
import {
  changesStaticPaths,
  cityStaticPaths,
  companyStaticPaths,
  roleStaticPaths,
  sourceStaticPaths,
} from "../lib/routes";
import { vacancyStaticPaths } from "../lib/vacancy-paths";
import { LANGS } from "../i18n/lang";

const STATIC_PAGES = ["/", "/about/", "/eda/", "/role/", "/city/", "/company/", "/graph/", "/vacancy/"];

export async function GET({ site }: APIContext): Promise<Response> {
  const origin = (site ?? new URL("https://nikitaboyarkin.github.io")).href.replace(/\/$/, "");
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const lastmod = stats().generated;

  // Набор путей — тот же, что строит сборка, и берётся он из тех же генераторов:
  // скопировать сюда `uniqueSlugs`/`cityIndex`/`60` значило бы завести третью
  // копию правды, которая расходится молча и ловится только пост-сборочным
  // тестом паритета.
  const [roles, cities, companies, sources, changes, vacancies] = await Promise.all([
    roleStaticPaths(),
    cityStaticPaths(),
    companyStaticPaths(),
    sourceStaticPaths(),
    changesStaticPaths(),
    vacancyStaticPaths(),
  ]);

  const paths = [
    ...STATIC_PAGES,
    ...roles.map((item) => `/role/${item.params.role}/`),
    ...cities.map((item) => `/city/${item.params.slug}/`),
    ...companies.map((item) => `/company/${item.params.slug}/`),
    ...changes.map(() => "/changes/"),
    ...vacancies.map((item) => `/vacancy/${item.params.id}/`),
    ...sources.map((item) => `/vacancy/source/${item.params.id}/`),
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
