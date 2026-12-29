"""Кнопка «Отложить» на странице вакансии и «Сравнить отложенные» в шапке.

Гейт читает собранный `docs/`: кнопка и ссылка обязаны быть в HTML, а не
только в шаблоне, иначе без скрипта/после сборки пользователь их не увидит.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


@unittest.skipUnless(
    (DOCS / "vacancy").exists(), "нет собранного docs/ — сначала bun run build"
)
class SavedControlsTest(unittest.TestCase):
    def test_header_has_compare_link_on_every_page(self) -> None:
        pages = [
            (DOCS / "index.html", "/vacancy-map/?compare=1", "Сравнить отложенные"),
            (
                DOCS / "vacancy" / "index.html",
                "/vacancy-map/?compare=1",
                "Сравнить отложенные",
            ),
            (
                DOCS / "en" / "index.html",
                "/vacancy-map/en/?compare=1",
                "Compare saved jobs",
            ),
        ]
        for page, href, label in pages:
            with self.subTest(page=page.relative_to(DOCS).as_posix()):
                raw = page.read_text(encoding="utf-8")
                self.assertIn('id="site-compare"', raw)
                self.assertIn(f'href="{href}"', raw)
                self.assertIn(f'aria-label="{label}"', raw)
                self.assertIn("data-saved-count", raw)

    def test_vacancy_page_has_save_button(self) -> None:
        pages = sorted(
            (DOCS / "vacancy").glob("*/index.html"), key=lambda p: p.parent.name
        )
        pages = [p for p in pages if p.parent.name.isdigit()][:5]
        self.assertTrue(pages, "в docs/vacancy нет страниц вакансий")
        for page in pages:
            with self.subTest(vacancy=page.parent.name):
                raw = page.read_text(encoding="utf-8")
                button = re.search(r'<button[^>]*data-save-vacancy="(\d+)"[^>]*>', raw)
                self.assertIsNotNone(button, "нет кнопки «Отложить»")
                self.assertEqual(page.parent.name, button.group(1))
                self.assertIn(f'data-save-vacancy="{page.parent.name}"', raw)
                self.assertIn('aria-pressed="false"', raw)
                self.assertIn("Отложить", raw)
                self.assertIn("Отложено", raw)
                self.assertIn('id="i-bookmark"', raw)

    def test_english_vacancy_page_has_save_button(self) -> None:
        pages = sorted(
            (DOCS / "en" / "vacancy").glob("*/index.html"), key=lambda p: p.parent.name
        )
        pages = [p for p in pages if p.parent.name.isdigit()][:3]
        for page in pages:
            with self.subTest(vacancy=page.parent.name):
                raw = page.read_text(encoding="utf-8")
                self.assertIn("data-save-vacancy=", raw)
                self.assertIn('data-save-label="Save"', raw)
                self.assertIn('data-saved-label="Saved"', raw)
                self.assertIn(">Save</span>", raw)

    def test_snapshot_ids_asset_exists_and_lists_current_ids(self) -> None:
        """Маленький список id для сверки localStorage с текущим снимком."""
        import json

        path = DOCS / "assets" / "vacancy-ids.json"
        self.assertTrue(path.exists(), "нет docs/assets/vacancy-ids.json")
        payload = json.loads(path.read_text(encoding="utf-8"))
        self.assertTrue(payload.get("ids"), "список id пуст")
        self.assertIn(128907733, payload["ids"])
        vac = json.loads(
            (DOCS / "assets" / "vacancies.json").read_text(encoding="utf-8")
        )
        ext_path = DOCS / "assets" / "map-external.json"
        ext = (
            json.loads(ext_path.read_text(encoding="utf-8"))
            if ext_path.exists()
            else {"items": []}
        )
        expected = {row[0] for row in vac["vacancies"]} | {
            row[0] for row in ext["items"]
        }
        self.assertEqual(
            len(expected),
            len(payload["ids"]),
            "список id разошёлся с vacancies.json и map-external.json",
        )

    def test_map_handles_compare_query(self) -> None:
        raw = (DOCS / "index.html").read_text(encoding="utf-8")
        self.assertIn('id="compare"', raw)
        self.assertIn('id="compare-open"', raw)
        bundles = "\n".join(
            p.read_text(encoding="utf-8", errors="ignore")
            for p in (DOCS / "_astro").glob("MapPage*.js")
        )
        self.assertIn("compare", bundles)
        self.assertIn("showModal", bundles)


if __name__ == "__main__":
    unittest.main()
