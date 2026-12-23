"""Графы `/graph/` лежат на bento-карточках в собранном `docs/`.

Гейт читает HTML сборки, а не шаблон: карточка обязана прийти с сервера
вместе с легендой и индексом ссылок, а граф — остаться внутри своей плитки
(иначе fullscreen, зум и фильтры разъедутся с карточкой).
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
PAGES = ("graph/index.html", "en/graph/index.html")
BENTO = re.compile(r'<figure class="graph-bento">')
VG = re.compile(r'<div class="vg" data-vg="([^"]+)"')


@unittest.skipUnless(
    (DOCS / "graph" / "index.html").exists(),
    "нет собранного docs/ — сначала bun run build",
)
class GraphBento(unittest.TestCase):
    def html(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_every_graph_is_wrapped_in_a_bento_card(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                bentos = BENTO.findall(html)
                graphs = VG.findall(html)
                self.assertGreater(len(bentos), 3, "нет bento-карточек")
                self.assertEqual(
                    len(bentos),
                    len(graphs),
                    "число карточек не совпадает с числом графов",
                )
                for marker in (
                    'class="graph-bento-tile graph-bento-head"',
                    'class="graph-bento-tile graph-bento-canvas"',
                    'class="graph-bento-tile graph-bento-legend"',
                    'class="graph-bento-legend-list"',
                    "graph-bento-source",
                    '<figcaption class="visually-hidden">',
                ):
                    self.assertIn(marker, html, f"{relative}: нет {marker}")

    def test_graph_and_legend_are_in_their_own_tiles(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                marks = [match.start() for match in BENTO.finditer(html)] + [len(html)]
                cards = [html[marks[i] : marks[i + 1]] for i in range(len(marks) - 1)]
                for graph_id in ("market", "companies", "cities", "vacancies"):
                    with self.subTest(graph=graph_id):
                        card = next(
                            (c for c in cards if f'data-vg="{graph_id}"' in c), ""
                        )
                        self.assertTrue(
                            card, f"{relative}: нет карточки для {graph_id}"
                        )
                        head = card.find('class="graph-bento-tile graph-bento-head"')
                        canvas = card.find(
                            'class="graph-bento-tile graph-bento-canvas"'
                        )
                        graph = card.find(f'<div class="vg" data-vg="{graph_id}"')
                        legend = card.find(
                            'class="graph-bento-tile graph-bento-legend"'
                        )
                        self.assertGreater(head, -1, "нет плитки шапки")
                        self.assertLess(head, canvas, "шапка не над графом")
                        self.assertGreater(graph, canvas, "граф ушёл из плитки")
                        self.assertLess(
                            graph, legend, "граф и легенда разошлись порядком"
                        )
                        tile = card[legend:]
                        self.assertIn('class="graph-bento-label"', tile)
                        self.assertIn(
                            'style="background:', tile, "в легенде нет цветных точек"
                        )
                        self.assertRegex(tile, r"<b>\d+</b>", "в легенде нет чисел")

    def test_legend_is_a_horizontal_strip_below_the_graph(self) -> None:
        css = "\n".join(
            path.read_text(encoding="utf-8") for path in (DOCS / "_astro").glob("*.css")
        )
        rules = {
            selectors: body
            for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css)
        }
        bento = next(
            (body for selectors, body in rules.items() if ".graph-bento" in selectors),
            "",
        )
        legend = next(
            (
                body
                for selectors, body in rules.items()
                if ".graph-bento-legend-list" in selectors
            ),
            "",
        )
        self.assertIn(
            'grid-template-areas:"head""canvas""legend"',
            bento.replace(" ", "").replace("\n", ""),
            "легенда не под графом",
        )
        self.assertIn("display:flex", legend, "легенда не горизонтальная")

    def test_bento_card_is_centered_with_max_width(self) -> None:
        css = "\n".join(
            path.read_text(encoding="utf-8") for path in (DOCS / "_astro").glob("*.css")
        )
        body = next(
            (
                body
                for selectors, body in re.findall(r"([^{}]+)\{([^{}]*)\}", css)
                if ".graph-bento" in selectors
            ),
            "",
        )
        flat = body.replace(" ", "").replace("\n", "")
        self.assertIn("max-width:980px", flat, "нет потолка ширины")
        self.assertIn("margin:0auto", flat, "карточка не центрирована")
        self.assertNotIn("margin:0;", flat, "шorthand перебивает центрирование")

    def test_vacancy_titles_toggle_exists_only_on_the_jobs_graph(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.html(relative)
                self.assertIn('data-vg-action="titles"', html, "нет кнопки «Названия»")
                self.assertIn("vg-leaf-title", html, "у точек нет подписей названий")
                marks = [match.start() for match in BENTO.finditer(html)] + [len(html)]
                cards = [html[marks[i] : marks[i + 1]] for i in range(len(marks) - 1)]
                for card in cards:
                    if 'data-vg="vacancies"' in card:
                        self.assertIn(
                            'data-vg-action="titles"',
                            card,
                            "на графе вакансий нет кнопки",
                        )
                    else:
                        self.assertNotIn(
                            'data-vg-action="titles"', card, "кнопка на чужом графе"
                        )


if __name__ == "__main__":
    unittest.main()
