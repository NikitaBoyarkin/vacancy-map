"""Островки Base UI на `/eda/` — проверяем собранную страницу, а не исходники.

Исходник может содержать `<EdaCombobox client:load>`, но сборка может не
вывести его в HTML: тест должен смотреть на то, что реально уходит на GitHub
Pages. Так же важно, что фолбэк без JS остался: фильтры — рабочий отчёт до
гидратации, и убрать нативные `<select>` было бы регрессом, а не упрощением.
"""

import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
PAGES = ("eda/index.html", "en/eda/index.html")


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class EdaBaseUiIslands(unittest.TestCase):
    def page(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_both_locales_ship_four_islands(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.page(relative)
                self.assertEqual(html.count("<astro-island"), 4)
                for name in ("EdaCaveats", "EdaCombobox", "EdaFilterPopover"):
                    self.assertRegex(
                        html,
                        rf'component-url="[^"]*{name}\.[^"/]+\.js"',
                        f"{relative}: островок {name} не попал в сборку",
                    )

    def test_native_controls_and_prose_survive_without_js(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                html = self.page(relative)
                for marker in (
                    "data-eda-city",
                    "data-eda-company",
                    "data-eda-role",
                    "data-eda-exp",
                    "data-eda-format",
                    'id="cuts"',
                ):
                    self.assertIn(marker, html, f"{relative}: нет фолбэка {marker}")

    def test_snapshot_lead_sits_after_the_method_link(self) -> None:
        for relative in PAGES:
            with self.subTest(page=relative):
                full = self.page(relative)
                # Meta-описание тоже начинается со «Снимок…»: смотрим только
                # тело страницы, иначе найдём лид в <head> раньше ссылки.
                html = full[full.index("<main") :]
                # Текст ссылки в разметке, а ключ словаря — нет: ищем саму
                # подпись на языке страницы.
                anchor = (
                    "Метод, геокодинг" if relative == PAGES[0] else "Method, geocoding"
                )
                lead = "Снимок" if relative == PAGES[0] else "Snapshot"
                self.assertGreater(
                    html.index(anchor), 0, f"{relative}: нет ссылки на метод"
                )
                self.assertGreater(
                    html.index(lead),
                    html.index(anchor),
                    f"{relative}: лид не после метода",
                )

    def test_caveat_text_is_in_the_built_page(self) -> None:
        ru = self.page(PAGES[0])
        en = self.page(PAGES[1])
        self.assertIn("Почему цифры с пометкой?", ru)
        self.assertIn("Как читать медиану", ru)
        self.assertIn("Why are some figures flagged?", en)
        self.assertIn("How to read the median", en)

    def test_isolation_root_is_in_built_css(self) -> None:
        css = "\n".join(
            path.read_text(encoding="utf-8") for path in (DOCS / "_astro").glob("*.css")
        )
        self.assertRegex(
            css,
            r"\.root\{isolation:isolate",
            "порталы Base UI потеряли изолированный корень",
        )


if __name__ == "__main__":
    unittest.main()
