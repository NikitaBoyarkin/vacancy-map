/**
 * The theme cycle, and the only click handler that owns it.
 *
 * It used to live in `map.ts`, which meant `/about/` and `/eda/` had no toggle
 * at all. Now the button ships in `SiteNav.astro` on every page and this module
 * binds it once; the map only listens for the resulting `data-theme` attribute
 * (`map.ts`, MutationObserver) and repaints its canvas.
 *
 * The first paint is handled by the inline IIFE in `Base.astro` — that one has
 * to run before any bundle, so it stays a copy of the list rather than an
 * import. Keep the two in step.
 */

const KEY = "vacancy-map.theme";

const THEMES = ["dark", "light", "cyberpunk"] as const;

/** `theme-color` per theme: the browser chrome should match the page ground. */
const CHROME_COLOR: Record<string, string> = {
  dark: "#1400c3",
  light: "#f4efca",
  cyberpunk: "#171717",
};

function applyTheme(theme: string): void {
  document.documentElement.dataset.theme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", CHROME_COLOR[theme] ?? CHROME_COLOR.dark);
}

document.getElementById("theme-toggle")?.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme || "dark";
  const next = THEMES[(THEMES.indexOf(current as (typeof THEMES)[number]) + 1) % THEMES.length];
  applyTheme(next);
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* приватный режим: тема живёт до перезагрузки */
  }
});
