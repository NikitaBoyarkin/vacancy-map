"""Тело заметки вакансии не повторяет числа снимка.

Было: 701 заметка печатала «Снимок 4 декабря 2026: 704 вакансии рынка, вилку
указывают 182 (26%), медиана по ним 148 312 ₽» — и это же число стояло в 528
заметках через пять дней, когда рынок был уже 701 / 183 / 135 600 ₽. Тело
заметки живёт дольше снимка, поэтому числа рынка в нём не хранятся: медианы
считаются из снимка в `/eda/` при каждой сборке.

Тест держит именно это свойство, а не формулировку: в теле (вне блока описания,
которое дословно от работодателя) не должно быть ни процентов, ни медиан рынка,
ни процентилей, ни счётчиков «N вакансий рынка». Собственная вилка вакансии —
можно: это число из объявления, оно не меняется.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NOTES = ROOT / "src" / "content" / "vacancies"

START = "<!-- description:start -->"
END = "<!-- description:end -->"

# Что именно запрещено: агрегаты снимка, а не любые цифры.
FORBIDDEN = (
    (re.compile(r"\d\s*%"), "процент снимка"),
    (re.compile(r"медиан\w*\s+рынка", re.IGNORECASE), "медиана рынка"),
    (re.compile(r"медиан\w*\s+город", re.IGNORECASE), "медиана города"),
    (re.compile(r"процентил", re.IGNORECASE), "процентиль"),
    (re.compile(r"\d[\d\u00a0 ]*ваканси\w*\s+рынка"), "счётчик рынка"),
)


def without_description(text: str) -> str:
    """Только наше тело: текст работодателя между маркерами — дословный."""
    start = text.find(START)
    end = text.find(END)
    if start == -1 or end == -1:
        return text
    return text[:start] + text[end + len(END) :]


class NoteBodyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.notes = sorted(NOTES.glob("*.md"))

    def test_notes_exist(self):
        self.assertGreater(len(self.notes), 500, "коллекция заметок не собрана")

    def test_no_snapshot_aggregates_in_body(self):
        problems = []
        for path in self.notes:
            body = without_description(path.read_text(encoding="utf-8"))
            for pattern, name in FORBIDDEN:
                match = pattern.search(body)
                if match:
                    problems.append(f"{path.name}: {name} — «{match.group(0)}»")
        self.assertEqual(problems, [], "\n".join(problems[:10]))

    def test_body_has_own_fields(self):
        """Тело обязано нести свою вилку и провенанс: без них страница пустая."""
        for path in self.notes:
            text = path.read_text(encoding="utf-8")
            self.assertIn("## Вилка", text, path.name)
            self.assertIn("## Провенанс", text, path.name)


if __name__ == "__main__":
    unittest.main()
