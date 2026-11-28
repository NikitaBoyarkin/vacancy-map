import { defineConfig } from "astro/config";

// The site is served by GitHub Pages straight from `main/docs/`, so the build
// writes back into the folder the repository already publishes. Rewiring Pages
// to an Actions artifact would be the tidier home, but it moves the deployment
// for no reader-visible gain.
//
// `/vacancy-map/` is a *project* page, not a user page: without `base` every
// asset URL would resolve one level too high. Internal links go through
// `withBase()` in `src/lib/path.ts`, never a hand-written leading slash.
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
});
