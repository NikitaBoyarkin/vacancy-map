#!/usr/bin/env python3
"""Печёт гекс-сетку суши для 3D-глобуса (`public/assets/globe-land.json`).

Глобус рисует Canvas 2D, без three.js/globe.gl/d3/topojson и без сети. Мир
заранее раскладывается на равномерные шестиугольные ячейки по сфере; в файл
попадают только ячейки суши: вершины (широта/долгота × 1000) дельтой-varint,
затем ключ региона на ячейку (0 — мир, 1 — Россия). Всё сжимается zlib и
пакуется в base64; в браузере распаковывается `DecompressionStream("deflate")`.

Источник границ — `data/geo/world.geojson` (Natural Earth 110m), уже лежит в
проекте для прежней Меркатор-подложки. Антарктида отброшена: ниже −60°
вакансий нет, а её кольцо растянуло бы сетку на полюс.

Запуск: python3 scripts/build_globe.py
"""

from __future__ import annotations

import base64
import json
import math
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "geo" / "world.geojson"
OUT = ROOT / "public" / "assets" / "globe-land.json"

# Ячейка-«сота»: угловой радиус 1.0° (сторона гексагона). Шаг рядов 1.5a,
# шаг по долготе √3·a / cos(lat). На глобусе шириной ~800 px ячейка ~7 px —
# читается сетка, но берег не рассыпается в сетку из тысяч точек.
HEX_A_DEG = 1.0
LAT_MIN = -60.0
LAT_MAX = 84.0
QUANT = 1000
KEY_NAMES = ["world", "ru"]
RUSSIA_KEY = 1

# Геоключ России в Natural Earth: ISO_A3 / ADMIN. Проверяем оба — часть
# сборок Natural Earth кладёт в ISO_A3 служебное "-99".
RUSSIA_CODES = {"RUS", "Russia", "Russian Federation"}


def polygons_of(geometry: dict):
    kind = geometry.get("type")
    if kind == "Polygon":
        yield geometry["coordinates"]
    elif kind == "MultiPolygon":
        yield from geometry["coordinates"]


def ring_contains(ring: list, lon: float, lat: float) -> bool:
    """Ray casting по долготе/широте в плоскости (достаточно для 1°-сетки)."""
    inside = False
    x0, y0 = ring[-1]
    for x1, y1 in ring:
        if (y1 > lat) != (y0 > lat):
            x_cross = (x0 - x1) * (lat - y1) / (y0 - y1) + x1
            if lon < x_cross:
                inside = not inside
        x0, y0 = x1, y1
    return inside


def polygon_contains(rings: list, lon: float, lat: float) -> bool:
    if not ring_contains(rings[0], lon, lat):
        return False
    for hole in rings[1:]:
        if ring_contains(hole, lon, lat):
            return False
    return True


class LandIndex:
    """Полигоны стран с bbox и двойным индексом по широте/долготе."""

    def __init__(self, features: list[dict], cell_deg: float = 6.0) -> None:
        self.cell = cell_deg
        self.grid: dict[tuple[int, int], list[tuple[dict, list]]] = {}
        self.count = 0
        for feature in features:
            props = feature.get("properties") or {}
            if props.get("CONTINENT") == "Antarctica":
                continue
            code = props.get("ISO_A3")
            name = props.get("ADMIN") or props.get("NAME")
            is_ru = code in RUSSIA_CODES or name in RUSSIA_CODES
            for polygon in polygons_of(feature.get("geometry") or {}):
                xs = [pt[0] for pt in polygon[0]]
                ys = [pt[1] for pt in polygon[0]]
                bbox = (min(xs), min(ys), max(xs), max(ys))
                item = ({"is_ru": is_ru, "bbox": bbox}, polygon)
                self.count += 1
                for ix in range(
                    int(math.floor(bbox[0] / cell_deg)),
                    int(math.floor(bbox[2] / cell_deg)) + 1,
                ):
                    for iy in range(
                        int(math.floor(bbox[1] / cell_deg)),
                        int(math.floor(bbox[3] / cell_deg)) + 1,
                    ):
                        self.grid.setdefault((ix, iy), []).append(item)

    def classify(self, lon: float, lat: float) -> int | None:
        """0 — суша вне России, 1 — Россия, None — океан."""
        key = (int(math.floor(lon / self.cell)), int(math.floor(lat / self.cell)))
        for meta, polygon in self.grid.get(key, ()):
            minx, miny, maxx, maxy = meta["bbox"]
            if lon < minx or lon > maxx or lat < miny or lat > maxy:
                continue
            if polygon_contains(polygon, lon, lat):
                return RUSSIA_KEY if meta["is_ru"] else 0
        return None


def hex_vertices(lon: float, lat: float) -> list[tuple[float, float]]:
    """Шесть вершин pointy-top гексагона вокруг центра (lon, lat)."""
    coslat = max(math.cos(math.radians(lat)), 0.08)
    out = []
    for index in range(6):
        angle = math.radians(60 * index + 30)
        dx = HEX_A_DEG * math.cos(angle)
        dy = HEX_A_DEG * math.sin(angle)
        out.append(
            (
                max(-180.0, min(180.0, lon + dx / coslat)),
                max(-90.0, min(90.0, lat + dy)),
            )
        )
    return out


def grid_centres():
    row_step = 1.5 * HEX_A_DEG
    lat = LAT_MIN
    row = 0
    while lat <= LAT_MAX:
        coslat = max(math.cos(math.radians(lat)), 0.08)
        spacing_lon = math.sqrt(3.0) * HEX_A_DEG / coslat
        cols = max(6, round(360.0 / spacing_lon))
        step = 360.0 / cols
        shift = 0.5 if row % 2 else 0.0
        for col in range(cols):
            lon = -180.0 + (col + 0.5 + shift) * step
            # нормализуем в −180…180; ячейка на шве не должна вылезать за край
            if lon > 180.0:
                lon -= 360.0
            yield lon, lat
        lat += row_step
        row += 1


def put_varint(out: bytearray, value: int) -> None:
    if value < 0:
        raise ValueError("varint без знака")
    while value >= 0x80:
        out.append((value & 0x7F) | 0x80)
        value >>= 7
    out.append(value)


def zigzag(value: int) -> int:
    return (value << 1) ^ (value >> 63) if value < 0 else value << 1


def build() -> int:
    world = json.loads(SOURCE.read_text(encoding="utf-8"))
    index = LandIndex(world["features"])
    cells: list[tuple[list[tuple[float, float]], int]] = []
    for lon, lat in grid_centres():
        key = index.classify(lon, lat)
        if key is None:
            continue
        cells.append((hex_vertices(lon, lat), key))

    out = bytearray()
    # Заголовок: версия, число ячеек, число вершин на ячейку (контракт).
    out.append(1)
    put_varint(out, len(cells))
    out.append(6)

    prev_lon = 0
    prev_lat = 0
    for vertices, _ in cells:
        for lon, lat in vertices:
            qlon = int(round(lon * QUANT))
            qlat = int(round(lat * QUANT))
            put_varint(out, zigzag(qlon - prev_lon))
            put_varint(out, zigzag(qlat - prev_lat))
            prev_lon, prev_lat = qlon, qlat
    for _, key in cells:
        out.append(key)

    packed = base64.b64encode(zlib.compress(bytes(out), 9)).decode("ascii")
    payload = {
        "encoding": "zlib+base64",
        "format": "globe-land-v1",
        "quant": QUANT,
        "vertsPerCell": 6,
        "cells": len(cells),
        "keys": KEY_NAMES,
        "source": "Natural Earth 110m (data/geo/world.geojson), hex grid 1°",
        "data": packed,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":")) + "\n", encoding="utf-8")
    ru = sum(1 for _, key in cells if key == RUSSIA_KEY)
    print(f"полигонов: {index.count} | ячеек суши: {len(cells)} (Россия: {ru})")
    print(
        f"глобус: {OUT.relative_to(ROOT)} {OUT.stat().st_size // 1024} КБ base64 | raw {len(out) // 1024} КБ"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
