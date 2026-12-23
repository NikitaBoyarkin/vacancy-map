"""Тулбар фильтров `/graph/` — справа вверху панели, как на доске `/vacancy/`.

Гейт читает собранный `docs/`, а не шаблон: `section-tabs.ts` и клиент графа
молча выходят при расхождении разметки, поэтому «селект есть в исходнике» —
не доказательство. Проверяем три вещи:

1. фильтры лежат в `.section-head`, а не в левом рейле разделов;
2. у каждого графа есть ось, значение, поиск и счётчик (без дубля поиска);
3. старые чекбоксы по осям не остались в собранной странице.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
PAGES = ("graph/index.html", "en/graph/index.html")
GRAPH_IDS = ("market", "companies", "cities", "vacancies")


@unittest.skipUnless(
    (DOCS / "graph" / "index.html").exists(),
    "нет собранного docs/ — сначала bun run build",
)
class GraphToolbar(unittest.TestCase):
    def html(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_filters_sit_in_the_panel_head_not_the_side_rail(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                self.assertIn(
                    'class="section-body is-wide"', html, "граф не в wide-режиме"
                )
                head = html.find('class="section-head"')
                panels = html.find('class="section-panels"')
                filters = html.find('data-vg-filters-for="market"')
                panel = html.find('data-tab-panel="market"')
                self.assertGreater(head, -1, "нет шапки инструментов")
                self.assertGreater(filters, head, "фильтры не в шапке")
                self.assertGreater(filters, panels, "фильтры не в панелях")
                self.assertLess(filters, panel, "фильтры не над графом")

                side_start = html.find('class="section-side"')
                self.assertNotIn(
                    "data-vg-filters-for=",
                    html[side_start:panels],
                    "фильтры остались в левом рейле",
                )

    def test_every_graph_has_axis_value_search_and_count(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                for graph_id in GRAPH_IDS:
                    with self.subTest(graph=graph_id):
                        for marker in (
                            f'data-vg-filters-for="{graph_id}"',
                            f'data-tab-extra="{graph_id}"',
                            f'id="{graph_id}-value"',
                            f'id="{graph_id}-search"',
                            f'id="{graph_id}-count"',
                            "data-vg-axis-select",
                            "data-vg-value-select",
                            "data-vg-search",
                            "data-vg-count",
                            "data-vg-option-axis=",
                        ):
                            self.assertIn(marker, html, f"нет {marker}")
                # Один поиск на граф: в .vg-bar дубля больше нет.
                toolbar_panels = re.findall(
                    r'<div class="graph-filters" data-vg-filters-for=', html
                )
                searches = re.findall(r"<input\b[^>]*data-vg-search", html)
                self.assertEqual(
                    len(toolbar_panels), len(searches), "поиск продублирован"
                )

    def test_old_checkbox_filters_are_gone(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                for marker in (
                    "data-vg-filter-state",
                    'data-vg-value="',
                    "graph-filter-list",
                    "graph-filter-master",
                ):
                    self.assertNotIn(marker, html, f"старый фильтр остался: {marker}")


if __name__ == "__main__":
    unittest.main()
