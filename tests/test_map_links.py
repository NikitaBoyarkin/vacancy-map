"""Слой «Связи» на карте `/` в собранном `docs/` (ru + en).

Гейт читает сборку, а не шаблон: кнопка третьего слоя, легенда четырёх
причин и файл рёбер обязаны доехать до читателя вместе, иначе на сайте
окажется переключатель без легенды или линии без данных.
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
PAGES = ("index.html", "en/index.html")


@unittest.skipUnless(
    (DOCS / "index.html").exists(),
    "нет собранного docs/ — сначала bun run build",
)
class MapLinksLayer(unittest.TestCase):
    def html(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_three_layer_buttons_and_links_legend_on_both_languages(self) -> None:
        for relative, label in (("index.html", "Связи"), ("en/index.html", "Links")):
            with self.subTest(page=relative):
                html = self.html(relative)
                buttons = re.findall(
                    r'<button[^>]*data-layer="([^"]+)"[^>]*>([^<]*)</button>', html
                )
                self.assertEqual(
                    [name for name, _ in buttons], ["density", "salary", "links"]
                )
                self.assertEqual(buttons[2][1], label)
                self.assertIn('data-layer="links" aria-pressed="false"', html)
                self.assertIn(
                    'class="legend-block legend-block--links" data-for="links"', html
                )
                legend = html.split('data-for="links"', 1)[1].split("</div>", 1)[0]
                self.assertEqual(legend.count('class="legend-link"'), 5)
                self.assertEqual(legend.count('data-reason="'), 5)
                self.assertIn("legend-note", legend)
                self.assertIn("рядом" if relative == "index.html" else "nearby", legend)
                self.assertIn('aria-describedby="layer-note"', html)
                self.assertIn(
                    label, html.split('id="layer-note"', 1)[1].split("</p>", 1)[0]
                )

    def test_links_asset_matches_snapshot_and_is_unique(self) -> None:
        links_path = DOCS / "assets" / "related-links.json"
        vacancies_path = DOCS / "assets" / "vacancies.json"
        self.assertTrue(links_path.exists(), "нет docs/assets/related-links.json")
        links = json.loads(links_path.read_text(encoding="utf-8"))
        vacancies = json.loads(vacancies_path.read_text(encoding="utf-8"))
        ids = {row[0] for row in vacancies["vacancies"]}
        self.assertEqual(
            links["reasons"], ["company", "city-role", "role-experience", "role"]
        )
        self.assertEqual(links["nodes"], len(ids))
        self.assertGreater(len(links["edges"]), 100)

        pairs = set()
        degree: dict[int, int] = {}
        for edge in links["edges"]:
            self.assertEqual(len(edge), 3)
            a, b, reason_index = edge
            self.assertLess(a, b)
            self.assertGreaterEqual(reason_index, 0)
            self.assertLess(reason_index, len(links["reasons"]))
            self.assertIn(a, ids)
            self.assertIn(b, ids)
            self.assertNotIn((a, b), pairs)
            pairs.add((a, b))
            degree[a] = degree.get(a, 0) + 1
            degree[b] = degree.get(b, 0) + 1
        self.assertTrue(all(degree.get(vid, 0) >= 2 for vid in ids))

    def test_spatial_asset_matches_snapshot_and_distance_bounds(self) -> None:
        spatial_path = DOCS / "assets" / "spatial-links.json"
        vacancies_path = DOCS / "assets" / "vacancies.json"
        self.assertTrue(spatial_path.exists(), "нет docs/assets/spatial-links.json")
        spatial = json.loads(spatial_path.read_text(encoding="utf-8"))
        vacancies = json.loads(vacancies_path.read_text(encoding="utf-8"))
        ids = {row[0] for row in vacancies["vacancies"]}
        self.assertEqual(spatial["snapshot"], vacancies["generated"])
        self.assertEqual(spatial["nodes"], len(ids))
        self.assertEqual(spatial["radius_m"], 1500)
        self.assertGreater(len(spatial["edges"]), 100)
        pairs = set()
        for edge in spatial["edges"]:
            self.assertEqual(len(edge), 3)
            a, b, meters = edge
            self.assertLess(a, b)
            self.assertIn(a, ids)
            self.assertIn(b, ids)
            self.assertNotIn((a, b), pairs)
            pairs.add((a, b))
            self.assertGreaterEqual(meters, 20)
            self.assertLessEqual(meters, 1500)

    def test_client_bundle_wires_links_layer_to_asset(self) -> None:
        scripts = list((DOCS / "_astro").glob("*.js"))
        self.assertTrue(scripts, "нет собранных скриптов в docs/_astro/")
        joined = "\n".join(path.read_text(encoding="utf-8") for path in scripts)
        for marker in (
            "related-links.json",
            "spatial-links.json",
            "link-line",
            "layer-links",
            "aria.links",
            "links.distance.km",
            "data-hot",
            "data-dim",
            "`layer`",
        ):
            self.assertIn(marker, joined, f"в клиентской сборке нет {marker}")


if __name__ == "__main__":
    unittest.main()
