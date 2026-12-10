"""Разделы страницы работодателя — вкладки, и они действительно связаны с панелями.

`section-tabs.ts` сверяет число вкладок с числом панелей и при расхождении
**молча выходит**: страница остаётся рабочей, но навигация перестаёт
переключаться, и заметить это можно только руками в браузере. Поэтому гейт
читает собранный `docs/company/<slug>/index.html` (и `/en/`), а не шаблон:
шаблон может быть верным, а разметка — потерять панель.

Три обещания держатся здесь по собранному HTML:

1. вкладки и панели совпадают 1:1 и по порядку (та же проверка, что на
   `/vacancy/<id>/` в `test_vacancy_tabs.py`);
2. первая панель — «Вакансии»: это ответ, за которым открывают страницу
   работодателя, а `section-tabs.ts` по умолчанию открывает первую;
3. «Ориентир» появляется тогда и только тогда, когда панель Levels.fyi есть в
   данных; «Похожие» стоит всегда — у панели есть честное пустое состояние.

Запуск: python3 -m unittest discover tests (нужен собранный docs/)
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ROOTS = (ROOT / "docs" / "company", ROOT / "docs" / "en" / "company")

TAB = re.compile(r'<a class="section-tab" href="#([^"]+)" data-tab="([^"]+)">')
PANEL = re.compile(r'<div class="section-panel" id="([^"]+)" data-tab-panel="([^"]+)"')


def company_pages() -> list[Path]:
    pages: list[Path] = []
    for root in ROOTS:
        if root.exists():
            pages.extend(sorted(root.glob("*/index.html")))
    return pages


@unittest.skipUnless(ROOTS[0].exists(), "нет собранного docs/ — сначала bun run build")
class CompanyTabsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.pages = company_pages()
        if not cls.pages:
            raise unittest.SkipTest("в docs/company нет собранных страниц")

    def test_every_page_has_tabs(self) -> None:
        broken = []
        for page in self.pages:
            if "data-tabs" not in page.read_text(encoding="utf-8"):
                broken.append(str(page.parent.relative_to(ROOT)))
        self.assertEqual([], broken[:10], "страницы без вкладок разделов")

    def test_tabs_and_panels_pair_up(self) -> None:
        """Один `data-tab` = одна панель с тем же id, и порядок совпадает.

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
            label = page.parent.relative_to(ROOT)
            if len(tabs) != len(keys):
                broken.append(f"{label}: {len(tabs)} вкладок, {len(keys)} панелей")
            elif tabs != keys:
                broken.append(f"{label}: вкладки {tabs} ≠ панели {keys}")
            elif ids != keys:
                broken.append(f"{label}: id ≠ data-tab-panel в {ids}")
        self.assertEqual([], broken[:10], "вкладки и панели разошлись")

    def test_jobs_is_the_first_panel(self) -> None:
        """Без JS и при первом заходе читатель видит вакансии, а не бенчмарк."""
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            panels = [key for _, key in PANEL.findall(raw)]
            if not panels or panels[0] != "jobs":
                broken.append(
                    f"{page.parent.relative_to(ROOT)}: первая панель {panels[:1]}"
                )
        self.assertEqual([], broken[:10], "вакансии не первая панель")

    def test_benchmark_tab_matches_panel(self) -> None:
        """Вкладка «Ориентир» — обещание таблицы Levels.fyi, а не пустой панели."""
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            has_panel = 'data-tab-panel="bench"' in raw
            has_tab = 'data-tab="bench"' in raw
            if has_panel != has_tab:
                broken.append(
                    f"{page.parent.relative_to(ROOT)}: панель {has_panel}, вкладка {has_tab}"
                )
        self.assertEqual([], broken[:10], "вкладка ориентира расходится с панелью")

    def test_similar_panel_and_tab_always_exist(self) -> None:
        """«Похожие» — всегда: пустое состояние тоже ответ, а не пустая панель."""
        broken = []
        for page in self.pages:
            raw = page.read_text(encoding="utf-8")
            if 'data-tab="peers"' not in raw:
                broken.append(f"{page.parent.relative_to(ROOT)}: нет вкладки «Похожие»")
            if 'data-tab-panel="peers"' not in raw:
                broken.append(f"{page.parent.relative_to(ROOT)}: нет панели «Похожие»")
        self.assertEqual([], broken[:10], "раздел «Похожие» потерян")


if __name__ == "__main__":
    unittest.main()
