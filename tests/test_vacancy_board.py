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
        self.assertEqual(len(self.rows), cards, "на доске не все вакансии снимка")

    def test_columns_follow_the_default_grouping(self):
        """Дефолт — группировка по роли: одна колонка на роль, без пустых."""
        keys = COLUMN.findall(self.slices["board"])
        roles = {row[13] for row in self.rows}
        self.assertEqual(len(roles), len(keys), f"колонки ролей: {keys}")
        for key in keys:
            self.assertTrue(key.startswith("role-"), f"колонка не по роли: {key}")

    def test_fresh_panel_matches_the_definition(self):
        """«Свежие» — опубликованы за три дня до снимка включительно."""
        expected = sum(
            1
            for row in self.rows
            if 0 <= (self.generated - date.fromisoformat(row[12])).days < FRESH_DAYS
        )
        self.assertEqual(expected, self.slices["fresh"].count(CARD), "срез «свежих»")
        self.assertGreater(expected, 0, "снимок без свежих вакансий — сверять нечего")

    def test_no_salary_panel_holds_only_vacancies_without_a_range(self):
        panel = self.slices["no-salary"]
        expected = sum(1 for row in self.rows if row[6] is None and row[7] is None)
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


class VacancyViewSwitchTest(unittest.TestCase):
    """Переключатель вида — три кнопки над доской, дефолт — серверный вид.

    Гейт читает собранные страницы: `section-tabs.ts` и скрипт доски молча
    выходят при расхождении разметки, поэтому «кнопка есть в шаблоне» — не
    доказательство. По порядку и `aria-pressed` видно, что без JS читатель
    получит тот же вид, который отрисовал сервер.
    """

    PAGES = {
        "ru": PAGE,
        "en": DOCS / "en" / "vacancy" / "index.html",
    }
    VIEW_BUTTON = re.compile(r'<button\b[^>]*class="view-btn"[^>]*>([^<]*)</button>')
    BOARD_TAG = re.compile(r'<[^>]*\bid="vacancy-board"[^>]*>')

    @staticmethod
    def _attr(tag: str, name: str) -> str:
        found = re.search(rf'\b{name}="([^"]*)"', tag)
        return found.group(1) if found else ""

    def test_buttons_are_in_reading_order_and_cards_is_pressed(self):
        expected = {
            "ru": [("table", "Таблица"), ("cards", "Карточки"), ("list", "Список")],
            "en": [("table", "Table"), ("cards", "Cards"), ("list", "List")],
        }
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                self.assertTrue(path.exists(), f"нет собранной страницы {path}")
                raw = path.read_text(encoding="utf-8")
                matches = list(self.VIEW_BUTTON.finditer(raw))
                actual = [
                    (self._attr(match.group(0), "data-view"), match.group(1).strip())
                    for match in matches
                ]
                self.assertEqual(expected[lang], actual, "кнопки вида разошлись")
                pressed = [
                    self._attr(match.group(0), "data-view")
                    for match in matches
                    if self._attr(match.group(0), "aria-pressed") == "true"
                ]
                self.assertEqual(["cards"], pressed, "активен не серверный вид")
                boards = self.BOARD_TAG.findall(raw)
                self.assertEqual(1, len(boards), "доска без атрибута вида")
                self.assertEqual("cards", self._attr(boards[0], "data-view"))

    def test_group_is_labelled(self):
        for lang, path in self.PAGES.items():
            with self.subTest(lang=lang):
                raw = path.read_text(encoding="utf-8")
                self.assertIn('id="vacancy-view"', raw)
                self.assertIn('id="vacancy-view-label"', raw)
                self.assertIn('aria-labelledby="vacancy-view-label"', raw)


if __name__ == "__main__":
    unittest.main()
