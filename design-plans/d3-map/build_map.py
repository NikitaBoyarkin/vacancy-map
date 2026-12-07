#!/usr/bin/env python3
"""Собрать `map.html` — карту главной страницы как самодостаточный d3-артефакт.

Считает НЕ этот скрипт, а d3 в браузере: `d3.rollup` по сырым строкам снимка,
`d3.median` для вилки города, `d3.geoMercator` для проекции. Скрипт только
раскладывает сырьё в литералы и кладёт рядом эталон (`cities` из
`vacancies.json`) — если d3 насчитает другое, страница сама выставит
`data-error`, и гейт рендера покраснеет.

Почему литерал, а не `fetch`: страница открывается двойным кликом с `file://`,
где `fetch`/`d3.json` падают на CORS. Данные и подложка вшиваются на сборке.

Запуск: `python3 design-plans/d3-map/build_map.py`
"""

from __future__ import annotations

import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ASSETS = ROOT / "public" / "assets"

TEMPLATE = HERE / "map.template.html"
OUT = HERE / "map.html"


def basemap_markup(meta: dict) -> str:
    """Внутренности `basemap.svg` без внешнего тега и без моря.

    Море рисует сама страница: меридианная сетка должна лежать на воде, а не
    поверх суши, поэтому порядок такой — вода, сетка, подложка. Если море
    останется внутри подложки, оно закроет сетку целиком.
    """
    markup = (ASSETS / "basemap.svg").read_text(encoding="utf-8")
    start = markup.index(">", markup.index("<svg")) + 1
    inner = markup[start : markup.rindex("</svg>")]
    sea = re.compile(r'<rect width="100%" height="100%" fill="var\(--map-sea\)"/>')
    if not sea.search(inner):
        raise SystemExit("в basemap.svg нет моря — проекция подложки изменилась")
    return sea.sub("", inner, count=1)


def main() -> None:
    payload = json.loads((ASSETS / "vacancies.json").read_text(encoding="utf-8"))
    meta = json.loads((ASSETS / "map-meta.json").read_text(encoding="utf-8"))
    cities = payload["cities"]

    # Геометрия: имя и координаты. Числа (сколько вакансий, какая медиана)
    # остаются эталоном и в данные для рисования не попадают — иначе сверка
    # сравнивала бы величину сама с собой.
    geo = {
        key: meta[key]
        for key in (
            "width",
            "height",
            "lonMin",
            "lonMax",
            "mercTop",
            "mercBottom",
            "focus",
        )
    }
    rows = {
        "generated": payload["generated"],
        "cities": [[city[0], city[1], city[2]] for city in cities],
        # [индекс города, медиана вилки | null, валюта, ш., д.]. Валюта нужна,
        # потому что 1695 EUR — не 1695 ₽, и медиана считается только по рублям.
        # Координаты — координаты вакансии, а не центра города: у Москвы 264
        # различные точки на 85 км, и без них нечего класть в сетку плотности.
        "rows": [
            [row[2], row[8], row[15], row[3], row[4]] for row in payload["vacancies"]
        ],
    }
    # Эталон — те же числа, что показывает главная: `cities[i][3..5]`.
    expected = {
        "total": sum(city[3] for city in cities),
        "cities": [[city[3], city[4], city[5]] for city in cities],
    }

    html = TEMPLATE.read_text(encoding="utf-8")
    replacements = {
        "__GEO_LITERAL__": json.dumps(geo, ensure_ascii=False, separators=(",", ":")),
        "__ROWS_LITERAL__": json.dumps(rows, ensure_ascii=False, separators=(",", ":")),
        "__EXPECTED_LITERAL__": json.dumps(
            expected, ensure_ascii=False, separators=(",", ":")
        ),
        "__BASEMAP__": basemap_markup(meta),
    }
    for token, value in replacements.items():
        if token not in html:
            raise SystemExit(f"в шаблоне нет плейсхолдера {token}")
        html = html.replace(token, value)

    OUT.write_text(html, encoding="utf-8")
    print(
        f"{OUT.relative_to(ROOT)} · городов {len(cities)} · вакансий {len(payload['vacancies'])} "
        f"· медиан {sum(1 for city in cities if city[4] is not None)}"
    )


if __name__ == "__main__":
    main()
