"""Sitemap и собранные страницы обязаны совпадать как множества.

Sitemap строится своим endpoint'ом, страницы — `getStaticPaths`. Это две
независимые ветки кода: слаг в одной и в другой может разойтись, и тогда
карта сайта полна 404, а тесты молчат. Здесь это ловится числом, а не глазами.

Тест работает на выводе сборки. Нет `docs/sitemap.xml` — нечего проверять:
тест пропускается, а не падает (до сборки `docs/` может не быть вовсе).
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
SITEMAP = DOCS / "sitemap.xml"
BASE = "/vacancy-map"


def sitemap_paths() -> set[str]:
    xml = SITEMAP.read_text(encoding="utf-8")
    paths: set[str] = set()
    for loc in re.findall(r"<loc>([^<]+)</loc>", xml):
        idx = loc.find(BASE)
        path = loc[idx + len(BASE) :] if idx >= 0 else loc
        if not path.endswith("/"):
            path += "/"
        paths.add(path or "/")
    return paths


def built_paths() -> set[str]:
    paths: set[str] = set()
    # `404.html` не имеет `index.html` и в sitemap не входит — он и не попадает.
    for page in DOCS.rglob("index.html"):
        rel = page.parent.relative_to(DOCS).as_posix()
        paths.add("/" if rel == "." else f"/{rel}/")
    return paths


class SitemapParityTest(unittest.TestCase):
    def test_sitemap_matches_built_pages(self):
        if not SITEMAP.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")

        declared = sitemap_paths()
        built = built_paths()

        self.assertEqual(
            built - declared,
            set(),
            "страницы собраны, но не попали в sitemap",
        )
        self.assertEqual(
            declared - built,
            set(),
            "sitemap обещает страницы, которых сборка не создала",
        )


if __name__ == "__main__":
    unittest.main()
