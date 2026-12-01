"""Блок цифр в README обязан совпадать с данными.

std, не pytest: у проекта нет зависимостей, а ставить pytest на машину без
сети нельзя. Запуск: python3 -m unittest discover tests
"""

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


readme_stats = load("readme_stats", ROOT / "scripts" / "readme_stats.py")
build_web = load("build_web", ROOT / "data" / "build_web.py")


class ReadmeStatsTest(unittest.TestCase):
    def test_readme_matches_data(self):
        self.assertEqual(
            readme_stats.build(), readme_stats.README.read_text(encoding="utf-8")
        )


class GrossMidTest(unittest.TestCase):
    def test_net_salary_is_raised_to_gross(self):
        self.assertEqual(build_web.gross_mid({"salary_from": 100000, "gross": False}), 113000)

    def test_gross_salary_is_left_alone(self):
        self.assertEqual(build_web.gross_mid({"salary_from": 100000, "gross": True}), 100000)

    def test_unknown_gross_is_left_alone(self):
        self.assertEqual(build_web.gross_mid({"salary_from": 100000, "gross": None}), 100000)

    def test_range_uses_midpoint(self):
        self.assertEqual(
            build_web.gross_mid({"salary_from": 80000, "salary_to": 120000, "gross": True}),
            100000,
        )


if __name__ == "__main__":
    unittest.main()
