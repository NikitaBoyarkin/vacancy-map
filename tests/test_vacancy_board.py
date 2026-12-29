"""`/vacancy/` — доска вакансий и три раздела-вкладки, собранные из снимка.

Гейт читает собранный `docs/vacancy/index.html`, а не шаблон: шаблон может быть
верным, а разметка — потерять панель, карточку или колонку. `section-tabs.ts`
при расхождении числа вкладок и панелей **молча выходит**, поэтому связка
«вкладка ↔ панель» проверяется по выводу сборки.

Числа карточек не вписаны в тест: ожидания считаются из
`public/assets/vacancies.json` — того же файла, что читает карта. Так гейт не
устаревает вместе со снимком.

Запуск: python3 -m unittest discover tests (нужен собранный docs/)
"""

import json
import re
import unittest
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
PAGE = DOCS / "vacancy" / "index.html"
SNAPSHOT = ROOT / "public" / "assets" / "vacancies.json"
EXTERNAL = ROOT / "public" / "assets" / "external.json"

TAB = re.compile(r'<a class="section-tab" href="#([^"]+)" data-tab="([^"]+)">')
PANEL = re.compile(r'<div class="section-panel" id="([^"]+)" data-tab-panel="([^"]+)">')
CARD = '<a class="vacancy-card"'
COLUMN = re.compile(r'<section class="board-col" data-key="([^"]+)">')
VACANCY_HREF = re.compile(r'href="[^"]*?/vacancy/(\d+)/"')

FRESH_DAYS = 3
# Обязательные первые разделы. Дальше вкладки добавляются по наличию данных
# (архив, второй источник), поэтому список читается из страницы, а не пишется
# здесь: гейт проверяет связку «вкладка ↔ панель», а не число разделов.
REQUIRED_TABS = ["board", "fresh", "no-salary"]


@unittest.skipUnless(PAGE.exists(), "нет собранного docs/ — сначала bun run build")
class VacancyBoardTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = PAGE.read_text(encoding="utf-8")
        payload = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
        cls.rows = payload["vacancies"]
        cls.role_list = payload["roles"]
        cls.external = (
            json.loads(EXTERNAL.read_text(encoding="utf-8"))["items"]
            if EXTERNAL.exists()
            else []
        )
        cls.generated = date.fromisoformat(payload["generated"])
        cls.tabs = [key for _, key in TAB.findall(cls.html)]

        # Панели идут в HTML подряд, поэтому срезы берутся по их маркерам.
        marks = [match.start() for match in PANEL.finditer(cls.html)]
        cls.slices = {}
        if len(marks) == len(cls.tabs):
            bounds = marks + [cls.html.find("</main>")]
            for index, key in enumerate(cls.tabs):
                cls.slices[key] = cls.html[bounds[index] : bounds[index + 1]]

    def test_tabs_and_panels_pair_up(self):
        panels = [key for panel_id, key in PANEL.findall(self.html)]
        self.assertEqual(
            self.tabs[: len(REQUIRED_TABS)], REQUIRED_TABS, "первые разделы разошлись"
        )
        self.assertEqual(self.tabs, panels, "панели разделов разошлись с вкладками")

    def test_default_panel_is_the_board(self):
        self.assertEqual("board", PANEL.findall(self.html)[0][1])

    def test_main_board_offers_grouping_by_company(self):
        panel = self.slices.get("board", "")
        select = re.search(r'<select id="vacancy-group">(.*?)</select>', panel, re.S)
        self.assertIsNotNone(select, "нет select группировки основной доски")
        self.assertIn(
            '<option value="company"', select.group(1), "нет группировки по компании"
        )

    def test_employer_links_lead_to_company_pages(self):
        """Карта компаний для вкладок группировки «По компании».

        Клиентский скрипт берёт её из JSON-блока: работодатель с собранной
        страницей получает вкладку-ссылку, остальные — кнопку переключения.
        """
        for page, prefix in (
            (PAGE, "/vacancy-map/"),
            (DOCS / "en" / "vacancy" / "index.html", "/vacancy-map/en/"),
        ):
            raw = page.read_text(encoding="utf-8")
            block = re.search(
                r'<script[^>]*id="employer-links"[^>]*>(.*?)</script>', raw, re.S
            )
            self.assertIsNotNone(block, f"{page}: нет карты employer-links")
            links = json.loads(block.group(1))
            self.assertEqual(f"{prefix}company/ozon/", links.get("Ozon"))
            self.assertNotIn("Без компании", links)

    def test_board_tools_live_in_the_board_panel(self):
        """Инструменты — в правом верхнем углу панели, а не в рейле вкладок.

        К выравниванию по правому краю тест не придирается: он держит смысл — блок
        меняет только доску, лежит над ней и прячется вместе с её панелью.
        """
        panel = self.slices.get("board", "")
        self.assertIn(
            'data-tab-extra="board"', panel, "инструменты уехали из панели доски"
        )
        self.assertIn('class="board-head"', panel, "шапка доски исчезла")
        tools = panel.find('data-tab-extra="board"')
        board = panel.find('id="vacancy-board"')
        self.assertLess(tools, board, "инструменты должны быть над доской")
        sidebar = self.html[: self.html.find('data-tab-panel="board"')]
        self.assertNotIn(
            'data-tab-extra="board"', sidebar, "инструменты остались в левой колонке"
        )

    def test_board_holds_every_vacancy_of_the_snapshot(self):
        self.assertIn("board", self.slices, "нет панели доски")
        cards = self.slices["board"].count(CARD)
        self.assertEqual(
            len(self.rows) + len(self.external),
            cards,
            "на доске не все вакансии сайта: снимок hh и другие источники",
        )

    def test_columns_follow_the_default_grouping(self):
        """Дефолт — группировка по роли: одна колонка на роль, без пустых."""
        keys = COLUMN.findall(self.slices["board"])
        roles = {self.role_list[row[13]] for row in self.rows} | {
            item.get("role") for item in self.external if item.get("role")
        }
        self.assertEqual(len(roles), len(keys), f"колонки ролей: {keys}")
        for key in keys:
            self.assertTrue(key.startswith("role-"), f"колонка не по роли: {key}")

    def test_fresh_panel_matches_the_definition(self):
        """«Свежие» — опубликованы за три дня до снимка включительно."""
        expected = sum(
            1
            for row in self.rows
            if 0 <= (self.generated - date.fromisoformat(row[12])).days < FRESH_DAYS
        ) + sum(
            1
            for item in self.external
            if item.get("published")
            and 0
            <= (self.generated - date.fromisoformat(item["published"][:10])).days
            < FRESH_DAYS
        )
        self.assertEqual(expected, self.slices["fresh"].count(CARD), "срез «свежих»")
        self.assertGreater(expected, 0, "снимок без свежих вакансий — сверять нечего")

    def test_no_salary_panel_holds_only_vacancies_without_a_range(self):
        panel = self.slices["no-salary"]
        expected = sum(
            1 for row in self.rows if row[6] is None and row[7] is None
        ) + len(self.external)
        self.assertEqual(expected, panel.count(CARD), "срез «без вилки»")
        self.assertNotRegex(panel, r'data-from="\d', "в панели без вилки есть вилка")
        self.assertNotRegex(panel, r'data-to="\d', "в панели без вилки есть вилка")

    def test_every_card_leads_to_a_built_page(self):
        hrefs = {int(match) for match in VACANCY_HREF.findall(self.html)}
        self.assertTrue(hrefs, "на странице нет ссылок на вакансии")
        missing = [
            vacancy_id
            for vacancy_id in hrefs
            if not (DOCS / "vacancy" / str(vacancy_id) / "index.html").exists()
        ]
        self.assertEqual([], missing[:10], "карточки ведут на несобранные страницы")

    def test_cards_carry_the_fields_the_script_regroups_by(self):
        """Скрипт собирает `VacancyItem` из `data-*`: пропущенное поле — пустая группа."""
        start = self.html.index(CARD)
        card = self.html[start : self.html.index("</a>", start)]
        for field in (
            "data-role=",
            "data-experience=",
            "data-workplace=",
            "data-published=",
        ):
            with self.subTest(field=field):
                self.assertIn(field, card)

    def test_buttons_show_company_city_and_level_as_tags(self):
        """В кнопке вакансии — теги компании, города и уровня (опыта).

        Мета и источник скрыты в этом виде; теги обязаны быть в разметке,
        иначе кнопка останется без контекста объявления.
        """
        for tab in ("board", "fresh", "no-salary", "closed"):
            panel = self.slices.get(tab)
            if panel is None:
                continue
            with self.subTest(tab=tab):
                cards = panel.count(CARD)
                self.assertEqual(
                    cards,
                    panel.count('class="vacancy-tags"'),
                    f"{tab}: не у каждой кнопки есть теги",
                )
                first = panel[panel.index(CARD) :]
                card = first[: first.index("</a>")]
                minimum = 3
                self.assertGreaterEqual(
                    card.count('class="vacancy-tag"'),
                    minimum,
                    f"{tab}: у кнопки меньше {minimum} тегов",
                )


class BoardPanelsTest(unittest.TestCase):
    """Инструменты разрезов — в их панелях, оси — те, что у среза есть.

    Гейт читает собранный `docs/`: `section-tabs.ts` и скрипт доски молча
    выходят при расхождении разметки, поэтому «select есть в шаблоне» — не
    доказательство. Числа считаются из того же `vacancies.json`, что читает
    карта, — как в соседнем классе.
    """

    PAGES = {
        "ru": PAGE,
        "en": DOCS / "en" / "vacancy" / "index.html",
    }
    # Доска-разрез → (ключ панели, обязательна ли она на этом снимке).
    SLICES = {
        "fresh": ("fresh", True),
        "no-salary": ("no-salary", True),
        "closed": ("closed", False),
    }
    OPTION = re.compile(r'<option value="([^"]+)"')

    @staticmethod
    def _attr(tag: str, name: str) -> str:
        found = re.search(rf'\b{name}="([^"]*)"', tag)
        return found.group(1) if found else ""

    def panels(self, raw: str) -> dict[str, str]:
        marks = [match.start() for match in PANEL.finditer(raw)]
        keys = [key for _, key in PANEL.findall(raw)]
        bounds = marks + [raw.rfind("</main>")]
        return {key: raw[bounds[i] : bounds[i + 1]] for i, key in enumerate(keys)}

    def test_slice_tools_live_in_their_panel(self):
        for lang, path in self.PAGES.items():
            raw = path.read_text(encoding="utf-8")
            panels = self.panels(raw)
            for tab, required in self.SLICES.values():
                with self.subTest(lang=lang, tab=tab):
                    if required:
                        self.assertIn(tab, panels, f"{path}: нет панели «{tab}»")
                    if tab not in panels:
                        continue
                    panel = panels[tab]
                    self.assertIn(
                        f'data-tab-extra="{tab}"',
                        panel,
                        f"{path}: инструменты «{tab}» уехали из панели",
                    )
                    self.assertIn(
                        'class="board-head"', panel, f"{path}: нет шапки инструментов"
                    )
                    tools = panel.find(f'data-tab-extra="{tab}"')
                    board = panel.find(f'id="{tab}-board"')
                    self.assertGreater(board, -1, f"{path}: нет доски «{tab}»")
                    self.assertLess(tools, board, f"{path}: инструменты не над доской")
                    for marker in ("group", "sort", "filter", "count", "empty", "view"):
                        self.assertIn(
                            f'id="{tab}-{marker}"',
                            panel,
                            f"{path}: у разреза «{tab}» нет органа {marker}",
                        )
                    # Доска разреза знает своё имя: по нему скрипт находит узлы
                    # и параметры адреса (?fresh-g=…).
                    tag = re.search(rf'<[^>]*\bid="{tab}-board"[^>]*>', raw).group(0)
                    self.assertEqual(tab, self._attr(tag, "data-vacancy-board"))

    def test_axes_match_what_the_slice_holds(self):
        expected = {
            "fresh": {
                "groups": [
                    "role",
                    "company",
                    "experience",
                    "workplace",
                    "salary",
                    "age",
                ],
                "sorts": [
                    "published-desc",
                    "published-asc",
                    "salary-desc",
                    "salary-asc",
                    "title",
                    "company",
                ],
            },
            # Сама вкладка — отсутствие вилки: денежные оси здесь ничего не
            # группируют и не сортируют.
            "no-salary": {
                "groups": ["role", "company", "experience", "workplace", "age"],
                "sorts": ["published-desc", "published-asc", "title", "company"],
            },
            # У архива нет свежести: все записи старше недели.
            "closed": {
                "groups": ["role", "company", "experience", "workplace", "salary"],
                "sorts": [
                    "published-desc",
                    "published-asc",
                    "salary-desc",
                    "salary-asc",
                    "title",
                    "company",
                ],
            },
        }
        for lang, path in self.PAGES.items():
            raw = path.read_text(encoding="utf-8")
            panels = self.panels(raw)
            for tab, axes in expected.items():
                if tab not in panels:
                    continue
                with self.subTest(lang=lang, tab=tab):
                    for organ, values in axes.items():
                        # Ключ axes — набор осей, id органа — единственное число.
                        select_id = {"groups": "group", "sorts": "sort"}[organ]
                        select = re.search(
                            rf'<select id="{tab}-{select_id}">(.*?)</select>',
                            panels[tab],
                            re.S,
                        )
                        self.assertIsNotNone(
                            select, f"{path}: нет select «{tab}-{select_id}»"
                        )
                        self.assertEqual(
                            values,
                            self.OPTION.findall(select.group(1)),
                            f"{path}: оси «{tab}-{select_id}» разошлись с данными среза",
                        )

    def test_source_cards_are_on_the_shared_board(self):
        """Другие источники — не отдельная полка, а карточки общей доски:
        тег источника виден, ссылка ведёт на страницу источника, поля для
        группировки и поиска приехали с сервера."""
        for lang, path in self.PAGES.items():
            raw = path.read_text(encoding="utf-8")
            panels = self.panels(raw)
            board = panels.get("board", "")
            self.assertNotIn(
                "external", panels, f"{path}: вкладка «Другие источники» вернулась"
            )
            self.assertIn(
                'data-source="hh.ru"', board, f"{path}: у карточек hh нет источника"
            )
            foreign = re.search(
                r'<a class="vacancy-card"[^>]*data-source="(?!hh\.ru)[^"]+"', board
            )
            self.assertIsNotNone(
                foreign, f"{path}: на доске нет карточек других источников"
            )
            tag = foreign.group(0)
            block = board[foreign.start() : board.find("</a>", foreign.start())]
            self.assertIn(
                "vacancy/source/", block, f"{path}: карточка источника ведёт не туда"
            )
            for marker in (
                'data-source="',
                'data-workplace="',
                'data-company="',
                'data-role="',
            ):
                with self.subTest(lang=lang, field=marker):
                    self.assertIn(marker, tag)

    def test_closed_cards_keep_the_raw_snapshot_fields(self):
        """У «Закрытых» доска считает по сырым полям: подписи — в тексте
        карточки, а группировка «По роли» читает `data-role`, не подпись."""
        for lang, path in self.PAGES.items():
            raw = path.read_text(encoding="utf-8")
            panels = self.panels(raw)
            if "closed" not in panels:
                continue
            panel = panels["closed"]
            start = panel.find('<a class="vacancy-card"')
            self.assertGreater(start, -1, f"{path}: нет карточек архива")
            card = panel[start : panel.find("</a>", start)]
            for marker in (
                'data-role="',
                'data-experience="',
                'data-workplace="',
                'data-published="',
            ):
                with self.subTest(lang=lang, field=marker):
                    self.assertIn(marker, card)
            self.assertRegex(
                card, r'data-published="\d{4}-', "у архива нет даты публикации"
            )


class VacancyViewSwitchTest(unittest.TestCase):
    """Переключатель вида — три кнопки над каждой доской, дефолт — серверный вид.

    Гейт читает собранные страницы: `section-tabs.ts` и скрипт доски молча
    выходят при расхождении разметки, поэтому «кнопка есть в шаблоне» — не
    доказательство. По порядку и `aria-pressed` видно, что без JS читатель
    получит тот же вид, который отрисовал сервер. Доска и её инструменты
    живут в одной панели, поэтому границы панели — и есть границы доски.
    """

    PAGES = {
        "ru": PAGE,
        "en": DOCS / "en" / "vacancy" / "index.html",
    }
    # Панель → доска: у «Доски» ключ панели `board`, у разрезов имя совпадает.
    BOARDS = {
        "board": "vacancy",
        "fresh": "fresh",
        "no-salary": "no-salary",
        "closed": "closed",
    }
    VIEW_BUTTON = re.compile(r'<button\b[^>]*class="view-btn"[^>]*>([^<]*)</button>')

    @staticmethod
    def _attr(tag: str, name: str) -> str:
        found = re.search(rf'\b{name}="([^"]*)"', tag)
        return found.group(1) if found else ""

    def panels(self, raw: str) -> dict[str, str]:
        marks = [match.start() for match in PANEL.finditer(raw)]
        keys = [key for _, key in PANEL.findall(raw)]
        bounds = marks + [raw.rfind("</main>")]
        return {key: raw[bounds[i] : bounds[i + 1]] for i, key in enumerate(keys)}

    def test_buttons_are_in_reading_order_and_buttons_is_pressed(self):
        expected = {
            "ru": [("table", "Таблица"), ("buttons", "Кнопки"), ("list", "Список")],
            "en": [("table", "Table"), ("buttons", "Buttons"), ("list", "List")],
        }
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                self.assertTrue(path.exists(), f"нет собранной страницы {path}")
                raw = path.read_text(encoding="utf-8")
                panels = self.panels(raw)
                for tab, board in self.BOARDS.items():
                    if tab not in panels:
                        if tab in ("fresh", "no-salary"):
                            self.fail(f"{path}: нет обязательной панели «{tab}»")
                        continue
                    with self.subTest(lang=lang, board=board):
                        panel = panels[tab]
                        matches = list(self.VIEW_BUTTON.finditer(panel))
                        actual = [
                            (
                                self._attr(match.group(0), "data-view"),
                                match.group(1).strip(),
                            )
                            for match in matches
                        ]
                        self.assertEqual(
                            expected[lang],
                            actual,
                            f"{path}: кнопки вида «{board}» разошлись",
                        )
                        pressed = [
                            self._attr(match.group(0), "data-view")
                            for match in matches
                            if self._attr(match.group(0), "aria-pressed") == "true"
                        ]
                        self.assertEqual(
                            ["buttons"],
                            pressed,
                            f"{path}: у «{board}» активен не серверный вид",
                        )
                        tag = re.search(rf'<[^>]*\bid="{board}-board"[^>]*>', raw)
                        self.assertIsNotNone(tag, f"{path}: нет тега доски «{board}»")
                        self.assertEqual(
                            "buttons", self._attr(tag.group(0), "data-view")
                        )

    def test_each_board_group_is_labelled(self):
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                raw = path.read_text(encoding="utf-8")
                panels = self.panels(raw)
                for tab, board in self.BOARDS.items():
                    if tab not in panels:
                        continue
                    with self.subTest(board=board):
                        self.assertIn(f'id="{board}-view"', raw)
                        self.assertIn(f'id="{board}-view-label"', raw)
                        self.assertIn(f'aria-labelledby="{board}-view-label"', raw)


if __name__ == "__main__":
    unittest.main()
