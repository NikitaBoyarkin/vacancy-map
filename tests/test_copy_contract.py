"""Текст вердикта на странице вакансии говорит о вакансии, а не о читателе.

`/vacancy/<id>/` описывает вакансию в третьем лице; «ваша вилка» приписывает
читателю число, которое принадлежит объявлению. Тест держит формулировку от
лица вакансии — на **обоих** языках.

Проверяются два файла, а не один: строки вердикта переехали из
`VacancyNote.astro` в словарь `src/i18n/dict/detail.ts`, и тест, читающий
только компонент, остался бы зелёным, даже если бы запрещённая формулировка
вернулась в словарь. Заодно ловится английский аналог: «your salary» вместо
«the vacancy pays».

std, как и test_claims_freshness: python3 -m unittest discover tests
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = (
    ROOT / "src" / "components" / "VacancyNote.astro",
    ROOT / "src" / "i18n" / "dict" / "detail.ts",
)

# «ваша вилка» и её падежи; по-английски — «your salary/range».
FORBIDDEN = (
    re.compile(r"\bваш[а-я]*\s+вилк", re.IGNORECASE),
    re.compile(r"\byour\s+(salary|range|pay)\b", re.IGNORECASE),
)


def without_comments(text: str) -> str:
    """Убирает комментарии: запрет — про текст страницы, а не про его объяснение.

    Комментарий рядом с вердиктом как раз и объясняет, почему «ваша вилка»
    недопустима, — проверять его на запрещённую формулировку значит ловить
    собственное объяснение.
    """
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    return "\n".join(
        line for line in text.splitlines() if not line.strip().startswith("//")
    )


class VerdictCopyTest(unittest.TestCase):
    def test_verdict_speaks_about_the_vacancy(self):
        for path in SOURCES:
            text = without_comments(path.read_text(encoding="utf-8"))
            for pattern in FORBIDDEN:
                with self.subTest(file=path.name, pattern=pattern.pattern):
                    self.assertIsNone(
                        pattern.search(text),
                        f"{path.name}: вердикт обращается к читателю ({pattern.pattern})",
                    )


if __name__ == "__main__":
    unittest.main()
