// Social banner for https://nikitaboyarkin.github.io/vacancy-map/ — «NBxHammer».
//
// Same pixel-art family as the portfolio OG banners and the NBxPlay community
// card: cream paper, signal-blue ink, coral accent, 5x7 bitmap type. This one
// carries the vacancy map, so the mark is the NBxHammer hexagon — two crossed
// hammers, extruded — and the tagline names the product.
//
// No quantiser. The SVG is authored on a 240x126 CELL grid where one cell is
// 5px, every coordinate is a whole cell, and rsvg-convert renders the viewBox at
// exactly 5x. An edge that lands on a cell boundary cannot anti-alias, so the
// 1200x630 PNG is block-exact by construction — `verify()` then proves it
// instead of trusting the argument (palette ⊆ the 8-step ramp, every 5x5 block
// uniform).
//
// The banner carries no numbers from the snapshot on purpose: `cover.svg` is the
// data card and `tests/test_cover.py` keeps it in step with `stats.json`. A
// number baked into a PNG here would age silently, and nothing would gate it.
//
// Run: bun run og:banner      (writes public/og/nbxhammer.png)
//
// Requires `rsvg-convert` (brew install librsvg) and `magick` (brew install
// imagemagick).

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  BANNER_ACCENT,
  BANNER_INK,
  BANNER_MUTED,
  CREAM_SURFACE,
  RAMP,
  hexPointsFlat,
} from './lib/banner-brand.mjs';
import { assertCovered, glyphRects, measure } from './lib/pixel-font.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'public', 'og', 'nbxhammer.png');

/** Canvas in cells. 240x126 cells x 5px = 1200x630. */
const B = 5;
const W = 240;
const H = 126;

// Ramp steps only, aliased by role.
const SURFACE = CREAM_SURFACE;
const INK = BANNER_INK;
const MUTED = BANNER_MUTED;
const ACCENT = BANNER_ACCENT;

/** A whole-cell rectangle. */
const R = (x, y, rw, rh, fill) =>
  `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" fill="${fill}"/>`;

/** Bitmap text, origin at the TOP-left cell of the capital box. */
const T = (text, x, y, size, fill, gap = 0) =>
  glyphRects(text, x, y, { scale: size, fill, advanceGap: gap }).join('');

/** Width of a run in cells, the same expression `glyphRects` advances by. */
const widthOf = (text, size, gap = 0) => {
  let cells = 0;
  let gaps = 0;
  for (const ch of text) {
    cells += measure(ch);
    if (ch !== ' ') gaps += 1;
  }
  return (cells + gap * Math.max(0, gaps - 1)) * size;
};

/** Called before drawing: an overlong string fails here, not silently off-canvas. */
const fits = (text, x, maxX, size, gap = 0) => {
  const end = x + widthOf(text, size, gap);
  if (end > maxX) throw new Error(`"${text}" ends at cell ${end}, over the ${maxX} column`);
  return end;
};

// --- copy -------------------------------------------------------------------
const TITLE = 'NBxHammer';
const TAGLINE = 'КАРТА РЫНКА ТРУДА';
const ADDRESS = 'NIKITABOYARKIN.GITHUB.IO';

// --- layout, cells ----------------------------------------------------------
// One centred column: icon, wordmark, rule, tagline, address — every element is
// placed by its own width, so the axis is the canvas centre (cell 120) and
// nothing is nudged by hand. `centerX` returns a whole cell: an odd spare cell
// goes to the right, which is invisible and keeps every edge on the grid.
const centerX = (text, size, gap = 0) => Math.floor((W - widthOf(text, size, gap)) / 2);

const ICON = { cx: 114, cy: 35, rx: 32, ry: 26 };
const TITLE_AT = { x: centerX(TITLE, 3, 1), y: 66, size: 3 };
const TAGLINE_AT = { x: centerX(TAGLINE, 1, 1), y: 95 };
const ADDRESS_AT = { x: centerX(ADDRESS, 1, 1), y: 110 };

for (const text of [TITLE, TAGLINE, ADDRESS]) assertCovered(text);

// Every centred run must sit inside the canvas with a margin; a longer string
// fails here rather than running off the edge.
for (const [text, at, size] of [
  [TITLE, TITLE_AT, 3],
  [TAGLINE, TAGLINE_AT, 1],
  [ADDRESS, ADDRESS_AT, 1],
]) {
  fits(text, at.x, W - 8, size, 1);
  if (at.x < 8) throw new Error(`"${text}" starts at cell ${at.x}, too close to the edge`);
}

// --- headline: NB x Hammer, the multiplication sign in coral ----------------
// Sequential parts, so one glyph can carry the accent without a second text
// engine. Gap is 1: at size 3 the font's blank right column alone is too tight
// for lowercase, where letters share vertical stems.
const drawParts = (parts, x, y, size, gap = 0) => {
  let pen = x;
  const out = [];
  for (const { text, fill } of parts) {
    out.push(glyphRects(text, pen, y, { scale: size, fill, advanceGap: gap }));
    for (const ch of text) pen += (measure(ch) + (ch === ' ' ? 0 : gap)) * size;
  }
  return out.flat().join('');
};

const title = drawParts(
  [
    { text: 'NB', fill: INK },
    { text: 'x', fill: ACCENT },
    { text: 'Hammer', fill: INK },
  ],
  TITLE_AT.x,
  TITLE_AT.y,
  TITLE_AT.size,
  1,
);

// --- hexagons, rasterised to cells -----------------------------------------
// No <polygon> survives into the SVG. A slanted edge crosses cell interiors, so
// the rasteriser anti-aliases it and the cell stops being one flat colour — the
// look collapses into a blurry outline. Instead every polygon is sampled at cell
// centres here and emitted as whole-cell runs. The cost is a staircase edge,
// which is the point: this is a pixel banner.
const vertices = (points) =>
  points
    .split(' ')
    .map((p) => p.split(',').map(Number));

const inside = (x, y, poly) => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
};

/** Cell runs for the polygon, optionally minus a hole polygon (the ring case). */
const polyMask = (points, fill, hole = null) => {
  const outer = vertices(points);
  const inner = hole ? vertices(hole) : null;
  const xs = outer.map(([x]) => x);
  const ys = outer.map(([, y]) => y);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 1);
  const x1 = Math.min(W, Math.ceil(Math.max(...xs)) + 1);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 1);
  const y1 = Math.min(H, Math.ceil(Math.max(...ys)) + 1);
  const out = [];
  for (let y = y0; y < y1; y++) {
    let run = null;
    for (let x = x0; x <= x1; x++) {
      const on =
        x < x1 && inside(x + 0.5, y + 0.5, outer) && !(inner && inside(x + 0.5, y + 0.5, inner));
      if (on && run === null) run = x;
      if (!on && run !== null) {
        out.push(R(run, y, x - run, 1, fill));
        run = null;
      }
    }
  }
  return out.join('');
};

/** A ring: the outer shape filled, the shape 1.4 cells smaller on top. */
const ringSvg = (outer, inner, fill) => polyMask(outer, fill) + polyMask(inner, SURFACE);

// --- the mark: an extruded hexagon with crossed hammers --------------------
// The logo is drawn on the same cell grid as everything else, not dropped in as
// a picture. Back to front:
//   · four echoes of the hexagon, each nudged right and one cell thick, in coral
//     — the stacked outlines of the source sketch, not a solid side wall;
//   · the front hexagon, filled ink and punched back to paper, so its outline is
//     two cells and the echoes stay outside it;
//   · two crossed hammers as capsules — one shape, mirrored, so the pair cannot
//     drift apart in weight.
const hexStretched = (cx, cy, rx, ry) =>
  [
    [cx, cy - ry],
    [cx + rx, cy - ry / 2],
    [cx + rx, cy + ry / 2],
    [cx, cy + ry],
    [cx - rx, cy + ry / 2],
    [cx - rx, cy - ry / 2],
  ]
    .map(([x, y]) => `${Math.round(x)},${Math.round(y)}`)
    .join(' ');

const segDist = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
  return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
};

/** Cell runs for a filled polygon area, optionally clipped by another polygon. */
const cellRuns = (bounds, test, fill) => {
  const out = [];
  for (let y = bounds.y0; y < bounds.y1; y++) {
    let run = null;
    for (let x = bounds.x0; x <= bounds.x1; x++) {
      const on = x < bounds.x1 && test(x + 0.5, y + 0.5);
      if (on && run === null) run = x;
      if (!on && run !== null) {
        out.push(R(run, y, x - run, 1, fill));
        run = null;
      }
    }
  }
  return out.join('');
};

/**
 * A one-cell outline along the polygon's edges, by distance to the edge rather
 * than by subtracting a shrunken copy: a shrunken copy leaves gaps wherever the
 * edge is diagonal (a 1-cell ring there is a row of dots), while a distance band
 * is continuous by construction. This is what the sketch's stacked outlines are.
 */
const polyStroke = (points, fill, width = 1.2) => {
  const poly = vertices(points);
  const xs = poly.map(([x]) => x);
  const ys = poly.map(([, y]) => y);
  const pad = Math.ceil(width) + 1;
  const bounds = {
    x0: Math.max(0, Math.floor(Math.min(...xs)) - pad),
    x1: Math.min(W, Math.ceil(Math.max(...xs)) + pad),
    y0: Math.max(0, Math.floor(Math.min(...ys)) - pad),
    y1: Math.min(H, Math.ceil(Math.max(...ys)) + pad),
  };
  const edges = poly.map((a, i) => [a, poly[(i + 1) % poly.length]]);
  return cellRuns(
    bounds,
    (x, y) => edges.some(([a, b]) => segDist(x, y, a, b) <= width / 2),
    fill,
  );
};

/** Cell runs for thick segments — the drawing tool for the crossed hammers. */
const capsuleMask = (segments, fill, clip = null) => {
  const poly = clip ? vertices(clip) : null;
  const pad = Math.ceil(Math.max(...segments.map((s) => s.r))) + 1;
  const xs = segments.flatMap((s) => [s.a[0], s.b[0]]);
  const ys = segments.flatMap((s) => [s.a[1], s.b[1]]);
  const bounds = {
    x0: Math.max(0, Math.floor(Math.min(...xs)) - pad),
    x1: Math.min(W, Math.ceil(Math.max(...xs)) + pad),
    y0: Math.max(0, Math.floor(Math.min(...ys)) - pad),
    y1: Math.min(H, Math.ceil(Math.max(...ys)) + pad),
  };
  return cellRuns(
    bounds,
    (x, y) =>
      segments.some((s) => segDist(x, y, s.a, s.b) <= s.r) && (!poly || inside(x, y, poly)),
    fill,
  );
};

/**
 * A crossed hammer: head up-and-out, handle down to the centre, so `side` ±1
 * gives the pair that crosses into an X. The head is the bar perpendicular to
 * the handle at its outer end — that is what makes the pair read as hammers and
 * not as a bare cross.
 */
const hammerSegments = (cx, cy, side) => {
  const head = [cx + side * -18, cy - 5];
  const foot = [cx + side * 12, cy + 15];
  const len = Math.hypot(foot[0] - head[0], foot[1] - head[1]);
  const ux = (foot[0] - head[0]) / len;
  const uy = (foot[1] - head[1]) / len;
  const px = -uy;
  const py = ux;
  const half = 8;
  return [
    { a: [head[0] - px * half, head[1] - py * half], b: [head[0] + px * half, head[1] + py * half], r: 2.2 },
    { a: head, b: foot, r: 1.9 },
  ];
};

const markSvg = (cx, cy, rx, ry) => {
  const layers = [];
  // Echoes, farthest first. Thin coral lines, four of them, each one cell wide —
  // the sketch's stacked outlines rather than a solid extruded wall.
  for (let i = 4; i >= 1; i--) {
    layers.push(polyStroke(hexStretched(cx + i * 3.4, cy, rx, ry), ACCENT, 1.4));
  }
  // Front face.
  layers.push(polyMask(hexStretched(cx, cy, rx, ry), INK));
  layers.push(polyMask(hexStretched(cx, cy, rx - 2, ry - 2), SURFACE));
  const clip = hexStretched(cx, cy, rx - 2.5, ry - 2.5);
  layers.push(capsuleMask([...hammerSegments(cx, cy, 1), ...hammerSegments(cx, cy, -1)], INK, clip));
  return layers.join('');
};

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * B}" height="${H * B}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="${SURFACE}"/>

  <!-- ambient hexagons, one per corner so the centred column stays balanced -->
  ${ringSvg(hexPointsFlat(18, 14, 5), hexPointsFlat(18, 14, 3.6), RAMP[4])}
  ${ringSvg(hexPointsFlat(222, 14, 5), hexPointsFlat(222, 14, 3.6), RAMP[4])}

  ${R(0, 0, W, 1, ACCENT)}

  <!-- logo: extruded hexagon with three hammers, on the centre axis -->
  ${markSvg(ICON.cx, ICON.cy, ICON.rx, ICON.ry)}

  ${title}
  ${T(TAGLINE, TAGLINE_AT.x, TAGLINE_AT.y, 1, MUTED, 1)}

  ${T(ADDRESS, ADDRESS_AT.x, ADDRESS_AT.y, 1, INK, 1)}
</svg>`;

// --- render -----------------------------------------------------------------
const work = mkdtempSync(join(tmpdir(), 'og-banner-'));
const svgPath = join(work, 'banner.svg');
writeFileSync(svgPath, svg);

const render = spawnSync('rsvg-convert', ['-w', String(W * B), '-h', String(H * B), '-o', OUT, svgPath], {
  encoding: 'utf8',
});
if (render.status !== 0) throw new Error(`rsvg-convert failed: ${(render.stderr || '').trim()}`);

// --- verify: the pipeline's claims, checked instead of argued ---------------
const magick = (args) => {
  const res = spawnSync('magick', args, { encoding: 'utf8' });
  if (res.status !== 0) throw new Error(`magick ${args.join(' ')} failed: ${(res.stderr || '').trim()}`);
  return res.stdout;
};

/** `compare -metric` reports on stderr, not stdout — hence the separate reader. */
const magickMetric = (args) => {
  const res = spawnSync('magick', args, { encoding: 'utf8' });
  if (res.status !== 0 && res.status !== 1)
    throw new Error(`magick ${args.join(' ')} failed: ${(res.stderr || '').trim()}`);
  return `${res.stderr || ''}${res.stdout || ''}`.trim();
};

const size = magick(['identify', '-format', '%wx%h', OUT]).trim();
if (size !== `${W * B}x${H * B}`) throw new Error(`rendered ${size}, expected ${W * B}x${H * B}`);

const ramp = new Set(RAMP.map((h) => h.toLowerCase()));
const used = new Set(
  magick([OUT, '-unique-colors', '-depth', '8', 'txt:-'])
    .split('\n')
    .map((line) => line.match(/#([0-9A-Fa-f]{6})/)?.[0])
    .filter(Boolean)
    .map((hex) => hex.toLowerCase()),
);
const stray = [...used].filter((hex) => !ramp.has(hex));
if (stray.length) throw new Error(`off-ramp pixels: ${stray.join(', ')}`);

// Down to one sample per cell and back with the nearest filter: identical bytes
// mean every 5x5 block was already a single flat colour, i.e. nothing was
// anti-aliased across a cell boundary.
const small = join(work, 'small.png');
const back = join(work, 'back.png');
magick([OUT, '-filter', 'point', '-resize', '20%', small]);
magick([small, '-filter', 'point', '-resize', '500%', back]);
const diff = magickMetric(['compare', '-metric', 'AE', OUT, back, 'null:']);
// ImageMagick prints "<absolute> (<normalised>)"; only the absolute count matters.
if (!/^0(\s|$)/.test(diff))
  throw new Error(`not block-exact: ${diff} pixels differ after a 5x round trip`);

rmSync(work, { recursive: true, force: true });

console.log(`OK ${OUT}`);
console.log(`  ${size}, ${used.size} colours of the ${RAMP.length}-step ramp, block-exact`);
console.log(
  `  headline ${widthOf(TITLE, TITLE_AT.size, 1)} cells at x=${TITLE_AT.x}, mark ${ICON.rx * 2} cells wide`,
);
