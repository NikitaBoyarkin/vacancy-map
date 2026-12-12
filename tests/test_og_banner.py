"""Гейт на баннере соцсетей «NBxHammer» (`public/og/nbxhammer.png`).

Зачем тест: это картинка, которую видно раньше сайта — она стоит в превью
каждой пересланной ссылки. Формат 1200x630 — не украшение, а требование
LinkedIn и Telegram (иначе карточка обрезается). Если файл пропадёт или
layout перестанет на него ссылаться, молча вернётся старый cover, и заметит
это только тот, кто перешлёт ссылку.

Палитру и «блочность» проверяет сам генератор (`scripts/og-nbxhammer.mjs`):
у него есть rsvg и magick на руках. Здесь — только то, что должно ломать
`bun test` без внешних бинарников.
"""

import re
import struct
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BANNER = ROOT / "public" / "og" / "nbxhammer.png"
BASE = ROOT / "src" / "layouts" / "Base.astro"

PNG_MAGIC = b"\x89PNG\r\n\x1a\n"


def png_size(path: Path) -> tuple[int, int]:
    """Ширина и высота из IHDR — первых 24 байт файла."""
    data = path.read_bytes()[:24]
    if data[:8] != PNG_MAGIC:
        raise AssertionError(f"{path} — не PNG")
    return struct.unpack(">II", data[16:24])


class SocialBanner(unittest.TestCase):
    def test_banner_is_the_social_card_size(self) -> None:
        self.assertTrue(
            BANNER.exists(), "нет public/og/nbxhammer.png — bun run og:banner"
        )
        self.assertEqual(png_size(BANNER), (1200, 630))

    def test_layout_defaults_to_the_banner(self) -> None:
        """Дефолт в Base.astro — то, что увидят все страницы без своей картинки."""
        source = BASE.read_text(encoding="utf-8")
        match = re.search(r'ogImage: ogImagePath = "([^"]+)"', source)
        self.assertIsNotNone(match, "в Base.astro пропал проп ogImage")
        path = match.group(1)
        self.assertEqual(path, "/og/nbxhammer.png")
        self.assertTrue(
            (ROOT / "public" / path.lstrip("/")).exists(),
            f"{path} не существует в public/ — превью будет пустым",
        )

    def test_generator_states_the_wordmark(self) -> None:
        """NBxHammer — то, ради чего баннер и рисовался; вордмарк не должен тихо отвалиться."""
        source = (ROOT / "scripts" / "og-nbxhammer.mjs").read_text(encoding="utf-8")
        self.assertIn("const TITLE = 'NBxHammer'", source)
        # Три части вордмарка: NB — x — Hammer, иначе коралловый «x» не нарисуется.
        for part in ("{ text: 'NB'", "{ text: 'x'", "{ text: 'Hammer'"):
            self.assertIn(part, source)


DOCS = ROOT / "docs"


@unittest.skipUnless((DOCS / "vacancy").exists(), "нет собранного docs/")
class BuiltSocialCards(unittest.TestCase):
    """Страница называет `og:image`, и файл по этому адресу существует.

    Карточки вакансий и второго источника рисует `src/pages/og/[...route].ts`
    по ключу `vacancy/<id>` / `source/<id>`. Ключ, разошедшийся с шаблоном,
    оставляет сайт с 404 в превью каждой ссылки — при зелёной сборке и полном
    sitemap.
    """

    def check(self, pages: list[Path]) -> None:
        self.assertTrue(pages, "нет собранных страниц для проверки")
        missing = []
        for page in pages:
            match = re.search(
                r'property="og:image" content="([^"]+)"',
                page.read_text(encoding="utf-8"),
            )
            self.assertIsNotNone(match, f"{page}: нет og:image")
            url = match.group(1)
            relative = url.split("/vacancy-map/")[-1]
            if not (DOCS / relative).is_file():
                missing.append(f"{page.parent.name}: {url}")
        self.assertEqual([], missing[:10], f"{len(missing)} карточек превью нет")

    def test_vacancy_cards_exist(self):
        self.check(sorted((DOCS / "vacancy").glob("*/index.html")))

    def test_source_cards_exist(self):
        pages = sorted((DOCS / "vacancy" / "source").glob("*/index.html"))
        if not pages:
            self.skipTest("второго источника в снимке нет")
        self.check(pages)


if __name__ == "__main__":
    unittest.main()
