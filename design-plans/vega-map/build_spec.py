"""Стенд: карта вакансий как спека Vega-Lite (по мотивам vega world-map).

Читает снимок страницы (`public/assets/vacancies.json`) и границы регионов РФ
(`data/geo/russia.geojson`), пишет `map.vl.json` с ВСТРОЕННЫМИ данными — спека
открывается двойным кликом, без сервера и без CSV рядом.

Что здесь считается, а не берётся на веру:

  * границы упрощаются Дугласом—Пекером в градусах; допуск — константа ниже,
    после правки проверять форму глазами (Карелия, Байкал, Камчатка);
  * точки городов — те же агрегаты, что у живой карты: `cities` из снимка,
    медиана считается по городам с >= 3 вилками, иначе `null`;
  * окно кадра — `focus` из `map-meta.json`, то же, что у d3-карты, чтобы
    спека и страница показывали один и тот же кусок России.

Запуск: python3 design-plans/vega-map/build_spec.py
"""

from __future__ import annotations

import json
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SNAPSHOT = ROOT / "public" / "assets" / "vacancies.json"
META = ROOT / "public" / "assets" / "map-meta.json"
REGIONS = ROOT / "data" / "geo" / "russia.geojson"
OUT = Path(__file__).resolve().parent / "map.vl.json"

# Допуск упрощения в градусах. 0.02° ≈ 2 км: береговая линия на 1000 px кадра
# держится, а 93 тысячи вершин исходника схлопываются до десятков тысяч.
TOLERANCE = 0.02
WIDTH, MAP_H = 1000, 620
# Нижняя полоса под легенды: карта занимает MAP_H, остальное — поле легенд.
HEIGHT = MAP_H + 140

# Палитра светлой темы (`src/styles/tokens.css`): карта не выдумывает цвета,
# а берёт те же, что страница.
PAPER = "#e8e2ba"  # море: фон кадра
PAPER_PAGE = "#f4efca"
LAND = "#fbf6e2"
BORDER = "#84848b"
INK = "#18181b"
MUTED = "#52525b"
COOL = "#0d7377"
MID = "#a8d94f"
WARM = "#b45309"

# Тот же домен, что у слоя «вилка» живой карты.
SALARY_DOMAIN = [80000, 320000]
LABELS_TOP_N = 12
LABEL_FILTER = [{"filter": "isValid(datum.label) && datum.label !== ''"}]


def simplify(
    points: list[tuple[float, float]], tol: float
) -> list[tuple[float, float]]:
    """Дуглас—Пекер по открытой ломаной (та же идея, что в build_basemap.py)."""
    if len(points) < 3:
        return points
    x0, y0 = points[0]
    x1, y1 = points[-1]
    dx, dy = x1 - x0, y1 - y0
    length2 = dx * dx + dy * dy
    farthest = tol * tol
    split = 0
    for index in range(1, len(points) - 1):
        px, py = points[index]
        t = (
            max(0.0, min(1.0, ((px - x0) * dx + (py - y0) * dy) / length2))
            if length2
            else 0.0
        )
        d2 = (px - x0 - t * dx) ** 2 + (py - y0 - t * dy) ** 2
        if d2 > farthest:
            farthest = d2
            split = index
    if not split:
        return [points[0], points[-1]]
    return simplify(points[: split + 1], tol)[:-1] + simplify(points[split:], tol)


def simplify_ring(
    ring: list[tuple[float, float]], tol: float
) -> list[tuple[float, float]]:
    """Кольцо — не ломаная: замкнутый контур режем на две дуги, иначе
    у первой и последней точки совпадают координаты и разбиение вырождается."""
    if len(ring) < 5:
        return ring
    start = ring[0]
    far = max(
        range(len(ring)),
        key=lambda i: (ring[i][0] - start[0]) ** 2 + (ring[i][1] - start[1]) ** 2,
    )
    if far <= 1 or far >= len(ring) - 1:
        far = len(ring) // 2
    left = simplify(ring[: far + 1], tol)
    right = simplify(ring[far:], tol)
    out = left + right[1:]
    if out[0] != out[-1]:
        out.append(out[0])
    return out


def simplify_geometry(geometry: dict, tol: float) -> dict:
    kind = geometry["type"]
    polygons = (
        [geometry["coordinates"]] if kind == "Polygon" else geometry["coordinates"]
    )
    kept: list[list[list[list[float]]]] = []
    for polygon in polygons:
        rings = []
        for ring in polygon:
            simplified = simplify_ring([(float(x), float(y)) for x, y in ring], tol)
            if len(simplified) < 5:
                continue
            rings.append([[round(x, 3), round(y, 3)] for x, y in simplified])
        if rings:
            kept.append(rings)
    if not kept:
        return {"type": "MultiPolygon", "coordinates": []}
    return (
        {"type": "Polygon", "coordinates": kept[0]}
        if len(kept) == 1
        else {
            "type": "MultiPolygon",
            "coordinates": kept,
        }
    )


def load_land(tol: float) -> tuple[dict, int]:
    data = json.loads(REGIONS.read_text(encoding="utf-8"))
    features = []
    vertices = 0
    for feature in data["features"]:
        geometry = simplify_geometry(feature["geometry"], tol)
        coords = geometry["coordinates"]
        polygons = [coords] if geometry["type"] == "Polygon" else coords
        for polygon in polygons:
            for ring in polygon:
                vertices += len(ring)
        if vertices == 0:
            continue
        features.append(
            {
                "type": "Feature",
                "properties": {"name": feature["properties"].get("name", "")},
                "geometry": geometry,
            }
        )
    return {"type": "FeatureCollection", "features": features}, vertices


def mercator(lat: float) -> float:
    """Меркатор в тех же единицах, что `build_basemap.py`: ln(tan(π/4 + φ/2))."""
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def projection_params(focus: dict, width: float, height: float) -> dict:
    """Меркатор с явными `scale`/`translate` вместо `fit`.

    `fit` по контуру окна дал сжатый кадр: край кадра по широте тянет масштаб,
    и точки городов легли в полосу. Здесь масштаб считается той же формулой,
    что у подложки страницы (`scripts/build_basemap.py`), поэтому окно фокуса
    занимает кадр целиком.

    d3 (и Vega) считает x = tx + scale·λ, y = ty − scale·merc(φ),
    с λ и merc в радианах.
    """
    lon_min, lon_max = focus["lonMin"], focus["lonMax"]
    lat_min, lat_max = focus["latMin"], focus["latMax"]
    span_x = math.radians(lon_max - lon_min)
    span_y = mercator(lat_max) - mercator(lat_min)
    scale = min(width / span_x, height / span_y)
    tx = width / 2 - scale * (math.radians(lon_min) + math.radians(lon_max)) / 2
    ty = height / 2 + scale * (mercator(lat_min) + mercator(lat_max)) / 2
    return {
        "type": "mercator",
        "scale": round(scale, 3),
        "translate": [round(tx, 2), round(ty, 2)],
    }


def plural(n: int, one: str, few: str, many: str) -> str:
    if n % 10 == 1 and n % 100 != 11:
        return one
    if 2 <= n % 10 <= 4 and not 12 <= n % 100 <= 14:
        return few
    return many



# Оценка габарита подписи: кегль 10 px, кириллица без наклонов. Ширина взята
# из замера отрендеренного PNG (17 символов «Нижний Новгород» заняли 118 px
# при кегле 10 — то есть ~7 px на символ), а не из головы: заниженная ширина
# пропускает наезд, потому что наезд виден, а цифра — нет.
CHAR_W = 7.0
LABEL_H = 13

# Минимальный зазор между подписью и её кружком: подпись не должна садиться
# внутрь собственного кольца, а у Москвы радиус ~17 px.
GAP = 6


def overlaps(a: tuple, b: tuple, pad: float = 3.0) -> bool:
    return not (
        a[2] + pad <= b[0] or b[2] + pad <= a[0] or a[3] + pad <= b[1] or b[3] + pad <= a[1]
    )


def radius(count: int, lo: float = 1.0, hi: float = 487.0) -> float:
    """Радиус кружка в пикселях — та же sqrt-шкала `[12, 900]`, что в спеке."""
    size = 12 + (math.sqrt(count) - math.sqrt(lo)) / (math.sqrt(hi) - math.sqrt(lo)) * (900 - 12)
    return math.sqrt(size / math.pi)


def anchors(x: float, y: float, r: float, width: float) -> list[tuple[float, float]]:
    """Восемь центров подписи вокруг точки. Порядок — от «справа» к «снизу»:
    подпись не должна лечь внутрь собственного кружка (у Москвы радиус ~17 px).
    Порядок перебора — тот же принцип, что `placeLabels` в `src/lib/map-render.ts`."""
    side = r + GAP + width / 2
    up = r + GAP + LABEL_H / 2
    return [
        (x + side, y + 2),
        (x - side, y + 2),
        (x, y - up),
        (x, y + up + 4),
        (x + side, y - up / 2 - 3),
        (x - side, y - up / 2 - 3),
        (x, y - up - LABEL_H),
        (x, y + up + LABEL_H),
    ]


def place_labels(cities: list, projection: dict) -> None:
    """Подписи в пикселях кадра, а не смещениями от точки.

    Vega-Lite 6.5 не знает каналов `dx`/`dy`/`align` — компилятор их молча
    выбрасывает (`WARN ... is dropped`), подпись садится в центр кружка и
    наезжает на соседей. Поэтому позиция подписи считается здесь: центр
    прямоугольника текста, а центрирование делает сам mark.

    Занятость проверяется и по кадру, и по уже поставленным подписям;
    если места нет ни в одной из восьми позиций, подпись снимается —
    пустое место честнее наезда.
    """
    scale = projection["scale"]
    tx, ty = projection["translate"]
    placed: list[tuple] = []
    for row in cities:
        if not row["label"]:
            continue
        x = tx + scale * math.radians(row["lon"])
        y = ty - scale * mercator(row["lat"])
        width = len(row["label"]) * CHAR_W
        r = radius(row["count"])
        for cx, cy in anchors(x, y, r, width):
            box = (cx - width / 2, cy - LABEL_H / 2, cx + width / 2, cy + LABEL_H / 2)
            inside = box[0] >= 2 and box[2] <= WIDTH - 2 and box[1] >= 2 and box[3] <= MAP_H - 2
            if inside and not any(overlaps(box, other) for other in placed):
                placed.append(box)
                row.update(lx=round(cx, 1), ly=round(cy, 1))
                break
        else:
            row["label"] = ""


def build() -> dict:
    snapshot = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    meta = json.loads(META.read_text(encoding="utf-8"))
    land, vertices = load_land(TOLERANCE)

    cities = [
        {
            "city": name,
            "lat": lat,
            "lon": lon,
            "count": count,
            "median": median,
            "priced": priced,
        }
        for name, lat, lon, count, median, priced in snapshot["cities"]
    ]
    projection = projection_params(meta["focus"], WIDTH, MAP_H)
    ranked = sorted(cities, key=lambda row: -row["count"])
    for index, row in enumerate(ranked):
        row["label"] = row["city"] if index < LABELS_TOP_N else ""
    place_labels(ranked, projection)
    labelled = sum(1 for row in cities if row["label"])

    dots = [
        {"lat": row[3], "lon": row[4], "title": row[1], "company": row[5]}
        for row in snapshot["vacancies"]
        if row[3] is not None and row[4] is not None
    ]

    total = len(snapshot["vacancies"])
    priced = sum(1 for row in cities if row["median"])

    tooltip_city = [
        {"field": "city", "type": "nominal", "title": "Город"},
        {
            "field": "count",
            "type": "quantitative",
            "title": "Вакансий",
            "format": ",.0f",
        },
        {
            "field": "median",
            "type": "quantitative",
            "title": "Медиана",
            "format": ",.0f",
        },
        {
            "field": "priced",
            "type": "quantitative",
            "title": "Назвали вилку",
            "format": ",.0f",
        },
    ]

    spec = {
        "$schema": "https://vega.github.io/schema/vega-lite/v6.json",
        "width": WIDTH,
        "height": HEIGHT,
        "background": PAPER,
        "padding": 0,
        "title": {
            "text": (
                f"Вакансии аналитиков: {total} {plural(total, 'точка', 'точки', 'точек')}, "
                f"{len(cities)} {plural(len(cities), 'город', 'города', 'городов')}"
            ),
            "subtitle": (
                f"Снимок {snapshot['generated']} · медиана вилки есть у {priced} "
                f"из {len(cities)} {plural(len(cities), 'города', 'городов', 'городов')} · "
                f"границы — Natural Earth, проекция Меркатора"
            ),
            "anchor": "start",
            "offset": 12,
            "color": INK,
            "subtitleColor": MUTED,
            "fontSize": 17,
            "subtitleFontSize": 11,
        },
        "projection": projection,
        "layer": [
            {
                "data": {"values": land},
                "mark": {
                    "type": "geoshape",
                    "fill": LAND,
                    "stroke": BORDER,
                    "strokeWidth": 0.4,
                    "strokeOpacity": 0.55,
                },
            },
            {
                "data": {"values": dots},
                "mark": {"type": "circle", "size": 9, "color": COOL, "opacity": 0.28},
                "encoding": {
                    "longitude": {"field": "lon", "type": "quantitative"},
                    "latitude": {"field": "lat", "type": "quantitative"},
                    "tooltip": [
                        {"field": "title", "type": "nominal", "title": "Вакансия"},
                        {"field": "company", "type": "nominal", "title": "Компания"},
                    ],
                },
            },
            {
                "data": {"values": cities},
                "mark": {
                    "type": "circle",
                    "opacity": 0.9,
                    "strokeWidth": {"expr": "isValid(datum.median) ? 1 : 1.4"},
                },
                "encoding": {
                    "longitude": {"field": "lon", "type": "quantitative"},
                    "latitude": {"field": "lat", "type": "quantitative"},
                    "size": {
                        "field": "count",
                        "type": "quantitative",
                        "scale": {"type": "sqrt", "range": [12, 900]},
                        "legend": {
                            "title": "Вакансий в городе",
                            "format": ",.0f",
                            "values": [1, 10, 50, 200],
                            "orient": "none",
                            "legendX": 24,
                            "legendY": MAP_H + 14,
                        },
                    },
                    "color": {
                        "condition": {
                            "test": "isValid(datum.median)",
                            "field": "median",
                            "type": "quantitative",
                            "scale": {
                                "domain": SALARY_DOMAIN,
                                "range": [COOL, MID, WARM],
                                "clamp": True,
                            },
                            "legend": {
                                "title": "Медиана вилки, ₽",
                                "format": "~s",
                                "orient": "none",
                                "legendX": 300,
                                "legendY": MAP_H + 54,
                                "direction": "horizontal",
                                "gradientLength": 180,
                            },
                        },
                        "value": "#dcd5b2",
                    },
                    "stroke": {
                        "condition": {"test": "isValid(datum.median)", "value": LAND},
                        "value": MUTED,
                    },
                    "tooltip": tooltip_city,
                },
            },
            # Подпись — два mark'а, а не один с обводкой: обводка 2.4 px
            # на кегле 10 съедает штрихи букв изнутри, и подпись пропадает
            # совсем (проверено — в SVG текст есть, в PNG его нет).
            {
                "data": {"values": cities},
                "transform": LABEL_FILTER,
                "mark": {
                    "type": "text",
                    "fontSize": 10,
                    "color": LAND,
                    "stroke": LAND,
                    "strokeWidth": 3.5,
                    "strokeJoin": "round",
                },
                "encoding": {
                    "x": {"field": "lx", "type": "quantitative", "scale": None},
                    "y": {"field": "ly", "type": "quantitative", "scale": None},
                    "text": {"field": "label", "type": "nominal"},
                },
            },
            {
                "data": {"values": cities},
                "transform": LABEL_FILTER,
                "mark": {"type": "text", "fontSize": 10, "color": INK},
                "encoding": {
                    "x": {"field": "lx", "type": "quantitative", "scale": None},
                    "y": {"field": "ly", "type": "quantitative", "scale": None},
                    "text": {"field": "label", "type": "nominal"},
                },
            },
            {
                "data": {
                    "values": [
                        {
                            "lx": 520,
                            "ly": MAP_H + 58,
                            "label": "Полый кружок — вилку назвали меньше трёх раз:",
                        },
                        {
                            "lx": 520,
                            "ly": MAP_H + 74,
                            "label": "медианы нет, и цвет не значит «дёшево».",
                        },
                    ]
                },
                "mark": {"type": "text", "fontSize": 10, "color": MUTED, "align": "left"},
                "encoding": {
                    "x": {"field": "lx", "type": "quantitative", "scale": None},
                    "y": {"field": "ly", "type": "quantitative", "scale": None},
                    "text": {"field": "label", "type": "nominal"},
                },
            },
        ],
        "config": {
            "view": {"stroke": None},
            "legend": {
                "labelColor": MUTED,
                "titleColor": INK,
                "labelFontSize": 10,
                "titleFontSize": 11,
                "symbolStrokeWidth": 0.5,
                "symbolStrokeColor": MUTED,
                "symbolFillColor": COOL,
            },
        },
    }

    size = len(json.dumps(spec, ensure_ascii=False))
    print(
        f"land vertices={vertices} · cities={len(cities)} · dots={len(dots)} "
        f"· labels={labelled} · spec={size / 1024:.0f} KB · tol={TOLERANCE}"
    )
    return spec


if __name__ == "__main__":
    OUT.write_text(
        json.dumps(build(), ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )
    print(f"written {OUT.relative_to(ROOT)}")
