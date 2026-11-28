import type { APIRoute } from "astro";

export const GET: APIRoute = () => {
  // ponytail: no sitemap | when: the site grows past a handful of routes
  const body = `User-agent: *\nAllow: /\n`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
