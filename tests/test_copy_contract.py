"""Текст вердикта на странице вакансии говорит о вакансии, а не о читателе.

`/vacancy/<id>/` описывает вакансию в третьем лице; «ваша вилка» приписывает
читателю число, которое принадлежит объявлению. Тест держит формулировку от
лица вакансии. std, как и test_claims_freshness: python3 -m unittest discover tests
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NOTE = ROOT / "src" / "components" / "VacancyNote.astro"


class VerdictCopyTest(unittest.TestCase):
    def test_verdict_speaks_about_the_vacancy(self):
        text = NOTE.read_text(encoding="utf-8")
        self.assertIsNone(
            re.search(r"\bваш[а-я]*\s+вилк", text, re.IGNORECASE),
            "VacancyNote.astro: вердикт обращается к читателю («ваша вилка»)",
        )


if __name__ == "__main__":
    unittest.main()
