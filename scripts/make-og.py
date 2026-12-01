"""Render the Open Graph card from the current snapshot.

`og:image` has to be a raster: no social platform reads an SVG. Committing a
hand-made PNG means the numbers on it drift from `stats.json` the first time the
snapshot moves, so the card is generated instead — SVG from the same tokens the
site uses, then rasterised with `rsvg-convert`.

    python3 scripts/make-og.py            # writes public/og/cover.svg (+ .png)

If `rsvg-convert` is missing the SVG is still written and the previous PNG is
kept, with a warning: a stale card beats a failed build.
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATS = ROOT / "public" / "assets" / "stats.json"
OUT = ROOT / "public" / "og"

WIDTH, HEIGHT = 1200, 630

MONTHS = (
    "января", "февраля", "марта", "апреля", "мая", "июня",
    "июля", "августа", "сентября", "октября", "ноября", "декабря",
)

# Palette mirrors src/styles/tokens.css (dark theme).
BG = "#1400c3"
BG_SOFT = "#16009f"
INK = "#f8f2da"
MUTED = "#b3b3ba"
ACCENT = "#ff8569"
DATAVIZ = "#4ecdc4"


def snapshot_date(iso: str) -> str:
    year, month, day = iso.split("-")
    return f"{int(day)} {MONTHS[int(month) - 1]} {year}"


def money(value: int) -> str:
    return f"{value:,}".replace(",", " ") + " ₽"


def build_svg(stats: dict) -> str:
    total = stats["total"]
    cities = stats["cities"]
    with_salary = stats["with_salary"]
    share = round(with_salary / total * 100)
    median = money(int(stats["median_salary"]))
    date = snapshot_date(stats["generated"])

    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">
  <defs>
    <radialGradient id="glow" cx="86%" cy="4%" r="70%">
      <stop offset="0%" stop-color="{ACCENT}" stop-opacity="0.34"/>
      <stop offset="60%" stop-color="{ACCENT}" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.3" fill="{MUTED}" fill-opacity="0.22"/>
    </pattern>
  </defs>

  <rect width="{WIDTH}" height="{HEIGHT}" fill="{BG}"/>
  <rect width="{WIDTH}" height="{HEIGHT}" fill="url(#dots)"/>
  <rect width="{WIDTH}" height="{HEIGHT}" fill="url(#glow)"/>

  <text x="80" y="118" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="26" font-weight="600" letter-spacing="6" fill="{MUTED}">КАРТА РЫНКА</text>
  <text x="80" y="252" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="124" font-weight="700" fill="{INK}">{total} вакансий</text>
  <text x="80" y="330" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="44" font-weight="500" fill="{DATAVIZ}">аналитики данных и продукта</text>

  <line x1="80" y1="396" x2="{WIDTH - 80}" y2="396" stroke="{ACCENT}" stroke-opacity="0.55" stroke-width="2"/>

  <text x="80" y="470" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="36" fill="{INK}">{cities} городов · {share}% с вилкой</text>
  <text x="80" y="530" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="36" fill="{INK}">медиана {median} до НДФЛ</text>

  <text x="{WIDTH - 80}" y="592" text-anchor="end" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="24" fill="{MUTED}">hh.ru, снимок {date}</text>
  <circle cx="80" cy="586" r="7" fill="{ACCENT}"/>
  <text x="104" y="594" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="24" fill="{MUTED}">nikitaboyarkin.github.io/vacancy-map</text>
</svg>
"""


def main() -> int:
    stats = json.loads(STATS.read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    svg = OUT / "cover.svg"
    svg.write_text(build_svg(stats), encoding="utf-8")
    print(f"wrote {svg.relative_to(ROOT)}")

    rsvg = shutil.which("rsvg-convert")
    if not rsvg:
        print("rsvg-convert not found — keeping the existing cover.png", file=sys.stderr)
        return 0

    png = OUT / "cover.png"
    subprocess.run(
        [rsvg, "-w", str(WIDTH), "-h", str(HEIGHT), str(svg), "-o", str(png)],
        check=True,
    )
    print(f"wrote {png.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
