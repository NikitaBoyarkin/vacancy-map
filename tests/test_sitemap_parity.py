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

# Снимок, по которому собран сайт. `id` — нулевой элемент записи.
VACANCIES = ROOT / "public" / "assets" / "vacancies.json"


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


class RobotsTest(unittest.TestCase):
    """`robots.txt` — единственный файл, который объясняет краулеру, где sitemap.

    Проверка пост-сборочная и по содержимому: `Disallow: /` или потерянная
    `Sitemap:`-строка делают 1634 страницы невидимыми, а сборка при этом
    зелёная. Помни: файл лежит на `/vacancy-map/`, а `robots.txt` читается
    только с корня origin (`nikitaboyarkin.github.io`) — эта строка нужна и
    там, но этот репозиторий тем путём не владеет.
    """

    def test_robots_allows_crawl_and_names_sitemap(self):
        path = DOCS / "robots.txt"
        self.assertTrue(path.exists(), "docs/robots.txt нет — прогоните bun run build")
        text = path.read_text(encoding="utf-8")
        self.assertIn("User-agent: *", text, "robots.txt без правила для всех")
        self.assertIn("Allow: /", text, "robots.txt запрещает обход сайта")
        self.assertNotIn("Disallow: /", text, "robots.txt закрывает весь сайт")
        self.assertRegex(
            text,
            r"Sitemap: https?://\S+/vacancy-map/sitemap\.xml",
            "robots.txt не указывает на sitemap",
        )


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

    def test_sitemap_vacancy_ids_match_snapshot(self):
        """Сироты не проходят: id в sitemap == id в `vacancies.json`.

        Это второй, независимый от `getStaticPaths` источник — файл, который
        читает карта. Заметка может остаться в коллекции после смены снимка:
        сверка двух списков ловит такую вакансию, даже если её страница
        собралась и попала в sitemap.
        """
        if not SITEMAP.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")

        import json

        snapshot_ids = {
            str(item[0])
            for item in json.loads(VACANCIES.read_text(encoding="utf-8"))["vacancies"]
        }
        declared_ids = {
            path.removeprefix("/vacancy/").strip("/")
            for path in sitemap_paths()
            if re.fullmatch(r"/vacancy/[^/]+/", path)
        }

        self.assertEqual(
            snapshot_ids - declared_ids,
            set(),
            "в снимке есть вакансии, которых нет в sitemap",
        )
        # Пустое множество с обеих сторон прошло бы равенство молча.
        self.assertTrue(snapshot_ids, "vacancies.json без id — сверять нечего")
        self.assertTrue(declared_ids, "sitemap без /vacancy/ — сверять нечего")
        self.assertEqual(
            declared_ids - snapshot_ids,
            set(),
            "в sitemap есть вакансии, которых нет в снимке (сироты)",
        )


if __name__ == "__main__":
    unittest.main()
