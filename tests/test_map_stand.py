"""Стенд d3-карты обязан считать то же, что снимок.

`design-plans/d3-map/map.html` — собранный артефакт: в нём лежат сырые строки
(`__ROWS__`), геометрия (`__GEO__`) и эталон (`__EXPECTED__`), снятый с поля
`cities`. Эталон вшивается на сборке, поэтому артефакт может тихо отстать от
`public/assets/vacancies.json` — и тогда карта-доказательство расходится с
картой на главной, оставаясь при этом «зелёной» для гейта рендера: гейт
проверяет рендер, а не свежесть.

Тест пересчитывает эталон из текущего снимка и падает, если артефакт собран на
другом. Пересборка — `python3 design-plans/d3-map/build_map.py`; в ежедневном
проходе её делает `scripts/daily.py`, поэтому красный тест означает, что
снимок обновили в обход прохода.

std, не pytest: у проекта нет зависимостей.
Запуск: python3 -m unittest discover tests
"""

import json
import re
import unittest
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ARTIFACT = ROOT / "design-plans" / "d3-map" / "map.html"
TEMPLATE = ROOT / "design-plans" / "d3-map" / "map.template.html"
D3 = ROOT / "design-plans" / "d3-map" / "d3.min.js"
ASSETS = ROOT / "public" / "assets"

MIN_MEDIAN = 3  # тот же порог, что `salaryStats` в src/lib/aggregates.ts


def literal(text, name):
    """Достать JSON-литерал `window.<name> = …` без регэкспов по 170 КБ.

    `raw_decode` останавливается ровно на конце объекта, поэтому `}` и `;`
    внутри данных его не сбивают.
    """
    marker = f"window.{name} = "
    start = text.index(marker) + len(marker)
    value, _ = json.JSONDecoder().raw_decode(text, start)
    return value


def quantile(values, q):
    """Тип 7 (R по умолчанию) — то же, что `d3.median` и `quantile` в aggregates.ts."""
    ordered = sorted(values)
    pos = (len(ordered) - 1) * q
    low = int(pos // 1)
    high = int(-(-pos // 1))
    if low == high:
        return ordered[low]
    return ordered[low] + (ordered[high] - ordered[low]) * (pos - low)


def expected_from_rows(rows, city_count):
    """Эталон, каким его должен посчитать d3 из сырых строк."""
    counts = Counter(row[0] for row in rows)
    mids = defaultdict(list)
    for city, mid, currency, *_geo in rows:
        if mid is not None and currency == "RUR":
            mids[city].append(mid)
    cities = []
    for index in range(city_count):
        values = mids.get(index, [])
        median = round(quantile(values, 0.5)) if len(values) >= MIN_MEDIAN else None
        cities.append([counts.get(index, 0), median, len(values)])
    return {"total": sum(counts.values()), "cities": cities}


class MapStandTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.artifact = ARTIFACT.read_text(encoding="utf-8")
        cls.snapshot = json.loads(
            (ASSETS / "vacancies.json").read_text(encoding="utf-8")
        )
        cls.meta = json.loads((ASSETS / "map-meta.json").read_text(encoding="utf-8"))
        cls.geo = literal(cls.artifact, "__GEO__")
        cls.rows = literal(cls.artifact, "__ROWS__")
        cls.expected = literal(cls.artifact, "__EXPECTED__")

    def test_artifact_is_current(self):
        """Артефакт собран на том же снимке, что и главная."""
        live = self.snapshot["cities"]
        want = {
            "total": sum(city[3] for city in live),
            "cities": [[city[3], city[4], city[5]] for city in live],
        }
        self.assertEqual(
            self.rows["generated"],
            self.snapshot["generated"],
            "стенд собран на другом снимке — пересоберите design-plans/d3-map",
        )
        self.assertEqual(
            len(self.rows["cities"]), len(live), "городов в стенде ≠ в снимке"
        )
        self.assertEqual(self.expected["total"], want["total"], "всего вакансий")
        for index, (got, expected) in enumerate(
            zip(self.expected["cities"], want["cities"])
        ):
            self.assertEqual(
                got,
                expected,
                f"{live[index][0]}: [точек, медиана, вилок] в стенде {got} ≠ в снимке {expected}",
            )

    def test_baked_numbers_match_the_rows(self):
        """Эталон в артефакте совпадает с тем, что из него же посчитает d3.

        Ловит не расхождение со снимком, а испорченную сборку: если `build_map.py`
        положит в `__EXPECTED__` не то, что лежит в `__ROWS__`, гейт рендера
        этого не увидит — он смотрит на `data-error`, а `data-error` выставит
        только браузер.
        """
        self.assertEqual(
            self.expected,
            expected_from_rows(self.rows["rows"], len(self.rows["cities"])),
            "числа в артефакте не сходятся с его же сырыми строками",
        )

    def test_projection_matches_map_meta(self):
        """Геометрия артефакта — та же мета, по которой рисует canvas."""
        for key in ("width", "height", "lonMin", "lonMax", "mercTop", "mercBottom"):
            self.assertEqual(
                self.geo[key], self.meta[key], f"__GEO__.{key} ≠ map-meta.json"
            )
        self.assertEqual(
            self.geo["focus"], self.meta["focus"], "__GEO__.focus ≠ map-meta.json"
        )

    def test_artifact_opens_without_network(self):
        """Один файл и вендоренный d3: ни CDN, ни fetch."""
        self.assertTrue(
            D3.is_file(), "нет design-plans/d3-map/d3.min.js — артефакт не офлайн"
        )
        self.assertIn('src="d3.min.js"', self.artifact)
        self.assertNotIn("http://", self.artifact)
        self.assertNotIn("https://", self.artifact)

    def test_template_reports_itself(self):
        """Контракт гейта: страница сама говорит, что дорисовалась или упала."""
        template = TEMPLATE.read_text(encoding="utf-8")
        self.assertIn('dataset.rendered = "1"', template)
        self.assertIn("dataset.error", template)


if __name__ == "__main__":
    unittest.main()
