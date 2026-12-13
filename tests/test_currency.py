"""Валютная вилка не живёт в рублёвой шкале.

`mid` — середина вилки в рублях, приведённая к gross. Для EUR/USD строки
конвертации нет, поэтому `mid` обязан быть `None`: иначе карта показывает
«5 085 ₽» там, где в объявлении 5 085 евро (снимок 13.12: четыре EUR и один
USD). Строка при этом остаётся в каталоге — с исходными `salary_from`,
`salary_to` и `currency`, чтобы страница вакансии могла назвать вилку словами.

Тест читает собранный `public/assets/vacancies.json`, а не код: правило
проверяется на данных снимка, как и остальные проверки сборки.
"""

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets" / "vacancies.json"

# Порядок полей строки `vacancies`: id, name, city, lat, lng, company,
# salary_from, salary_to, mid, grade, workplace, url, published, role, exp,
# currency.
MID = 8
CURRENCY = 15


class CurrencyScaleTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        payload = json.loads(ASSETS.read_text(encoding="utf-8"))
        cls.rows = payload["vacancies"]

    def test_no_foreign_currency_mid(self):
        offenders = [
            (row[0], row[CURRENCY], row[MID])
            for row in self.rows
            if (row[CURRENCY] or "RUR") != "RUR" and row[MID] is not None
        ]
        self.assertEqual(
            offenders, [], "валюта не конвертируется, значит mid должен быть None"
        )

    def test_foreign_rows_keep_their_own_numbers(self):
        foreign = [row for row in self.rows if (row[CURRENCY] or "RUR") != "RUR"]
        self.assertTrue(foreign, "в снимке должна остаться хотя бы одна валютная вилка")
        for row in foreign:
            self.assertTrue(
                row[6] or row[7],
                "валютная строка без salary_from/to — это строка без вилки, её тут быть не должно",
            )

    def test_ruble_rows_still_have_mid(self):
        with_salary = [row for row in self.rows if row[CURRENCY] == "RUR"]
        self.assertTrue(with_salary, "рублёвые вилки обязаны остаться")
        for row in with_salary:
            self.assertIsNotNone(row[MID], f"строка {row[0]}: рублёвая вилка без mid")


if __name__ == "__main__":
    unittest.main()
