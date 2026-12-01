"""Цифры снимка в страницах и README обязаны быть текущими, а не прошлыми.

Источник истины — public/assets/stats.json. Прошлый срез обещал 579 и 585
вакансий и дату 24 ноября: если такая цифра снова появится в тексте, страница
врёт о снимке.

std, не pytest: у проекта нет зависимостей, а ставить pytest на машину без
сети нельзя. Запуск: python3 -m unittest discover tests
"""

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
STATS = ROOT / "public" / "assets" / "stats.json"

CLAIM_FILES = tuple(sorted((ROOT / "src" / "pages").rglob("*.astro"))) + (ROOT / "README.md",)

# Значения прошлых срезов, которые не должны вернуться в текст.
STALE_TOTALS = (579, 585)
STALE_DATE = "24 ноября"


class ClaimsFreshnessTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.stats = json.loads(STATS.read_text(encoding="utf-8"))

    def test_stats_is_the_current_snapshot(self):
        self.assertIn("total", self.stats)
        self.assertIn("generated", self.stats)
        self.assertNotIn(self.stats["total"], STALE_TOTALS)
        self.assertNotEqual(self.stats["generated"], "2026-11-24")

    def test_claims_have_no_stale_totals(self):
        for path in CLAIM_FILES:
            text = path.read_text(encoding="utf-8")
            for total in STALE_TOTALS:
                with self.subTest(file=path.name, total=total):
                    self.assertIsNone(
                        re.search(rf"(?<!\d){total}(?!\d)", text),
                        f"{path.name}: устаревшее число {total}",
                    )

    def test_claims_have_no_stale_date(self):
        for path in CLAIM_FILES:
            with self.subTest(file=path.name):
                self.assertNotIn(
                    STALE_DATE,
                    path.read_text(encoding="utf-8"),
                    f"{path.name}: устаревшая дата снимка",
                )


# Страницы читают числа из `stats.json` через `src/lib/site.ts`. Если число
# снова вписано в разметку, оно переживёт следующую замену снимка — это и есть
# дефект, который здесь ловится: в `about.astro` стояло 550/59/22%/158 200 и
# «Вилка у 23%», в `index.astro` — «вилку указывают 133».
READS_SNAPSHOT = (
    ROOT / "src" / "pages" / "about.astro",
    ROOT / "src" / "pages" / "index.astro",
)

# Литералы, которые обязаны приходить из снимка, а не из разметки.
SNAPSHOT_LITERALS = (
    r"(?<!\d)550(?!\d)",
    r"(?<!\d)59\s+городов",
    r"158\s*200",
    r"(?<!\d)133\s+ваканси",
    r"Вилка у 2\d%",
)


class SnapshotIsTheSourceTest(unittest.TestCase):
    def test_pages_import_the_snapshot_helper(self):
        for path in READS_SNAPSHOT:
            with self.subTest(file=path.name):
                text = path.read_text(encoding="utf-8")
                self.assertRegex(
                    text,
                    r'from "\.\./+lib/site"',
                    f"{path.name}: нет импорта снимка",
                )
                self.assertIn("stats()", text, f"{path.name}: снимок не читается")

    def test_no_snapshot_number_is_written_into_markup(self):
        for path in READS_SNAPSHOT:
            text = path.read_text(encoding="utf-8")
            for pattern in SNAPSHOT_LITERALS:
                with self.subTest(file=path.name, pattern=pattern):
                    self.assertIsNone(
                        re.search(pattern, text),
                        f"{path.name}: число снимка вписано в разметку ({pattern})",
                    )


if __name__ == "__main__":
    unittest.main()
