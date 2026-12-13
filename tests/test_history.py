"""Архив и второй источник — не рынок, и это должно быть видно из данных.

Гейт держит три обещания страницы `/vacancy/`:

  - «Закрытые» — именно закрытые: ни один id архива не встречается в текущем
    снимке, иначе вкладка дублирует доску и врёт про закрытие;
  - даты съёмки упорядочены (`first_seen <= last_seen`) и указывают на
    существующие снимки, а не на выдуманные дни;
  - второй источник подписан своим адресом и источником, иначе карточка
    Авито выглядела бы как строка hh.

Запуск: python3 -m unittest discover tests (нужны собранные ассеты)
"""

import html
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
SNAPSHOTS = ROOT / "data" / "snapshots"


def load(name):
    path = ASSETS / name
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


class AssetsAreBuiltTest(unittest.TestCase):
    """Ассеты — часть репозитория, а не необязательный вход.

    Все проверки ниже в `setUp` пропускались, если файла нет: удалённый
    `history.json` или `external.json` превращал восемь обещаний страницы в
    зелёный skip. Отсутствие ассета — дефект сборки, и он должен называться.
    """

    def test_required_assets_exist(self):
        missing = [
            name
            for name in ("vacancies.json", "history.json", "external.json")
            if not (ASSETS / name).exists()
        ]
        self.assertEqual(
            [], missing, f"нет ассетов {missing} — прогоните python3 data/build_web.py"
        )


class HistoryAssetTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.market = load("vacancies.json")
        cls.history = load("history.json")

    def setUp(self):
        if self.market is None or self.history is None:
            self.skipTest("ассетов нет: сначала python3 data/build_web.py")

    def test_total_matches_items(self):
        self.assertEqual(self.history["total"], len(self.history["items"]))

    def test_closed_are_not_on_the_market(self):
        live = {row[0] for row in self.market["vacancies"]}
        overlap = [item["id"] for item in self.history["items"] if item["id"] in live]
        self.assertEqual([], overlap[:10], "архив и рынок пересекаются")

    def test_seen_dates_are_ordered_and_real(self):
        dates = {path.name for path in SNAPSHOTS.iterdir() if path.is_dir()}
        broken = [
            item["id"]
            for item in self.history["items"]
            if item["first_seen"] > item["last_seen"]
            or item["first_seen"] not in dates
            or item["last_seen"] not in dates
        ]
        self.assertEqual([], broken[:10], "даты съёмки архива")

    def test_history_has_no_zero_salary(self):
        """«Вилку не назвали» — null, а не ноль: ноль попал бы в медиану."""
        broken = [
            item["id"]
            for item in self.history["items"]
            if item["mid"] is not None and item["mid"] <= 0
        ]
        self.assertEqual([], broken[:10], "нулевая вилка в архиве")


class ExternalSourceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.external = load("external.json")

    def setUp(self):
        if self.external is None:
            self.skipTest("источников нет: data/collect_avito.py и data/collect_habr.py не запускались")

    def test_total_matches_items(self):
        self.assertEqual(self.external["total"], len(self.external["items"]))

    def test_items_carry_source_and_url(self):
        """У каждой строки свой источник, и адрес ведёт на этот же источник.

        Источников больше одного (Авито, Хабр), поэтому проверка не привязана к
        домену: карточка обязана называть источник и вести на его же страницу,
        иначе полка «Другие источники» смешает две разные модели данных.
        """
        broken = [
            item["id"]
            for item in self.external["items"]
            if not item.get("source")
            or not str(item.get("url", "")).startswith("https://")
            or item["source"] not in item["url"]
        ]
        self.assertEqual([], broken[:10], "карточка без источника или адреса")

    def test_sources_blocks_cover_every_item(self):
        """Блоки источников — разбивка тех же строк, а не отдельный список."""
        blocks = self.external.get("sources")
        if not blocks:
            self.skipTest("ассет собран старой версией build_web.py")
        self.assertEqual(len(self.external["items"]), sum(block["total"] for block in blocks))
        self.assertEqual(
            {item["source"] for item in self.external["items"]},
            {block["source"] for block in blocks},
        )

    def test_ids_do_not_collide_with_hh(self):
        """Id второго источника — восьмимиллионный диапазон, hh — 1xxxxxxxx."""
        market = load("vacancies.json")
        if market is None:
            self.skipTest("рынка нет")
        live = {row[0] for row in market["vacancies"]}
        overlap = [item["id"] for item in self.external["items"] if item["id"] in live]
        self.assertEqual([], overlap[:10], "id источника совпал с hh")

    def test_every_item_has_a_page(self):
        """У карточки источника есть свой адрес, а не только внешняя ссылка."""
        pages = ROOT / "docs" / "vacancy" / "source"
        if not pages.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")
        missing = [
            item["id"]
            for item in self.external["items"]
            if not (pages / str(item["id"]) / "index.html").exists()
        ]
        self.assertEqual([], missing[:10], "у вакансии источника нет страницы")

    def test_page_links_to_the_original(self):
        """Страница не перепечатывает объявление — она ведёт на оригинал."""
        pages = ROOT / "docs" / "vacancy" / "source"
        if not pages.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")
        broken = [
            item["id"]
            for item in self.external["items"]
            if item["url"]
            not in (pages / str(item["id"]) / "index.html").read_text(encoding="utf-8")
        ]
        self.assertEqual([], broken[:10], "страница не ведёт на оригинал")

    def test_board_links_to_the_pages(self):
        """Карточка на доске — внутренняя ссылка: страница держит факты и уходит наружу."""
        board = ROOT / "docs" / "vacancy" / "index.html"
        if not board.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")
        raw = board.read_text(encoding="utf-8")
        missing = [
            item["id"]
            for item in self.external["items"]
            if f"/vacancy/source/{item['id']}/" not in raw
        ]
        self.assertEqual([], missing[:10], "доска не ведёт на страницы источника")

    def test_descriptions_are_collected(self):
        """Готовое описание — это непустые разделы, а не флаг «ok» без текста."""
        broken = [
            item["id"]
            for item in self.external["items"]
            if item.get("description_state") == "ok" and not item.get("description")
        ]
        self.assertEqual([], broken[:10], "состояние «ok» без единого раздела")

    def test_page_renders_the_description(self):
        """Полный текст объявления доезжает до собранной страницы, а не лежит в JSON."""
        pages = ROOT / "docs" / "vacancy" / "source"
        if not pages.exists():
            self.skipTest("docs/ не собран — прогони `bun run build`")
        broken = []
        for item in self.external["items"]:
            sections = item.get("description") or []
            if not sections:
                continue
            first = sections[0]["blocks"][0]
            needle = first.get("text") or (first.get("items") or [""])[0]
            needle = html.unescape(needle)[:40]
            raw = html.unescape(
                (pages / str(item["id"]) / "index.html").read_text(encoding="utf-8")
            )
            if needle not in raw:
                broken.append(item["id"])
        self.assertEqual([], broken[:10], "описание не доехало до страницы")


if __name__ == "__main__":
    unittest.main()
