"""Разделы страницы вакансии — вкладки, и они действительно связаны с панелями.

`section-tabs.ts` сверяет число вкладок с числом панелей и при расхождении
**молча выходит**: страница остаётся рабочей, но вкладки перестают
переключаться, и заметить это можно только руками в браузере. Поэтому гейт
читает собранный `docs/vacancy/<id>/index.html`, а не шаблон: шаблон может быть
верным, а разметка — потерять панель.

Второе, что держится здесь, — порядок. По умолчанию `section-tabs.ts`
открывает первую панель, а `test_description_is_not_executable` режет HTML от
якоря описания до `<section class="vacancy-contacts"`. Сдвинь контакты выше
описания — и вкладки откроются не там, а срез теста начнёт захватывать чужие
секции.

Запуск: python3 -m unittest discover tests (нужен собранный docs/)
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = ROOT / "docs" / "vacancy"

TAB = re.compile(r'<a class="section-tab" href="#([^"]+)" data-tab="([^"]+)">')
PANEL = re.compile(r'<div class="section-panel" id="([^"]+)" data-tab-panel="([^"]+)"')


@unittest.skipUnless(PAGES.exists(), "нет собранного docs/ — сначала bun run build")
class VacancyTabsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pages = sorted(PAGES.glob("*/index.html"))
        if not cls.pages:
            raise unittest.SkipTest("в docs/vacancy нет собранных страниц")

    def test_every_page_has_tabs(self):
        broken = []
        for page in self.pages:
            if "data-tabs" not in page.read_text(encoding="utf-8"):
                broken.append(page.parent.name)
        self.assertEqual([], broken[:10], "страницы без вкладок разделов")

    def test_tabs_and_panels_pair_up(self):
        """Один `data-tab` = одна панель с тем же id, и id самой панели тот же.

        `aria-controls` вкладки — это id панели, а скрипт ищет панель по
        `data-tab-panel`. Разойдись id и `data-tab-panel` — скринридер объявит
        связь, которой нет.
        """
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            tabs = [key for href, key in TAB.findall(raw)]
            panels = PANEL.findall(raw)
            ids = [panel_id for panel_id, key in panels]
            keys = [key for panel_id, key in panels]
            if len(tabs) != len(keys):
                broken.append(
                    f"{page.parent.name}: {len(tabs)} вкладок, {len(keys)} панелей"
                )
            elif tabs != keys:
                broken.append(f"{page.parent.name}: вкладки {tabs} ≠ панели {keys}")
            elif ids != keys:
                broken.append(f"{page.parent.name}: id ≠ data-tab-panel в {ids}")
        self.assertEqual([], broken[:10], "вкладки и панели разошлись")

    def test_description_is_the_first_panel(self):
        """Без JS и при первом заходе читатель видит описание, а не контакты."""
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            panels = [key for _, key in PANEL.findall(raw)]
            if not panels or panels[0] != "description":
                broken.append(f"{page.parent.name}: первая панель {panels[:1]}")
        self.assertEqual([], broken[:10], "описание не первая панель")

    def test_contacts_follow_the_description(self):
        """Срез `test_description_is_not_executable` — от якоря до контактов.

        Контакты выше описания сделали бы срез пустым (`end == -1`) и увезли
        бы в него конец документа вместе со скриптами.
        """
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            anchor = raw.find("data-description-id=")
            contacts = raw.find('<section class="vacancy-contacts"')
            if anchor < 0 or contacts < 0 or contacts < anchor:
                broken.append(page.parent.name)
        self.assertEqual([], broken[:10], "контакты не после описания")

    def test_related_tab_exists_only_with_neighbours(self):
        """Вкладка «Похожие» — обещание карточки, а не пустой панели.

        Соседей рисует bento-карточка с мини-графом (`RelatedGraph.astro`),
        а список ушёл внутрь неё плитками. Якорь проверки — тот же по смыслу:
        карточка и вкладка появляются вместе, иначе вкладка ведёт в пустоту.
        """
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            has_card = 'class="related-bento"' in raw
            has_tab = 'data-tab="related"' in raw
            if has_card != has_tab:
                broken.append(
                    f"{page.parent.name}: карточка {has_card}, вкладка {has_tab}"
                )
        self.assertEqual([], broken[:10], "вкладка «Похожие» расходится с карточкой")


if __name__ == "__main__":
    unittest.main()
