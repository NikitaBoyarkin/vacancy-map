#!/usr/bin/env python3
"""Собрать `chart.html` из снимка: сырые строки внутрь, ожидания из `eda.json`.

Агрегаты здесь НЕ считаются — это делает d3 в браузере (`d3.bin`, `d3.rollup`,
`d3.quantile`). Скрипт только раскладывает сырьё в литерал и рядом кладёт
`eda.json` как эталон: если d3 насчитает другое, страница сама выставит
`data-error` и гейт рендера покраснеет.

Почему литерал, а не `fetch`: страница открывается двойным кликом с `file://`,
где `fetch`/`d3.json` падают на CORS. Поэтому данные вшиваются на сборке.

Запуск: `python3 design-plans/d3-eda/build_chart.py`
"""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ASSETS = ROOT / "public" / "assets"

TEMPLATE = HERE / "chart.template.html"
OUT = HERE / "chart.html"


def main() -> None:
    payload = json.loads((ASSETS / "vacancies.json").read_text(encoding="utf-8"))
    eda = json.loads((ASSETS / "eda.json").read_text(encoding="utf-8"))

    # Только три поля: вилка (уже gross и в рублях), индекс роли, индекс опыта.
    # Всё остальное d3 не нужно, а лишние байты ломают идею «одна мысль».
    rows = [
        [row[8] if row[15] == "RUR" else None, row[13], row[14]]
        for row in payload["vacancies"]
    ]

    data = {
        "generated": payload["generated"],
        "roles": payload["roles"],
        "experience": payload["experience"],
        "rows": rows,
    }

    # Эталон: ровно те числа, что показывает /eda/. Сверка идёт по ним, а не по
    # переписанным в JS константам.
    expected = {
        "total": eda["total"],
        "histogram": [bin_[2] for bin_ in eda["salary"]["histogram"]],
        "salary": {
            key: eda["salary"][key] for key in ("n", "p10", "p25", "p50", "p75", "p90")
        },
        "expPoints": [
            {"label": point["label"], "n": point["n"], "median": point["median"]}
            for point in eda["expCurve"]["points"]
        ],
        "r": eda["expCurve"]["r"],
        "coverage": eda["coverage"],
    }

    html = TEMPLATE.read_text(encoding="utf-8")
    for token, value in (
        ("__DATA_LITERAL__", data),
        ("__EXPECTED_LITERAL__", expected),
    ):
        literal = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
        if token not in html:
            raise SystemExit(f"в шаблоне нет плейсхолдера {token}")
        html = html.replace(token, literal)

    OUT.write_text(html, encoding="utf-8")
    print(
        f"{OUT.relative_to(ROOT)} · строк {len(rows)} · бинов {len(expected['histogram'])}"
    )


if __name__ == "__main__":
    main()
