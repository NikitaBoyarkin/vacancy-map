"""Скачивает границы регионов РФ один раз в data/geo/russia.geojson.

Источник: codeforgermany/click_that_hood (публичный GeoJSON регионов,
83 полигона). Файл кэшируется, повторно не качается.

Запуск: python scripts/fetch_geo.py [--force]
"""

import argparse
import json
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "data" / "geo" / "russia.geojson"
SOURCE = "https://raw.githubusercontent.com/codeforgermany/click_that_hood/main/public/data/russia.geojson"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    if TARGET.exists() and not args.force:
        print(f"уже есть: {TARGET.relative_to(ROOT)}")
        return

    TARGET.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(SOURCE, headers={"User-Agent": "vacancy-map/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response:
        data = response.read()
    parsed = json.loads(data)
    TARGET.write_bytes(data)
    print(f"скачано: {len(parsed['features'])} регионов, {len(data) // 1024} КБ")


if __name__ == "__main__":
    main()
