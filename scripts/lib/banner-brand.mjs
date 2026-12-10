// Brand tokens for the pixel-art social banner.
//
// These six values are a transcription of `src/lib/brand.ts` in the portfolio
// repository (NikitaBoyarkin.github.io), which owns the NBx* banner family.
// They are duplicated here, not imported, because the two repositories are
// cloned independently: a relative path across them is not a dependency.
//
// Only the ramp's ends are tokens; the six steps between them are mixes, so the
// generator never invents a hex of its own. `test_og_banner.py` refuses a PNG
// whose palette leaves this ramp, which is what keeps the copy honest.

/** Signal blue — every headline, frame and label on the cream banner. */
export const BANNER_INK = '#1400c3';
/** Shadow end of the ramp; the darkest step the quantiser can reach. */
export const SURFACE_BLUE_DEEP = '#0a0070';
/** Secondary label ink — the tagline and the halo around the icon. */
export const BANNER_MUTED = '#5b4fc4';
/** Coral accent — the top bar, the rule, the `x` and the icon hexagon. */
export const BANNER_ACCENT = '#b8431f';
/** Paper. The surface every banner in the family sits on. */
export const CREAM_SURFACE = '#f8f2d8';

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

const mix = (a, b, t) => {
  const A = rgb(a);
  const B = rgb(b);
  return `#${A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};

/** Shadow-to-paper ramp, the same eight steps the family banners quantise to. */
export const RAMP = [
  SURFACE_BLUE_DEEP,
  BANNER_INK,
  mix(BANNER_INK, BANNER_MUTED, 0.35),
  BANNER_MUTED,
  mix(BANNER_MUTED, CREAM_SURFACE, 0.55),
  BANNER_ACCENT,
  mix(BANNER_ACCENT, CREAM_SURFACE, 0.5),
  CREAM_SURFACE,
];

const fmt = (n) => Number(n.toFixed(2)).toString();

/**
 * Pointy-top hexagon vertices, centred at (cx, cy) with circumradius r, snapped
 * to whole cells. Pointy-top (a vertex on the vertical axis) is the halo/icon
 * shape; flat-top is the NB mark.
 *
 * Snapping is the point: an unsnapped vertex lands inside a cell, the
 * rasteriser anti-aliases it, and the cell stops being one flat colour — the
 * whole pixel look collapses into a blurry outline. Whole-cell vertices are
 * what make the 5x render block-exact with no quantiser at all.
 */
export function hexPoints(cx, cy, r) {
  const dx = (r * Math.sqrt(3)) / 2;
  return [
    [cx, cy - r],
    [cx + dx, cy - r / 2],
    [cx + dx, cy + r / 2],
    [cx, cy + r],
    [cx - dx, cy + r / 2],
    [cx - dx, cy - r / 2],
  ]
    .map(([x, y]) => `${Math.round(x)},${Math.round(y)}`)
    .join(' ');
}

/** Flat-top hexagon (vertices on the horizontal axis) — the NB mark's shape. */
export function hexPointsFlat(cx, cy, r) {
  const h = (r * Math.sqrt(3)) / 2;
  return [
    [cx - r, cy],
    [cx - r / 2, cy - h],
    [cx + r / 2, cy - h],
    [cx + r, cy],
    [cx + r / 2, cy + h],
    [cx - r / 2, cy + h],
  ]
    .map(([x, y]) => `${Math.round(x)},${Math.round(y)}`)
    .join(' ');
}
