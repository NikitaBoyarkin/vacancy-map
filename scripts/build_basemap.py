"""Печёт подложку карты: GeoJSON стран мира -> один SVG в проекции Меркатора.

Два слоя: страны Natural Earth (заливка + границы государств) и границы
регионов РФ поверх них (только обводка, без заливки) — внутренняя сетка нужна
на городском зуме, где стран уже не видно.

Подложка статическая: рантайм только рисует готовую картинку с обрезкой
по видимой области. Проекция, границы мира и окно фокуса выгружаются в
map-meta.json, чтобы фронтенд считал координаты по той же формуле.

Запуск: python scripts/build_basemap.py
"""

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE_WORLD = ROOT / "data" / "geo" / "world.geojson"
SOURCE_REGIONS = ROOT / "data" / "geo" / "russia.geojson"
SVG_OUT = ROOT / "public" / "assets" / "basemap.svg"
META_OUT = ROOT / "public" / "assets" / "map-meta.json"

# Мир целиком, без Антарктиды: полюс растягивает Меркатор до бесконечности,
# а вакансий там нет. Разрез по 180-му меридиану — стандартный: Чукотка
# попадает в левый край, это артефакт проекции, а не ошибка данных.
LON_MIN, LON_MAX = -180.0, 180.0
LAT_MIN, LAT_MAX = -56.0, 84.0
WIDTH = 1000.0
TOLERANCE = 0.35

# Фокус камеры при старте — Россия. Считается из регионов, а не вписана
# числом: смена источника границ не должна тихо ломать стартовый вид.
FOCUS_LON_MIN = 19.0


def mercator(lat):
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


MERC_TOP = mercator(LAT_MAX)
MERC_BOTTOM = mercator(LAT_MIN)
HEIGHT = WIDTH * (MERC_TOP - MERC_BOTTOM) / math.radians(LON_MAX - LON_MIN)


def project(lon, lat):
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


def ring_points(geometry):
    """Все вершины геометрии — для расчёта окна фокуса."""
    for polygon in polygons_of(geometry):
        for ring in polygon:
            for lon, lat in ring:
                yield lon, lat


def countries_svg():
    data = json.loads(SOURCE_WORLD.read_text(encoding="utf-8"))
    shapes = []
    for feature in data["features"]:
        # Антарктида: обрезка по широте развернула бы её в полосу по низу карты.
        if feature["properties"].get("CONTINENT") == "Antarctica":
            continue
        for polygon in polygons_of(feature["geometry"]):
            paths = "".join(ring_path(ring) for ring in polygon)
            if paths:
                shapes.append(paths)
    return len(shapes), "".join(shapes)


def regions_svg():
    if not SOURCE_REGIONS.exists():
        return 0, "", None
    data = json.loads(SOURCE_REGIONS.read_text(encoding="utf-8"))
    shapes = []
    lon_min = lat_min = math.inf
    lon_max = lat_max = -math.inf
    for feature in data["features"]:
        for polygon in polygons_of(feature["geometry"]):
            paths = "".join(ring_path(ring) for ring in polygon)
            if paths:
                shapes.append(paths)
        for lon, lat in ring_points(feature["geometry"]):
            # Чукотка за антимеридианом лежит в минусе долготы и раздула бы
            # окно фокуса на весь мир — в кадр входит только основная часть.
            if lon < FOCUS_LON_MIN:
                continue
            lon_min = min(lon_min, lon)
            lon_max = max(lon_max, lon)
            lat_min = min(lat_min, lat)
            lat_max = max(lat_max, lat)
    if not shapes:
        return 0, "", None
    focus = {
        "lonMin": round(lon_min, 2),
        "lonMax": round(lon_max, 2),
        "latMin": round(lat_min, 2),
        "latMax": round(lat_max, 2),
    }
    return len(shapes), "".join(shapes), focus


def build():
    count, land = countries_svg()
    region_count, regions, focus = regions_svg()

    layers = (
        f'<rect width="100%" height="100%" fill="var(--map-sea)"/>\n'
        f'<g fill="var(--map-land)" fill-rule="evenodd" stroke="var(--map-border)" '
        f'stroke-width="0.55" stroke-linejoin="round"><path d="{land}"/></g>\n'
    )
    if regions:
        layers += (
            f'<g fill="none" stroke="var(--map-border)" stroke-width="0.35" '
            f'stroke-linejoin="round" opacity="0.55"><path d="{regions}"/></g>\n'
        )

    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{round(WIDTH)}" '
        f'height="{round(HEIGHT)}" viewBox="0 0 {round(WIDTH)} {round(HEIGHT)}">\n'
        "<title>Мир</title>\n"
        "<desc>Страны: Natural Earth 110m; границы регионов РФ: click_that_hood "
        "(codeforgermany). Проекция Меркатора, упрощение Дугласа—Пекера.</desc>\n"
        f"{layers}"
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
        # Долготы в мире уже лежат в −180…180: сдвиг +360 сломал бы полюса.
        "wrapLon": False,
        "focus": focus,
    }
    META_OUT.write_text(json.dumps(meta, indent=2), encoding="utf-8")

    print(f"стран: {count} | регионов РФ: {region_count}")
    print(f"подложка: {SVG_OUT.relative_to(ROOT)} {SVG_OUT.stat().st_size // 1024} КБ")
    print(f"мир: {round(WIDTH)}×{round(HEIGHT)} | фокус: {focus}")


if __name__ == "__main__":
    build()
