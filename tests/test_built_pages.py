"""Собранные страницы несут свою schema.org-разметку, а не дефолтный `Dataset`.

`tests/test_schema.py` проверяет исходники: что страница вызывает нужный
билдер. Этого мало — если `Base.astro` перестанет печатать переданный блок,
все его тесты останутся зелёными, а сайт будет отдавать поисковику «набор
данных» вместо вакансии. Здесь проверяется результат сборки, то есть то, что
реально уходит в индекс.

Тест читает закоммиченный `docs/`, как `test_sitemap_parity.py`.
"""

import hashlib
import html
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"


def source_stamp() -> str:
    """Тот же отпечаток, что пишет `buildStamp()` в `astro.config.mjs`."""
    files = [
        path.relative_to(ROOT).as_posix()
        for directory in ("src", "public")
        for path in (ROOT / directory).rglob("*")
        if path.is_file() and path.name != ".DS_Store"
    ]
    files.sort()
    digest = hashlib.sha256()
    for relative in files:
        digest.update(relative.encode("utf-8") + b"\0")
        digest.update((ROOT / relative).read_bytes())
    return f"{digest.hexdigest()}  {len(files)}"


def jsonld_blocks(path: Path) -> list[dict]:
    text = path.read_text(encoding="utf-8")
    blocks = re.findall(
        r'<script type="application/ld\+json">(.*?)</script>', text, re.S
    )
    return [json.loads(block) for block in blocks]


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltFromSources(unittest.TestCase):
    """`docs/` — то, что отдаёт GitHub Pages, и то, что читают тесты ниже.

    Поэтому опубликованный сайт обязан быть собран из текущих `src/` и
    `public/`. Сверка идёт по отпечатку, который пишет сама сборка: без неё
    правка исходников оставляла бы все проверки собранных страниц зелёными до
    первого `bun run build`, то есть врала бы ровно в тот момент, когда это
    важнее всего.
    """

    def test_docs_match_sources(self) -> None:
        stamp = DOCS / ".build-from"
        self.assertTrue(
            stamp.exists(),
            "docs/.build-from нет — соберите: bun run build (штамп пишет сборка)",
        )
        recorded = stamp.read_text(encoding="utf-8").strip()
        self.assertEqual(
            source_stamp(),
            recorded,
            "docs/ собран из других исходников, чем лежат в src/ и public/ — "
            "прогоните bun run build и закоммитьте docs/",
        )


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class BuiltJsonLd(unittest.TestCase):
    def first_vacancy(self) -> Path:
        return next((DOCS / "vacancy").glob("*/index.html"))

    def test_vacancy_ships_job_posting(self) -> None:
        types = [block.get("@type") for block in jsonld_blocks(self.first_vacancy())]
        self.assertIn("JobPosting", types, "страница вакансии без JobPosting")

    def test_vacancy_ships_job_posting_in_both_languages(self) -> None:
        """Одна вакансия — две страницы, и у каждой своя разметка.

        Проверка на `next(glob)` смотрела ровно одну страницу, поэтому
        английская могла уехать без `JobPosting`, а тест этого не видел.
        """
        russian = self.first_vacancy()
        vid = russian.parent.name
        english = DOCS / "en" / "vacancy" / vid / "index.html"
        self.assertTrue(english.exists(), f"нет английской страницы /en/vacancy/{vid}/")
        for page in (russian, english):
            types = [block.get("@type") for block in jsonld_blocks(page)]
            self.assertIn("JobPosting", types, f"{page}: без JobPosting")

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
                source = re.search(r"/vacancy/source/(\d+)/?$", href)
                market = re.search(r"/vacancy/(\d+)/?$", href)
                self.assertIsNotNone(
                    source or market, f"{page}: точка не похожа на вакансию ({href})"
                )
                if source:
                    target = (
                        DOCS / "vacancy" / "source" / source.group(1) / "index.html"
                    )
                else:
                    target = DOCS / "vacancy" / market.group(1) / "index.html"
                self.assertTrue(
                    target.exists(), f"{page}: точка ведёт в никуда ({href})"
                )
            for href in self.HUB.findall(html):
                match = re.search(r"/role/([^/]+)/?$", href)
                self.assertIsNotNone(match, f"{page}: хаб не похож на роль ({href})")
                target = DOCS / "role" / match.group(1) / "index.html"
                self.assertTrue(target.exists(), f"{page}: хаб ведёт в никуда ({href})")


@unittest.skipUnless((DOCS / "company").exists(), "нет собранного docs/")
class BuiltCompanyPicker(unittest.TestCase):
    """Выбор работодателя в начале `/company/` — навигация, а не картинка.

    Поле выбора бесполезно, если его опции ведут в никуда или если в нём нет
    компании, которая есть на доске: тогда сорок два пункта и сорок две
    карточки расходятся молча. Проверяются обе стороны — адрес каждой опции
    открывает собранную страницу, и пунктов ровно столько же, сколько карточек.
    """

    SELECT = re.compile(r'<select id="company-pick"[^>]*>(.*?)</select>', re.S)
    OPTION = re.compile(r'<option value="([^"]*)"[^>]*>(.*?)</option>', re.S)

    def pages(self) -> list[Path]:
        return [
            DOCS / "company" / "index.html",
            DOCS / "en" / "company" / "index.html",
        ]

    def options(self, page: Path) -> list[tuple[str, str]]:
        html = page.read_text(encoding="utf-8")
        match = self.SELECT.search(html)
        self.assertIsNotNone(match, f"{page}: нет поля выбора работодателя")
        return self.OPTION.findall(match.group(1))

    def test_every_option_opens_a_built_company_page(self) -> None:
        for page in self.pages():
            options = self.options(page)
            self.assertGreater(len(options), 10, f"{page}: пунктов выбора нет")
            self.assertEqual(
                options[0][0],
                "",
                f"{page}: первым пунктом стоит компания, а не заглушка",
            )
            for href, label in options[1:]:
                match = re.search(r"/company/([^/]+)/$", href)
                self.assertIsNotNone(match, f"{page}: пункт ведёт не туда ({href})")
                target = DOCS / "company" / match.group(1) / "index.html"
                self.assertTrue(target.exists(), f"{page}: {href} ведёт в никуда")
                self.assertIn("—", label, f"{page}: у пункта нет числа вакансий")

    def test_picker_precedes_the_board_and_covers_every_card(self) -> None:
        for page in self.pages():
            html = page.read_text(encoding="utf-8")
            picker = html.find('id="company-pick"')
            self.assertGreater(picker, -1, f"{page}: нет поля выбора")
            self.assertLess(
                picker,
                html.find('id="company-board"'),
                f"{page}: поле выбора стоит не в начале страницы",
            )
            self.assertEqual(
                len(self.options(page)),
                html.count('class="company-card"') + 1,
                f"{page}: из поля выбора пропала компания",
            )
            self.assertIn(
                'class="company-pick-note"',
                html,
                f"{page}: нет подсказки на случай отключённых скриптов",
            )

    def test_options_go_down_from_the_largest_employer(self) -> None:
        """Крупнейшие — первыми: выбор начинается с того, кто нанимает больше."""
        for page in self.pages():
            counts = [
                int(match.group(1))
                for _, label in self.options(page)[1:]
                if (match := re.search(r"—\s*(\d+)", label))
            ]
            self.assertGreater(len(counts), 10, f"{page}: у пунктов нет счётчика")
            self.assertEqual(
                counts,
                sorted(counts, reverse=True),
                f"{page}: пункты идут не по убыванию числа вакансий",
            )


@unittest.skipUnless((DOCS / "company").exists(), "нет собранного docs/")
class BuiltCompanyIndustry(unittest.TestCase):
    """Группировка по отрасли обязана доехать до собранной страницы.

    Отрасли нет в снимке: она живёт в кураторской карте `src/data/industries.ts`
    и доходит до доски атрибутом `data-industry`. Если карту обновили, а сборку
    нет — `docs/` молча показывает прошлую отрасль, поэтому здесь карта из
    исходника сверяется с карточками обеих языковых сборок.
    """

    GROUP_SELECT = re.compile(r'<select id="company-group"[^>]*>(.*?)</select>', re.S)
    OPTION = re.compile(r'<option value="([^"]*)"[^>]*>(.*?)</option>', re.S)
    CARD = re.compile(r'<a class="company-card"([^>]*)>', re.S)
    ATTR = re.compile(r'data-(company|industry)="([^"]*)"')

    def pages(self) -> list[tuple[Path, str]]:
        return [
            (DOCS / "company" / "index.html", "По отрасли"),
            (DOCS / "en" / "company" / "index.html", "By industry"),
        ]

    def curated(self) -> dict[str, str]:
        text = (ROOT / "src" / "data" / "industries.ts").read_text(encoding="utf-8")
        return dict(re.findall(r'^\s+"(.+)":\s+"([a-z]+)",?$', text, re.M))

    def cards(self, page: Path) -> dict[str, str]:
        out: dict[str, str] = {}
        for match in self.CARD.finditer(page.read_text(encoding="utf-8")):
            attrs = dict(self.ATTR.findall(match.group(1)))
            out[html.unescape(attrs.get("company", ""))] = attrs.get("industry", "")
        return out

    def test_group_select_offers_industry_on_both_languages(self) -> None:
        for page, label in self.pages():
            text = page.read_text(encoding="utf-8")
            match = self.GROUP_SELECT.search(text)
            self.assertIsNotNone(match, f"{page}: нет селекта группировки доски")
            options = {
                value: text.strip()
                for value, text in self.OPTION.findall(match.group(1))
            }
            self.assertEqual(
                options.get("industry"), label, f"{page}: нет опции «{label}»"
            )

    def test_every_card_carries_the_curated_industry(self) -> None:
        """Карточка получает отрасль из карты, а неизвестная компании — `other`.

        Набор компаний зависит от снимка и других источников, поэтому сверяется
        не точный список имён, а правило: известное имя — из карты, остальное —
        честное «Другое». Английская доска — те же карточки.
        """
        curated = self.curated()
        self.assertGreaterEqual(len(curated), 40, "кураторская карта усохла")
        for page, _ in self.pages():
            cards = self.cards(page)
            self.assertGreater(
                len(cards), 10, f"{page}: на доске слишком мало компаний"
            )
            for company, industry in cards.items():
                self.assertEqual(
                    industry,
                    curated.get(company, "other"),
                    f"{page}: у «{company}» отрасль не из кураторской карты",
                )
            self.assertIn("other", cards.values(), f"{page}: нет компании без отрасли")
            self.assertGreaterEqual(
                len(set(cards.values())), 6, f"{page}: отрасли схлопнулись в одну-две"
            )


@unittest.skipUnless((DOCS / "vacancy").exists(), "нет собранного docs/")
class BuiltVacancyTitles(unittest.TestCase):
    """`<title>` обязан различать вакансии, а не совпадать у десятков страниц.

    До компании в заголовке 201 из 729 страниц делили `<title>` с соседями
    («Аналитик данных — Москва» — 38 раз): для поиска это один документ под
    разными адресами. Проверка идёт на паре из данных, у которой роль и город
    совпадают, а работодатель — нет.
    """

    FRONT = re.compile(
        r'^title:\s*"(.*?)"\s*$|^company:\s*"(.*?)"\s*$|^city:\s*"(.*?)"\s*$|^id:\s*(\d+)\s*$',
        re.M,
    )

    def notes(self) -> dict[str, dict[str, str]]:
        rows = {}
        for path in (ROOT / "src" / "content" / "vacancies").glob("*.md"):
            head = path.read_text(encoding="utf-8").split("---", 2)
            if len(head) < 3:
                continue
            record = {}
            for match in self.FRONT.finditer(head[1]):
                for index, name in enumerate(("title", "company", "city", "id"), 1):
                    if match.group(index):
                        record[name] = match.group(index)
            if "id" in record:
                rows[record["id"]] = record
        return rows

    def title_of(self, vid: str) -> str:
        page = DOCS / "vacancy" / vid / "index.html"
        self.assertTrue(page.exists(), f"нет страницы /vacancy/{vid}/")
        match = re.search(r"<title>(.*?)</title>", page.read_text(encoding="utf-8"))
        self.assertIsNotNone(match, f"{vid}: нет <title>")
        return match.group(1)

    def test_same_role_and_city_have_different_titles(self):
        groups: dict[tuple[str, str], list[dict[str, str]]] = {}
        for row in self.notes().values():
            if row.get("title") and row.get("city"):
                groups.setdefault((row["title"], row["city"]), []).append(row)
        pairs = [
            group
            for group in groups.values()
            if len({row.get("company") or "" for row in group}) > 1
        ]
        self.assertTrue(
            pairs, "в снимке нет двух вакансий с одинаковой ролью и городом"
        )
        checked = 0
        for group in pairs[:10]:
            titles = {self.title_of(row["id"]) for row in group[:3]}
            self.assertEqual(
                len(titles),
                len(group[:3]),
                f"совпали <title> у разных работодателей: {sorted(titles)}",
            )
            checked += 1
        self.assertGreater(checked, 0)


@unittest.skipUnless((DOCS / "vacancy").exists(), "нет собранного docs/")
class BuiltContactLinks(unittest.TestCase):
    """`href` из контактов — абсолютный адрес, а не относительный путь.

    Почта лежала голым адресом (`hr@ivi.ru`), и ссылка вела на
    `/vacancy/<id>/hr@ivi.ru` — 404 на каждой карточке с почтой (73 ссылки).
    """

    def test_every_contact_link_has_a_scheme(self):
        bad = []
        for page in (DOCS / "vacancy").glob("*/index.html"):
            for href in re.findall(
                r'href="([^"]*@[^"]*)"', page.read_text(encoding="utf-8")
            ):
                if not href.startswith(("mailto:", "http://", "https://")):
                    bad.append(f"{page.parent.name}: {href}")
        self.assertEqual([], bad[:10], f"{len(bad)} контактов без схемы")


if __name__ == "__main__":
    unittest.main()
