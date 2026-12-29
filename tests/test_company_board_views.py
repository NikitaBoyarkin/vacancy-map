"""Переключатель вида на доске `/company/` — как у доски `/vacancy/`.

Гейт читает собранные страницы, а не шаблон: кнопка в `.astro` ещё ничего не
значит, если разметка или `data-view` на доске разошлись с тем, что ждёт
клиентский скрипт. Три обещания:

1. над доской три кнопки в порядке «Таблица / Кнопки / Список» (EN — свои
   подписи), активна серверная `buttons`;
2. у `#company-board` стоит `data-view="buttons"` и `data-lang` страницы —
   скрипт читает язык и вид из разметки, а не угадывает;
3. перекрёстные ссылки из тела `/vacancy/` и `/company/` убраны: навигация
   между разделами живёт в шапке и меню, а не строкой под лидом.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"

VIEW_BUTTON = re.compile(r'<button\b[^>]*class="view-btn"[^>]*>([^<]*)</button>')


def attr(tag: str, name: str) -> str:
    found = re.search(rf'\b{name}="([^"]*)"', tag)
    return found.group(1) if found else ""


@unittest.skipUnless(
    (DOCS / "company").exists(), "нет собранного docs/ — сначала bun run build"
)
class CompanyBoardViewsTest(unittest.TestCase):
    PAGES = {
        "ru": DOCS / "company" / "index.html",
        "en": DOCS / "en" / "company" / "index.html",
    }

    def test_view_buttons_in_order_and_buttons_is_pressed(self) -> None:
        expected = {
            "ru": [("table", "Таблица"), ("buttons", "Кнопки"), ("list", "Список")],
            "en": [("table", "Table"), ("buttons", "Buttons"), ("list", "List")],
        }
        pressed_expected = {
            "ru": "Кнопки",
            "en": "Buttons",
        }
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                self.assertTrue(path.exists(), f"нет собранной страницы {path}")
                raw = path.read_text(encoding="utf-8")
                matches = list(VIEW_BUTTON.finditer(raw))
                actual = [
                    (attr(match.group(0), "data-view"), match.group(1).strip())
                    for match in matches
                ]
                self.assertEqual(
                    expected[lang], actual, f"{path}: кнопки вида разошлись"
                )
                pressed = [
                    match.group(1).strip()
                    for match in matches
                    if attr(match.group(0), "aria-pressed") == "true"
                ]
                self.assertEqual(
                    [pressed_expected[lang]],
                    pressed,
                    f"{path}: активен не серверный вид",
                )

    def test_view_switch_is_labelled_and_board_declares_its_view(self) -> None:
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                raw = path.read_text(encoding="utf-8")
                self.assertIn('id="company-view"', raw)
                self.assertIn('id="company-view-label"', raw)
                self.assertIn('aria-labelledby="company-view-label"', raw)
                tag = re.search(r'<[^>]*\bid="company-board"[^>]*>', raw)
                self.assertIsNotNone(tag, f"{path}: нет тега доски")
                self.assertEqual("buttons", attr(tag.group(0), "data-view"))
                self.assertEqual(lang, attr(tag.group(0), "data-lang"))

    def test_view_switch_sits_in_the_tools_before_the_board(self) -> None:
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                raw = path.read_text(encoding="utf-8")
                view = raw.find('id="company-view"')
                board = raw.find('id="company-board"')
                head = raw.find('class="section-head"')
                self.assertGreater(head, -1)
                self.assertGreater(view, head, f"{path}: вид не в шапке инструментов")
                self.assertLess(view, board, f"{path}: переключатель вида под доской")


@unittest.skipUnless(
    (DOCS / "vacancy").exists(), "нет собранного docs/ — сначала bun run build"
)
class NoBodyCrossLinksTest(unittest.TestCase):
    PAGES = {
        "ru": [DOCS / "vacancy" / "index.html", DOCS / "company" / "index.html"],
        "en": [
            DOCS / "en" / "vacancy" / "index.html",
            DOCS / "en" / "company" / "index.html",
        ],
    }

    def test_cross_links_are_removed_from_the_page_body(self) -> None:
        for lang, pages in self.PAGES.items():
            for path in pages:
                with self.subTest(lang=lang, page=path.relative_to(DOCS).as_posix()):
                    raw = path.read_text(encoding="utf-8")
                    self.assertNotIn('class="company-links"', raw)
                    self.assertNotIn("company-links", raw)


if __name__ == "__main__":
    unittest.main()
