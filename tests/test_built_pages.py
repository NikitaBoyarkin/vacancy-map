"""Собранные страницы несут свою schema.org-разметку, а не дефолтный `Dataset`.

`tests/test_schema.py` проверяет исходники: что страница вызывает нужный
билдер. Этого мало — если `Base.astro` перестанет печатать переданный блок,
все его тесты останутся зелёными, а сайт будет отдавать поисковику «набор
данных» вместо вакансии. Здесь проверяется результат сборки, то есть то, что
реально уходит в индекс.

Тест читает закоммиченный `docs/`, как `test_sitemap_parity.py`.
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


def jsonld_blocks(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    blocks = re.findall(
        r'<script type="application/ld\+json">(.*?)</script>', text, re.S
    )
    return [json.loads(block) for block in blocks]


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltJsonLd(unittest.TestCase):
    def first_vacancy(self) -> Path:
        return next((DOCS / "vacancy").glob("*/index.html"))

    def test_vacancy_ships_job_posting(self) -> None:
        types = [block.get("@type") for block in jsonld_blocks(self.first_vacancy())]
        self.assertIn("JobPosting", types, "страница вакансии без JobPosting")

    def test_map_ships_dataset(self) -> None:
        types = [block.get("@type") for block in jsonld_blocks(DOCS / "index.html")]
        self.assertIn("Dataset", types, "карта перестала объявлять набор данных")

    def test_404_is_webpage_not_dataset(self) -> None:
        types = [block.get("@type") for block in jsonld_blocks(DOCS / "404.html")]
        self.assertIn("WebPage", types, "404 без WebPage")
        self.assertNotIn("Dataset", types, "404 объявляет себя набором данных")


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltEdaSkills(unittest.TestCase):
    """`/eda/` показывает навыки ровно тогда, когда они посчитаны.

    README и ссылка с карты обещают раздел навыков. Обещание держится не
    текстом, а данными: нет кэша навыков — нет ни вкладки, ни таблицы.
    """

    def setUp(self) -> None:
        self.eda = json.loads(
            (ROOT / "public" / "assets" / "eda.json").read_text(encoding="utf-8")
        )
        self.html = (DOCS / "eda" / "index.html").read_text(encoding="utf-8")

    def test_tab_matches_available_data(self) -> None:
        if self.eda["skills"]["available"]:
            self.assertIn('data-tab-panel="skills"', self.html, "нет панели навыков")
            self.assertIn("Навык × роль", self.html, "нет матрицы навыков")
            self.assertIn(
                str(self.eda["skills"]["withSkills"]),
                self.html,
                "нет числа заполненных карточек",
            )
        else:
            self.assertNotIn('data-tab-panel="skills"', self.html, "панель без данных")

    def test_matrix_cells_are_within_role(self) -> None:
        skills = self.eda["skills"]
        if not skills["available"]:
            self.skipTest("навыки в этом снимке не собраны")
        for row in skills["matrix"]:
            self.assertEqual(len(row["cells"]), len(skills["roles"]))
            for cell in row["cells"]:
                self.assertGreaterEqual(cell["share"], 0)
                self.assertLessEqual(cell["share"], 100)
                self.assertEqual(
                    cell["role"], skills["roles"][row["cells"].index(cell)]
                )


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltEdaDashboard(unittest.TestCase):
    """`/eda/` — дашборд, но HTML остаётся отчётом без JS.

    Два обещания проверяются по собранной странице: панели приходят уже
    собранными (не пустые контейнеры под скрипт), а панель фильтров спрятана —
    кнопка, которая без скрипта ничего не делает, не должна выглядеть рабочей.
    """

    def setUp(self) -> None:
        self.html = (DOCS / "eda" / "index.html").read_text(encoding="utf-8")

    def test_panels_are_rendered_on_the_server(self) -> None:
        for part in (
            "kpi",
            "salary",
            "coverage",
            "groups",
            "exp",
            "cuts",
            "format-role",
            "companies",
            "cities",
        ):
            self.assertIn(f'data-eda-part="{part}"', self.html, f"нет панели {part}")
        self.assertIn("<table", self.html)
        self.assertIn("Гистограмма вилок", self.html)

    def test_filter_panel_waits_for_javascript(self) -> None:
        self.assertRegex(
            self.html,
            r'<aside class="eda-filters"[^>]*data-eda-filters[^>]*hidden',
            "панель фильтров видна без скрипта",
        )


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltCompanyGraph(unittest.TestCase):
    """Мини-граф работодателя приходит собранным, а его точки — настоящие ссылки.

    Граф без скрипта обязан оставаться графом, а не пустым `<svg>` под клиентскую
    отрисовку: раскладка считается на сборке (`src/lib/company-graph.ts`). Вторая
    половина обещания — каждая точка ведёт на собранную страницу вакансии, а не в
    никуда: узел без адреса в этом проекте — ошибка, а не оформление.
    """

    DOT = re.compile(r'<a class="cg-node cg-node--vacancy" href="([^"]+)"')
    HUB = re.compile(r'<a class="cg-node cg-node--role" href="([^"]+)"')

    def pages(self) -> list[Path]:
        return sorted((DOCS / "company").glob("*/index.html"))

    def test_graph_is_rendered_on_the_server(self) -> None:
        pages = self.pages()
        self.assertGreater(
            len(pages), 10, "страниц работодателей меньше, чем ожидалось"
        )
        for page in pages:
            html = page.read_text(encoding="utf-8")
            self.assertIn('class="cg"', html, f"{page}: нет мини-графа")
            self.assertIn(
                'data-rendered="1"', html, f"{page}: граф не сообщил о рендере"
            )
            self.assertRegex(
                html, r'data-nodes="\d+"', f"{page}: граф без счётчика узлов"
            )

    def test_every_dot_and_hub_leads_to_a_built_page(self) -> None:
        for page in self.pages():
            html = page.read_text(encoding="utf-8")
            dots = self.DOT.findall(html)
            self.assertTrue(dots, f"{page}: в графе нет точек-вакансий")
            for href in dots:
                match = re.search(r"/vacancy/(\d+)/?$", href)
                self.assertIsNotNone(
                    match, f"{page}: точка не похожа на вакансию ({href})"
                )
                target = DOCS / "vacancy" / match.group(1) / "index.html"
                self.assertTrue(
                    target.exists(), f"{page}: точка ведёт в никуда ({href})"
                )
            for href in self.HUB.findall(html):
                match = re.search(r"/role/([^/]+)/?$", href)
                self.assertIsNotNone(match, f"{page}: хаб не похож на роль ({href})")
                target = DOCS / "role" / match.group(1) / "index.html"
                self.assertTrue(target.exists(), f"{page}: хаб ведёт в никуда ({href})")


if __name__ == "__main__":
    unittest.main()
