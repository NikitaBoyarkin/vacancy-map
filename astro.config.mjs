import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The site is served by GitHub Pages straight from `main/docs/`, so the build
// writes back into the folder the repository already publishes. Rewiring Pages
// to an Actions artifact would be the tidier home, but it moves the deployment
// for no reader-visible gain.
//
// `/vacancy-map/` is a *project* page, not a user page: without `base` every
// asset URL would resolve one level too high. Internal links go through
// `href()` in `src/i18n/lang.ts` (and `canonicalUrl()` for absolute ones),
// never a hand-written leading slash.

/**
 * `modulepreload` для подчанков карты.
 *
 * Astro печатает `<script type="module" src="…">` сам и не вставляет ссылки
 * на статические импорты этого чанка. Браузер узнаёт про них только после
 * того, как скачает и разберёт сам чанк, — и на медленной сети это вторая
 * очередь запросов там, где могла быть одна: замер на Fast 3G показывал
 * 0,7 с между «чанк доехал» и «все его импорты доехали».
 *
 * Хуков, отдающих граф чанков в HTML, у Astro нет, поэтому читаем собранный
 * HTML и сам чанк: имена хешированные, и другого способа узнать их на момент
 * сборки нет. Только две страницы карты — остальные не трогаем.
 */
function mapModulePreload() {
  const importsOf = (source) =>
    [...source.matchAll(/from\s*"(\.\/[^"]+\.js)"/g)].map((match) => match[1].slice(2));

  /** Все собранные страницы: у любой может быть входной модуль со своими импортами. */
  const htmlFiles = (dir, found = []) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) htmlFiles(full, found);
      else if (entry.name.endsWith(".html")) found.push(full);
    }
    return found;
  };

  return {
    name: "vacancy-map:modulepreload",
    hooks: {
      "astro:build:done": async ({ dir, logger }) => {
        // `dir` — file:// URL, а путь репозитория содержит пробелы: `pathname`
        // оставил бы `%20` и `existsSync` молча ничего не нашёл.
        const root = fileURLToPath(dir);
        let touched = 0;
        for (const file of htmlFiles(root)) {
          const html = await readFile(file, "utf8");
          if (html.includes('rel="modulepreload"')) continue;
          const entry = html.match(/<script type="module" src="([^"]*\/_astro\/[^"]+\.js)"/);
          if (!entry) continue;
          // `/vacancy-map/_astro/x.js` → имя файла внутри `docs/_astro/`.
          const entryName = entry[1].split("/_astro/").pop();
          const prefix = entry[1].slice(0, entry[1].lastIndexOf("/_astro/") + 1);

          const seen = new Set([entryName]);
          const queue = [entryName];
          const links = [];
          while (queue.length) {
            const name = queue.shift();
            const chunk = path.join(root, "_astro", name);
            if (!existsSync(chunk)) continue;
            for (const dep of importsOf(await readFile(chunk, "utf8"))) {
              if (seen.has(dep)) continue;
              seen.add(dep);
              queue.push(dep);
              links.push(`<link rel="modulepreload" href="${prefix}_astro/${dep}">`);
            }
          }
          if (!links.length) continue;
          await writeFile(file, html.replace("</head>", `${links.join("")}</head>`), "utf8");
          touched += 1;
        }
        if (touched) logger.info(`modulepreload: ${touched} страниц(ы)`);
      },
    },
  };
}

/**
 * Штамп сборки: `docs/.build-from` — отпечаток `src/` и `public/`, из которых
 * собран опубликованный сайт.
 *
 * Зачем: `docs/` лежит в репозитории и отдаётся GitHub Pages как есть, а
 * `python3 -m unittest` читает именно его. Без штампа правка `src/` оставляет
 * все проверки собранных страниц зелёными до тех пор, пока кто-то не вспомнит
 * про `bun run build`. `tests/test_built_pages.py` пересчитывает этот же
 * отпечаток и падает, если он разошёлся.
 *
 * Формат намеренно простой: sha256 по строкам `путь\0содержимое` в
 * лексикографическом порядке — воспроизводится в Python без общих зависимостей.
 */
function buildStamp() {
  const root = path.dirname(fileURLToPath(import.meta.url));
  const files = [];

  const walk = (relative) => {
    for (const entry of readdirSync(path.join(root, relative), {
      withFileTypes: true,
    })) {
      if (entry.name === ".DS_Store") continue;
      const child = `${relative}/${entry.name}`;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile()) files.push(child);
    }
  };

  for (const dir of ["src", "public"]) walk(dir);
  files.sort();

  const hash = createHash("sha256");
  for (const relative of files) {
    hash.update(`${relative}\0`);
    hash.update(readFileSync(path.join(root, relative)));
  }
  const stamp = `${hash.digest("hex")}  ${files.length}\n`;

  return {
    name: "vacancy-map:build-stamp",
    hooks: {
      "astro:build:done": ({ dir, logger }) => {
        const target = path.join(fileURLToPath(dir), ".build-from");
        writeFileSync(target, stamp, "utf8");
        logger.info(`build-stamp: ${stamp.trim()}`);
      },
    },
  };
}

export default defineConfig({
  site: "https://nikitaboyarkin.github.io",
  base: "/vacancy-map",
  outDir: "./docs",
  output: "static",
  trailingSlash: "ignore",
  build: { format: "directory" },
  compressHTML: true,
  prefetch: false,
  devToolbar: { enabled: false },
  integrations: [react(), mapModulePreload(), buildStamp()],
});
