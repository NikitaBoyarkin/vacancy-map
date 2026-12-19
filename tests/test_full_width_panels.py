"""«Срез по группам» и доска вакансий — на всю ширину страницы без рейла.

Рейл разделов уходит в горизонтальную полосу, но поля `--page-gutter` слева и
справа остаются: при выходе за край обрезался счётчик и крайние ячейки. Гейт
читает собранный `docs/`, а не исходный `.astro`, как и соседний
`test_controls_top_right.py`.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"

# `SectionTabs` держит стили в `is:global` — Astro встраивает их прямо в HTML,
# а не в `_astro/*.css`. Сканируем оба места, иначе гейт «зелёный» на пустом.
STYLE = re.compile(r"<style[^>]*>(.*?)</style>", re.S)


@unittest.skipUnless(
    (DOCS / "eda").exists(), "нет собранного docs/ — сначала bun run build"
)
class FullWidthPanels(unittest.TestCase):
    PAGES = (
        "eda/index.html",
        "en/eda/index.html",
        "vacancy/index.html",
        "en/vacancy/index.html",
    )

    def html(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def css(self) -> str:
        external = (
            "\n".join(
                path.read_text(encoding="utf-8")
                for path in (DOCS / "_astro").glob("*.css")
            )
            if (DOCS / "_astro").exists()
            else ""
        )
        inline = "\n".join(
            "\n".join(STYLE.findall(self.html(page))) for page in self.PAGES
        )
        return external + "\n" + inline

    def test_both_pages_ask_for_wide_sections(self) -> None:
        for relative in self.PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                self.assertIn(
                    'class="section-body is-wide"', html, f"{relative}: нет wide-режима"
                )
                self.assertIn(
                    'class="section-panels"', html, f"{relative}: нет панелей"
                )

    def test_wide_mode_is_one_column_and_keeps_page_gutters(self) -> None:
        bodies = [
            body
            for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", self.css())
            if ".section-body.is-wide" in selectors
        ]
        self.assertTrue(bodies, "в сборке нет правил .section-body.is-wide")
        css = " ".join(bodies).replace(" ", "")
        self.assertIn(
            "grid-template-columns:minmax(0,1fr)",
            css,
            "панели остались в двух колонках с рейлом",
        )
        self.assertNotIn(
            "margin-inline:calc(-1*var(--page-gutter",
            css,
            "панели снова выходят за поля и обрезаются",
        )
        page_css = self.css().replace(" ", "")
        self.assertIn("--page-gutter:clamp", page_css, "мера поля не задана")
        self.assertIn(
            "padding-inline:var(--page-gutter)",
            page_css,
            "страница не держит отступы слева и справа",
        )


if __name__ == "__main__":
    unittest.main()
