"""R-карты снимка в GEO-панели `/eda/`: собраны, подключены, не разошлись со стендом.

Карты статичные (`design-plans/r-spatial-map/build_maps.R`), но их ассеты и
разметка — часть сайта: тест держит паритет `design-plans` ↔ `public` ↔ `docs`
и проверяет, что обе языковые страницы отдают картинки с alt-текстом и
подписями, а не пустой контейнер.
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
STAND = ROOT / "design-plans" / "r-spatial-map"
PUBLIC = ROOT / "public" / "assets" / "r-spatial-map"
PAGES = ("eda/index.html", "en/eda/index.html")

# имя на сайте -> имя файла в design-plans/r-spatial-map
MAPS = {
    "cities-equal-area": "01_cities_equal_area.png",
    "regions-hexmap": "02_regions_hexmap.png",
    "salary-vsup": "03_salary_vsup.png",
    "salary-hex-pixel": "04_salary_hex_pixel.png",
}


class EdaMapsAssets(unittest.TestCase):
    def test_public_pngs_match_stand_outputs(self) -> None:
        for name, source in MAPS.items():
            with self.subTest(map=name):
                public_png = PUBLIC / f"{name}.png"
                public_webp = PUBLIC / f"{name}.webp"
                self.assertTrue(public_png.exists(), f"нет {public_png}")
                self.assertTrue(public_webp.exists(), f"нет {public_webp}")
                self.assertEqual(
                    public_png.read_bytes(),
                    (STAND / source).read_bytes(),
                    f"{name}.png разошёлся с {source}: пересоберите build_maps.R",
                )

    def test_map_snapshot_is_recorded(self) -> None:
        text = (STAND / "checks.txt").read_text(encoding="utf-8")
        self.assertRegex(text, r"(?m)^snapshot generated: \d{4}-\d{2}-\d{2}$")


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class EdaMapsBuilt(unittest.TestCase):
    def page(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_built_pages_ship_four_map_figures(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.page(relative)
                self.assertIn('id="eda-maps"', html, "нет панели карт")
                self.assertEqual(html.count('class="eda-map"'), 4, "ожидались 4 фигуры")
                for name in MAPS:
                    self.assertIn(f"assets/r-spatial-map/{name}.webp", html)
                    self.assertIn(f"assets/r-spatial-map/{name}.png", html)
                self.assertGreaterEqual(html.count('loading="lazy"'), 4)
                self.assertRegex(
                    html,
                    r'<img[^>]+alt="[^"]{20,}"',
                    "у картинки нет содержательного alt-текста",
                )
                self.assertRegex(
                    html, r"<figcaption>.*?</figcaption>", "нет подписи к карте"
                )

    def test_captions_are_localized(self) -> None:
        ru = self.page(PAGES[0])
        en = self.page(PAGES[1])
        self.assertIn("Карта рынка в равновеликой проекции", ru)
        self.assertIn("Города: где ищут аналитиков", ru)
        self.assertIn("Market map in equal-area projection", en)
        self.assertIn("Cities: where analysts are hired", en)
        self.assertNotIn("Cities: where analysts are hired", ru)
        self.assertNotIn("Города: где ищут аналитиков", en)

    def test_assets_are_copied_to_built_site(self) -> None:
        for name in MAPS:
            for ext in ("png", "webp"):
                built = DOCS / "assets" / "r-spatial-map" / f"{name}.{ext}"
                self.assertTrue(built.exists(), f"нет {built}")
                self.assertEqual(
                    built.read_bytes(), (PUBLIC / f"{name}.{ext}").read_bytes()
                )

    def test_stale_map_warning_matches_snapshot(self) -> None:
        checks = (STAND / "checks.txt").read_text(encoding="utf-8")
        map_snapshot = re.search(
            r"(?m)^snapshot generated: (\d{4}-\d{2}-\d{2})$", checks
        ).group(1)
        page_snapshot = json.loads(
            (ROOT / "public" / "assets" / "vacancies.json").read_text(encoding="utf-8")
        )["generated"]
        ru = self.page(PAGES[0])
        stale_marker = 'class="eda-note eda-maps-stale"'
        if map_snapshot == page_snapshot:
            self.assertNotIn(
                stale_marker, ru, "карты свежие, а страница кричит об устаревании"
            )
        else:
            self.assertIn(stale_marker, ru, "карты старше снимка, а предупреждения нет")


if __name__ == "__main__":
    unittest.main()
