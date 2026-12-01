"""Проверки расчётного слоя EDA: квантили, пороги выборки, канонизация навыков."""

import importlib.util
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("eda", ROOT / "data" / "eda.py")
eda = importlib.util.module_from_spec(spec)
spec.loader.exec_module(eda)


class PercentileTest(unittest.TestCase):
    def test_median_of_odd_sample(self):
        self.assertEqual(eda.pct([10, 20, 30], 0.5), 20)

    def test_quartiles_interpolate(self):
        self.assertEqual(eda.pct([0, 100], 0.25), 25)

    def test_empty_is_none(self):
        self.assertIsNone(eda.pct([], 0.5))


class SkillsTest(unittest.TestCase):
    def test_duplicates_collapse(self):
        self.assertEqual(eda.canonical_skills(["SQL", "sql", "MS SQL"]), ["SQL"])

    def test_ab_test_variants(self):
        self.assertEqual(eda.canonical_skills(["A/B-тест"]), ["A/B-тест"])
        self.assertEqual(eda.canonical_skills(["AB-тест"]), ["A/B-тест"])

    def test_power_bi_is_not_bi(self):
        self.assertEqual(eda.canonical_skills(["Power BI"]), ["Power BI"])

    def test_unknown_skill_is_dropped(self):
        self.assertEqual(eda.canonical_skills(["Искусство переговоров"]), [])


class FormatTest(unittest.TestCase):
    def test_remote_wins_over_hybrid(self):
        self.assertEqual(eda.format_of("удалённо / гибрид"), "удалённо")

    def test_office_and_hybrid(self):
        self.assertEqual(eda.format_of("офис / гибрид"), "гибрид")

    def test_empty(self):
        self.assertEqual(eda.format_of("не указан"), "не указан")


class GateTest(unittest.TestCase):
    def test_small_cell_is_hidden(self):
        rows = [{"mid": 100000, "role": 0}] * 4
        self.assertEqual(eda.salary_cut(rows, lambda row: row["role"], [0]), [])

    def test_small_salary_sample_has_no_median(self):
        rows = [{"mid": 100000, "role": 0}, {"mid": 200000, "role": 0}] + [
            {"mid": None, "role": 0}
        ] * 5
        self.assertIsNone(eda.salary_cut(rows, lambda row: row["role"], [0])[0]["p50"])


if __name__ == "__main__":
    unittest.main()
