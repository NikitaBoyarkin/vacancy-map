// Dev-only: which file on disk renders the route you are looking at.
//
// `DevSourcePanel.astro` prints the answer, so the path of the page you have open
// can be copied in one click and handed to Zed, a shell or an agent. Nothing here
// runs in a build: the only caller sits inside an `import.meta.env.DEV` branch,
// which Astro folds to `false`, so `node:fs` never reaches a page.
//
// Three passes, most specific first:
//   1. a vacancy page — `src/content/vacancies/<id>.md` is the file you author,
//      not the `vacancy/[id].astro` wrapper that renders it;
//   2. a static page — one URL per non-dynamic `.astro` file;
//   3. a dynamic page — the pattern is derived from the filename, so a new
//      `src/pages/city/[slug].astro` needs no entry in a table here.
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { stripBase } from "../i18n/lang";

export interface DevSource {
  /** Absolute path — what you paste into an editor, a shell or an agent. */
  abs: string;
  /** Repo-relative path — what the panel prints, short enough to read. */
  rel: string;
  /** `content` — the note you author; `page` — the route that renders it. */
  kind: "content" | "page";
}

const posix = (p: string) => p.split(path.sep).join("/");

/** `/city/x/` and `/city/x` are one route; `/` stays `/`. The `/vacancy-map` base goes first. */
export function normalizeRoute(pathname: string): string {
  const bare = (stripBase(pathname).split(/[?#]/)[0] ?? "").replace(/\/{2,}/g, "/");
  const trimmed = bare.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/** Every `.astro` file under `src/pages`, repo-relative and posix. */
function walk(dir: string, found: string[] = []): string[] {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    // A page tree that is not there yet is not an error: the panel just stays quiet.
    return found;
  }
  for (const entry of entries) {
    if (entry.name.startsWith("_")) continue;
    const rel = posix(path.join(dir, entry.name));
    if (entry.isDirectory()) walk(rel, found);
    else if (entry.name.endsWith(".astro")) found.push(rel);
  }
  return found;
}

/** `/city/[slug]` → `^/city/[^/]+$`; `[...slug]` takes the rest, empty included. */
function patternOf(url: string): RegExp {
  const REST = "\u0000";
  const source = url
    .split("/")
    .map((segment) => {
      if (segment.startsWith("[...")) return REST;
      if (/^\[.+\]$/.test(segment)) return "[^/]+";
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");
  // `/[…rest]` must also match the bare parent route: `/changes/[...slug]` renders
  // `/changes/` too, and `^/changes/.*$` would miss it.
  return new RegExp(`^${source.replace(REST, ".*").replace(/\/\.\*$/, "(?:/.*)?")}$`);
}

interface RouteTable {
  static: Map<string, string>;
  dynamic: Array<{ re: RegExp; rel: string }>;
}

function buildRoutes(): RouteTable {
  const table: RouteTable = { static: new Map(), dynamic: [] };
  for (const rel of walk("src/pages")) {
    const url = rel
      .replace(/^src\/pages/, "")
      .replace(/\.astro$/, "")
      .replace(/\/index$/, "");
    if (url.includes("[")) table.dynamic.push({ re: patternOf(url), rel });
    else table.static.set(normalizeRoute(url), rel);
  }
  // Longest pattern first: `/vacancy/source/x` must beat nothing, but a future
  // `/city/[slug]/extra` must beat `/city/[slug]`.
  table.dynamic.sort((a, b) => b.re.source.length - a.re.source.length);
  return table;
}

let table: RouteTable | null = null;

/** `/vacancy/139695811/` and `/en/vacancy/139695811/` share one note. */
const VACANCY_NOTE = /^\/(?:en\/)?vacancy\/([^/]+)$/;

function resolve(route: string): DevSource | null {
  const vacancy = route.match(VACANCY_NOTE);
  if (vacancy?.[1]) {
    const rel = `src/content/vacancies/${vacancy[1]}.md`;
    if (existsSync(rel)) return { abs: path.resolve(rel), rel, kind: "content" };
  }

  table ??= buildRoutes();
  const rel = table.static.get(route) ?? table.dynamic.find((r) => r.re.test(route))?.rel;
  return rel ? { abs: path.resolve(rel), rel, kind: "page" } : null;
}

/** Source file behind `pathname`, or `null` for an unmapped route (endpoints,
 *  redirects, a 404). Dev only. */
export function sourceForPath(pathname: string): DevSource | null {
  const route = normalizeRoute(pathname);
  const found = resolve(route);
  if (found) return found;

  // A page or a note created since the table was built is not in it: Astro's dev
  // server reloads the content module without re-running this one. One rebuild on
  // a miss keeps a fresh file findable until a restart; a genuine miss (an
  // endpoint, a 404) pays a single directory walk.
  table = null;
  return resolve(route);
}
