"""Карточка соцсетей (`public/og/cover.svg`) из `stats.json`.

Зачем скрипт, а не правка руками: это самая расшариваемая картинка проекта, и она
уже разошлась с сайтом на пять фактов (550 вакансий / 59 городов / 22% / 158 200 ₽ /
29 ноября против 704 / 81 / 25.9% / 148 312 ₽ / 4 декабря). Число, вписанное в
SVG руками, стареет молча; число, прочитанное из снимка, — нет.

Запуск: `python3 scripts/make_cover.py`. Паритет держит `tests/test_cover.py`.
"""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STATS = ROOT / "public" / "assets" / "stats.json"
OUT = ROOT / "public" / "og" / "cover.svg"

MONTHS = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
]


def plural(n: int, one: str, few: str, many: str) -> str:
    tail = n % 100
    if 11 <= tail <= 14:
        return many
    last = n % 10
    if last == 1:
        return one
    if 2 <= last <= 4:
        return few
    return many


def money(value: int | float) -> str:
    return f"{round(value):,}".replace(",", "\u00a0")


def ru_date(iso: str) -> str:
    year, month, day = (int(part) for part in iso.split("-"))
    return f"{day} {MONTHS[month - 1]} {year}"


def build(stats: dict) -> str:
    total = stats["total"]
    cities = stats["cities"]
    share = round(100 * stats["with_salary"] / total)
    median = stats["median_salary"]
    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <radialGradient id="glow" cx="86%" cy="4%" r="70%">
      <stop offset="0%" stop-color="#ff8569" stop-opacity="0.34"/>
      <stop offset="60%" stop-color="#ff8569" stop-opacity="0"/>
    </radialGradient>
    <pattern id="dots" width="16" height="16" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.3" fill="#b3b3ba" fill-opacity="0.22"/>
    </pattern>
  </defs>

  <rect width="1200" height="630" fill="#1400c3"/>
  <rect width="1200" height="630" fill="url(#dots)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>

  <text x="80" y="118" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="26" font-weight="600" letter-spacing="6" fill="#b3b3ba">КАРТА РЫНКА</text>
  <text x="80" y="252" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="124" font-weight="700" fill="#f8f2da">{total} {plural(total, "вакансия", "вакансии", "вакансий")}</text>
  <text x="80" y="330" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="44" font-weight="500" fill="#4ecdc4">аналитики данных и продукта</text>

  <line x1="80" y1="396" x2="1120" y2="396" stroke="#ff8569" stroke-opacity="0.55" stroke-width="2"/>

  <text x="80" y="470" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="36" fill="#f8f2da">{cities} {plural(cities, "город", "города", "городов")} · {share}% с вилкой</text>
  <text x="80" y="530" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="36" fill="#f8f2da">медиана {money(median)} ₽ до НДФЛ</text>

  <text x="1120" y="592" text-anchor="end" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="24" fill="#b3b3ba">hh.ru, снимок {ru_date(stats["generated"])}</text>
  <circle cx="80" cy="586" r="7" fill="#ff8569"/>
  <text x="104" y="594" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="24" fill="#b3b3ba">nikitaboyarkin.github.io/vacancy-map</text>
</svg>
"""


def main() -> None:
    stats = json.loads(STATS.read_text(encoding="utf-8"))
    OUT.write_text(build(stats), encoding="utf-8")
    print(
        f"cover.svg: {stats['total']} вакансий, {stats['cities']} городов, {ru_date(stats['generated'])}"
    )


if __name__ == "__main__":
    main()
