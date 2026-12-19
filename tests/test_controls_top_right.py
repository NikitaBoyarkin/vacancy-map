"""Инструменты `/eda/` и `/company/` — справа вверху, как на доске `/vacancy/`.

Гейт читает собранный `docs/`, а не исходники: класс в `.astro` ещё ничего не
значит, если сборка не вывела его в HTML. Две части обещания:

1. инструменты лежат над контентом и **не** остаются в левом рейле разделов —
   это же смысл проверки `test_vacancy_board.py` для доски вакансий;
2. сама шапка выравнивается по правому краю в собранном CSS.

DOM-порядок при этом не тронут: выбор работодателя по-прежнему стоит до доски
(отдельно держит `test_built_pages.py`), а все `data-eda-*` остаются внутри
`[data-eda-filters]` — туда смотрит `src/scripts/eda.ts`.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
CSS = (
    "\n".join(
        path.read_text(encoding="utf-8") for path in (DOCS / "_astro").glob("*.css")
    )
    if (DOCS / "_astro").exists()
    else ""
)


@unittest.skipUnless(
    (DOCS / "eda").exists(), "нет собранного docs/ — сначала bun run build"
)
class TopRightControls(unittest.TestCase):
    EDA = ("eda/index.html", "en/eda/index.html")
    COMPANY = ("company/index.html", "en/company/index.html")

    def html(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_head_is_right_aligned_in_built_css(self) -> None:
        # Минимайзер склеивает селекторы: ищем правило по наличию `.section-head`
        # в списке селекторов, а не по точной строке `.section-head{`.
        rules = [
            body
            for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", CSS)
            if ".section-head" in selectors
        ]
        self.assertTrue(rules, "в сборке нет правила .section-head")
        self.assertTrue(
            any("justify-content:flex-end" in body for body in rules),
            "шапка инструментов не выравнивается по правому краю",
        )

    def test_eda_filters_sit_in_the_panel_head_not_the_side_rail(self) -> None:
        for relative in self.EDA:
            with self.subTest(page=relative):
                html = self.html(relative)
                head = html.find('class="section-head"')
                panels = html.find('class="section-panels"')
                filters = html.find("data-eda-filters")
                panel = html.find('data-tab-panel="salary"')
                self.assertGreater(head, -1, f"{relative}: нет шапки инструментов")
                self.assertGreater(filters, head, f"{relative}: фильтры не в шапке")
                self.assertGreater(filters, panels, f"{relative}: фильтры не в панелях")
                self.assertLess(filters, panel, f"{relative}: фильтры не над панелями")

                side_start = html.find('class="section-side"')
                side_end = html.find('class="section-panels"')
                self.assertGreater(side_start, -1, f"{relative}: нет рейла разделов")
                self.assertNotIn(
                    "data-eda-filters",
                    html[side_start:side_end],
                    f"{relative}: фильтры остались в левом рейле",
                )

    def test_eda_keeps_controls_and_hidden_gate(self) -> None:
        for relative in self.EDA:
            with self.subTest(page=relative):
                html = self.html(relative)
                self.assertRegex(
                    html,
                    r'<aside class="eda-filters"[^>]*data-eda-filters[^>]*hidden',
                    f"{relative}: панель фильтров видна без скрипта",
                )
                for marker in (
                    "data-eda-query",
                    "data-eda-group",
                    "data-eda-sort",
                    "data-eda-count",
                ):
                    self.assertIn(marker, html, f"{relative}: нет органа {marker}")

    def test_company_controls_sit_above_the_board(self) -> None:
        for relative in self.COMPANY:
            with self.subTest(page=relative):
                html = self.html(relative)
                head = html.find('class="section-head"')
                board = html.find('id="company-board"')
                self.assertGreater(head, -1, f"{relative}: нет шапки инструментов")
                self.assertGreater(board, -1, f"{relative}: нет доски")
                for marker in (
                    'id="company-pick"',
                    'id="company-group"',
                    'id="company-sort"',
                    'id="company-filter"',
                    'id="company-count"',
                ):
                    at = html.find(marker)
                    self.assertGreater(at, -1, f"{relative}: нет {marker}")
                    self.assertGreater(at, head, f"{relative}: {marker} не в шапке")
                    self.assertLess(at, board, f"{relative}: {marker} не над доской")


if __name__ == "__main__":
    unittest.main()
