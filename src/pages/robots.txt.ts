import type { APIContext } from "astro";

/**
 * The old comment here said "no sitemap — when the site grows past a handful of
 * routes". It has: 554 prerendered pages, one per vacancy. The sitemap is
 * `src/pages/sitemap.xml.ts`; robots only needs to point at it.
 */
export const GET = ({ site }: APIContext) => {
  const origin = (site ?? new URL("https://nikitaboyarkin.github.io")).href.replace(/\/$/, "");
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const body = `User-agent: *\nAllow: /\n\nSitemap: ${origin}${base}/sitemap.xml\n`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
