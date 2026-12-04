"""Скачивает границы один раз в data/geo/.

Два источника:
  --world   страны мира, Natural Earth 110m  -> data/geo/world.geojson
  (по умолчанию) регионы РФ, click_that_hood  -> data/geo/russia.geojson

Файлы кэшируются, повторно не качаются. Запуск:
  python scripts/fetch_geo.py --world
"""

import argparse
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEO = ROOT / "data" / "geo"

SOURCES = {
    "russia": (
        GEO / "russia.geojson",
        "https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/russia.geojson",
    ),
    "world": (
        GEO / "world.geojson",
        "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson",
    ),
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--world", action="store_true", help="страны мира вместо регионов РФ")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    target, source = SOURCES["world" if args.world else "russia"]
    if target.exists() and not args.force:
        print(f"уже есть: {target.relative_to(ROOT)}")
        return

    target.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(source, headers={"User-Agent": "vacancy-map/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        data = response.read()
    parsed = json.loads(data)
    target.write_bytes(data)
    print(f"скачано: {len(parsed['features'])} фич, {len(data) // 1024} КБ -> {target.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
