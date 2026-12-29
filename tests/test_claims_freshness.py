"""Цифры снимка в страницах и README обязаны быть текущими, а не прошлыми.

Источник истины — public/assets/stats.json. Устаревшие значения не
перечисляются руками: они вычисляются из `dynamics.json.history` — всё, кроме
последнего среза, прошлое. Иначе тест сам начинает дрейфовать вместе со
снимком (раньше он держал 579/585 и «24 ноября»).

С версии с двумя языками проза страницы может лежать в
`src/components/pages/` (маршрут стал обёрткой). Читаются оба дерева: иначе
английский текст с вписанным числом прошёл бы мимо проверки.

std, не pytest: у проекта нет зависимостей, а ставить pytest на машину без
сети нельзя. Запуск: python3 -m unittest discover tests
"""

import json
import re
import unittest
from pathlib import Path

from support import COMPONENT_PAGES, PAGES, resolve_source

ROOT = Path(__file__).resolve().parents[1]
STATS = ROOT / "public" / "assets" / "stats.json"
DYNAMICS = ROOT / "public" / "assets" / "dynamics.json"

CLAIM_FILES = (
    tuple(sorted(PAGES.rglob("*.astro")))
    + tuple(sorted(COMPONENT_PAGES.rglob("*.astro")))
    + (ROOT / "README.md",)
)

# Тот же формат, что `fmtDate()` в `src/i18n/format.ts` (русская ветка).
MONTHS = (
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
)


def snapshot_date(iso):
    year, month, day = iso.split("-")
    return f"{int(day)} {MONTHS[int(month) - 1]} {year}"


class ClaimsFreshnessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stats = json.loads(STATS.read_text(encoding="utf-8"))
        cls.history = json.loads(DYNAMICS.read_text(encoding="utf-8")).get(
            "history", []
        )
        past = cls.history[:-1]
        dynamics = json.loads(DYNAMICS.read_text(encoding="utf-8"))
        flow_base = dynamics.get("flowBase")
        # Счётчики hh — не размер снимка, и они случайно совпадают: 12-04 hh
        # отдал 718, а снимок 12-07 после смены запроса дал те же 718 вакансий
        # на сайте. Число, равное текущему, устаревшим быть не может; текущий
        # счётчик hh в «Возрасте объявлений» — не прошлый итог снимка.
        cls.stale_totals = tuple(
            count
            for _, count in past
            if count != cls.stats["total"] and count != flow_base
        )
        cls.stale_iso = tuple(iso for iso, _ in past)
        cls.stale_dates = tuple(snapshot_date(iso) for iso in cls.stale_iso)

    def test_stats_is_the_current_snapshot(self):
        self.assertIn("total", self.stats)
        self.assertIn("generated", self.stats)
        # stats.json принадлежит последнему снимку: дата совпадает с концом
        # истории. Раньше здесь стояла проверка «total не встречался в прошлых
        # счётчиках hh» — она ловила не текущий снимок, а совпадение чисел.
        self.assertTrue(self.history, "dynamics.json без истории снимков")
        # Один срез — это не история: `stale_totals`/`stale_dates` строятся из
        # `history[:-1]` и на одном элементе пусты, поэтому обе проверки ниже
        # проходили бы, ничего не проверив.
        self.assertGreaterEqual(
            len(self.history), 2, "dynamics.json без прошлых срезов — сверять нечего"
        )
        self.assertEqual(self.stats["generated"], self.history[-1][0])
        self.assertNotIn(self.stats["generated"], self.stale_iso)

    def test_claims_have_no_stale_totals(self):
        for path in CLAIM_FILES:
            text = path.read_text(encoding="utf-8")
            for total in self.stale_totals:
                with self.subTest(file=path.name, total=total):
                    self.assertIsNone(
                        re.search(rf"(?<!\d){total}(?!\d)", text),
                        f"{path.name}: устаревшее число {total}",
                    )

    def test_claims_have_no_stale_date(self):
        for path in CLAIM_FILES:
            text = path.read_text(encoding="utf-8")
            for date in self.stale_dates:
                with self.subTest(file=path.name, date=date):
                    self.assertNotIn(
                        date,
                        text,
                        f"{path.name}: устаревшая дата снимка {date}",
                    )

    def test_no_iso_snapshot_date_in_prose(self):
        """Подпись снимка — через `snapshotDate()`, а не ISO-строкой в тексте.

        `snapshot 2026-12-03` в прозе читается машине, а не человеку, и
        переживает замену снимка: дату правят руками в каждом файле.
        """
        iso_in_prose = re.compile(r"снимк\w*\s+`?\d{4}-\d{2}-\d{2}", re.IGNORECASE)
        for path in CLAIM_FILES:
            with self.subTest(file=path.name):
                self.assertIsNone(
                    iso_in_prose.search(path.read_text(encoding="utf-8")),
                    f"{path.name}: ISO-дата снимка вписана в прозу",
                )


# Страницы читают числа из `stats.json` через `src/lib/site.ts`. Если число
# снова вписано в разметку, оно переживёт следующую замену снимка — это и есть
# дефект, который здесь ловится: в `about.astro` стояло 550/59/22%/158 200 и
# «Вилка у 23%», в `index.astro` — «вилку указывают 133».
#
# Пути — маршруты; тело страницы может лежать в компоненте, поэтому файл
# разрешается через `resolve_source()`.
SNAPSHOT_ROUTES = (
    "about.astro",
    "index.astro",
    "company/index.astro",
    "role/index.astro",
)

# Литералы, которые обязаны приходить из снимка, а не из разметки.
SNAPSHOT_LITERALS = (
    r"(?<!\d)550(?!\d)",
    r"(?<!\d)59\s+городов",
    r"158\s*200",
    r"(?<!\d)133\s+ваканси",
    r"Вилка у 2\d%",
)


def snapshot_sources():
    sources = []
    for rel in SNAPSHOT_ROUTES:
        source = resolve_source(PAGES / rel)
        assert source is not None, f"{rel}: не найден источник страницы"
        sources.append(source)
    return sources


class SnapshotIsTheSourceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.flow_base = json.loads(DYNAMICS.read_text(encoding="utf-8")).get("flowBase")
        cls.stats = json.loads(STATS.read_text(encoding="utf-8"))

    def test_current_stats_numbers_are_not_in_markup(self):
        """Список из `SNAPSHOT_LITERALS` — это вчерашние числа.

        Он ловит конкретные исторические значения (550, 59, 158 200), а
        число, вписанное сегодня, проходит мимо. Поэтому текущие счётчики
        запрещаются отдельно и берутся из `stats.json` на прогоне.
        """
        numbers = [
            str(self.stats[key])
            for key in ("total", "cities")
            if self.stats.get(key, 0) >= 3
        ]
        for path in snapshot_sources():
            text = path.read_text(encoding="utf-8")
            for number in numbers:
                with self.subTest(file=path.name, number=number):
                    self.assertIsNone(
                        re.search(rf"(?<!\d){number}(?!\d)", text),
                        f"{path.name}: текущее число снимка ({number}) вписано в разметку",
                    )

    def test_pages_import_the_snapshot_helper(self):
        for path in snapshot_sources():
            with self.subTest(file=path.name):
                text = path.read_text(encoding="utf-8")
                self.assertRegex(
                    text,
                    r'from "(\.\./)+lib/site"',
                    f"{path.name}: нет импорта снимка",
                )
                self.assertRegex(
                    text,
                    r"stats\(\)|snapshotDate\(",
                    f"{path.name}: снимок не читается",
                )

    def test_no_snapshot_number_is_written_into_markup(self):
        for path in snapshot_sources():
            text = path.read_text(encoding="utf-8")
            for pattern in SNAPSHOT_LITERALS:
                with self.subTest(file=path.name, pattern=pattern):
                    self.assertIsNone(
                        re.search(pattern, text),
                        f"{path.name}: число снимка вписано в разметку ({pattern})",
                    )

    def test_flow_base_is_read_not_written(self):
        # Знаменатель возрастного среза принадлежит снимку, а не разметке.
        if not self.flow_base:
            self.skipTest("dynamics.json без flowBase")
        about = resolve_source(PAGES / "about.astro")
        assert about is not None
        text = about.read_text(encoding="utf-8")
        self.assertIsNone(
            re.search(rf"(?<!\d){self.flow_base}(?!\d)", text),
            "about: flowBase вписан в разметку",
        )


if __name__ == "__main__":
    unittest.main()
