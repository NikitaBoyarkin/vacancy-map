"""Печёт подложку карты: GeoJSON регионов -> один SVG в проекции Меркатора.

Подложка статическая: рантайм только рисует готовую картинку с обрезкой
по видимой области. Проекция и границы мира выгружаются в map-meta.json,
чтобы фронтенд считал координаты по той же формуле, что и здесь.

Запуск: python scripts/build_basemap.py
"""

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "geo" / "russia.geojson"
SVG_OUT = ROOT / "public" / "assets" / "basemap.svg"
META_OUT = ROOT / "public" / "assets" / "map-meta.json"

# Мир: Россия целиком. Долготы западнее нуля переносятся на +360,
# чтобы Чукотка не разрывалась на две части.
LON_MIN, LON_MAX = 19.0, 191.0
LAT_MIN, LAT_MAX = 41.0, 82.0
WIDTH = 1000.0
TOLERANCE = 0.35


def mercator(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


MERC_TOP = mercator(LAT_MAX)
MERC_BOTTOM = mercator(LAT_MIN)
HEIGHT = WIDTH * (MERC_TOP - MERC_BOTTOM) / math.radians(LON_MAX - LON_MIN)


def project(lon, lat):
    lon = lon + 360 if lon < 0 else lon
    lon = min(max(lon, LON_MIN), LON_MAX)
    lat = min(max(lat, LAT_MIN), LAT_MAX)
    x = (lon - LON_MIN) / (LON_MAX - LON_MIN) * WIDTH
    y = (MERC_TOP - mercator(lat)) / (MERC_TOP - MERC_BOTTOM) * HEIGHT
    return x, y


def simplify(points, tolerance):
    """Дуглас—Пекер: убирает точки, не влияющие на форму."""
    if len(points) < 3:
        return points
    x0, y0 = points[0]
    x1, y1 = points[-1]
    dx, dy = x1 - x0, y1 - y0
    length2 = dx * dx + dy * dy
    farthest = tolerance * tolerance
    split = 0
    for index in range(1, len(points) - 1):
        px, py = points[index]
        tip = (
            max(0, min(1, ((px - x0) * dx + (py - y0) * dy) / length2))
            if length2
            else 0
        )
        distance2 = (px - x0 - tip * dx) ** 2 + (py - y0 - tip * dy) ** 2
        if distance2 > farthest:
            farthest = distance2
            split = index
    if not split:
        return [points[0], points[-1]]
    return simplify(points[: split + 1], tolerance)[:-1] + simplify(
        points[split:], tolerance
    )


def ring_path(ring):
    points = [project(lon, lat) for lon, lat in ring]
    points = simplify(points, TOLERANCE)
    if len(points) < 3:
        return ""
    rounded = [(round(x, 1), round(y, 1)) for x, y in points]
    if rounded[0] != rounded[-1]:
        rounded.append(rounded[0])
    x0, y0 = rounded[0]
    pieces = [f"M{x0} {y0}l"]
    for x, y in rounded[1:]:
        pieces.append(f"{round(x - x0, 1)} {round(y - y0, 1)}")
        x0, y0 = x, y
    body = pieces[0] + " ".join(pieces[1:]).replace(" -", "-").replace(" 0 ", " 0 ")
    return body + "z"


def polygons_of(geometry):
    if geometry["type"] == "Polygon":
        return [geometry["coordinates"]]
    if geometry["type"] == "MultiPolygon":
        return geometry["coordinates"]
    return []


def build():
    data = json.loads(SOURCE.read_text(encoding="utf-8"))
    shapes = []
    for feature in data["features"]:
        for polygon in polygons_of(feature["geometry"]):
            paths = "".join(ring_path(ring) for ring in polygon)
            if paths:
                shapes.append(paths)
    land = "".join(shapes)

    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{round(WIDTH)}" '
        f'height="{round(HEIGHT)}" viewBox="0 0 {round(WIDTH)} {round(HEIGHT)}">\n'
        "<title>Россия</title>\n"
        "<desc>Границы регионов: click_that_hood (codeforgermany), проекция Меркатора, "
        "упрощение Дугласа—Пекера.</desc>\n"
        '<rect width="100%" height="100%" fill="var(--map-sea)"/>\n'
        f'<g fill="var(--map-land)" fill-rule="evenodd" stroke="var(--map-border)" stroke-width="0.55" '
        f'stroke-linejoin="round"><path d="{land}"/></g>\n'
        "</svg>\n"
    )
    SVG_OUT.parent.mkdir(parents=True, exist_ok=True)
    SVG_OUT.write_text(svg, encoding="utf-8")

    meta = {
        "width": round(WIDTH, 1),
        "height": round(HEIGHT, 1),
        "lonMin": LON_MIN,
        "lonMax": LON_MAX,
        "latMin": LAT_MIN,
        "latMax": LAT_MAX,
        "mercTop": MERC_TOP,
        "mercBottom": MERC_BOTTOM,
    }
    META_OUT.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"регионов: {len(data['features'])} | полигонов: {len(shapes)}")
    print(f"подложка: {SVG_OUT.relative_to(ROOT)} {SVG_OUT.stat().st_size // 1024} КБ")
    print(f"мир: {round(WIDTH)}×{round(HEIGHT)}")


if __name__ == "__main__":
    build()
