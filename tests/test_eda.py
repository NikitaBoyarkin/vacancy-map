"""Проверки расчётного слоя EDA: квантили, пороги выборки, канонизация навыков."""

import importlib.util
import json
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


class CorrelationTest(unittest.TestCase):
    def test_perfect_linear(self):
        self.assertEqual(eda.pearson([1, 2, 3], [2, 4, 6]), 1.0)

    def test_short_sample_is_none(self):
        self.assertIsNone(eda.pearson([1], [2]))

    def test_constant_series_is_none(self):
        self.assertIsNone(eda.pearson([1, 1, 1], [1, 2, 3]))


class CoverageTest(unittest.TestCase):
    def test_coverage_and_ceiling(self):
        rows = [{"mid": 100000}, {"mid": 500000}, {"mid": None}, {"mid": None}]
        block = eda.coverage_block(rows)
        self.assertEqual(block["total"], 4)
        self.assertEqual(block["withFork"], 2)
        self.assertEqual(block["share"], 50.0)
        self.assertEqual(block["atCeiling"], 1)
        self.assertEqual(block["ceilingShare"], 50.0)
        self.assertEqual(block["actualMax"], 500000)

    def test_ceiling_marks_lower_bound(self):
        rows = [{"mid": 500000}, {"mid": 500000}, {"mid": 500000}, {"mid": None}]
        self.assertTrue(eda.coverage_block(rows)["medianIsLowerBound"])


class ExperienceCurveTest(unittest.TestCase):
    def test_gate_hides_thin_level(self):
        rows = [
            {"exp": 0, "mid": 100000},
            {"exp": 1, "mid": 100000},
            {"exp": 1, "mid": 200000},
            {"exp": 1, "mid": 300000},
        ]
        curve = eda.experience_curve(rows, ["a", "b"])
        self.assertEqual(curve["points"][0]["n"], 1)
        self.assertIsNone(curve["points"][0]["median"])
        self.assertEqual(curve["points"][1]["median"], 200000)
        self.assertEqual(curve["r"], 0.522)

    def test_ceiling_marks_lower_bound(self):
        """Больше половины вилок среза на максимуме шкалы → медиана оценка снизу."""
        rows = [
            {"exp": 0, "mid": 100000},
            {"exp": 1, "mid": 400000},
            {"exp": 1, "mid": 400000},
            {"exp": 1, "mid": 400000},
        ]
        curve = eda.experience_curve(rows, ["младший", "старший"])
        self.assertEqual(curve["points"][0]["atMax"], 0)
        self.assertFalse(curve["points"][0]["lowerBound"])
        self.assertEqual(curve["points"][1]["atMax"], 3)
        self.assertTrue(curve["points"][1]["lowerBound"])


class ConcentrationTest(unittest.TestCase):
    def test_top_employer_share(self):
        rows = [
            {"role": 0, "mid": 100000, "company": "A"},
            {"role": 0, "mid": 100000, "company": "A"},
            {"role": 0, "mid": 100000, "company": "A"},
            {"role": 0, "mid": 100000, "company": "A"},
            {"role": 0, "mid": 100000, "company": "B"},
            {"role": 1, "mid": None, "company": "C"},
        ]
        block = eda.employer_concentration(rows, ["r0", "r1"])
        self.assertEqual(len(block), 1)
        row = block[0]
        self.assertEqual(row["top"], "A")
        self.assertEqual(row["topForks"], 4)
        self.assertEqual(row["share"], 80.0)
        self.assertTrue(row["warning"])
        self.assertIsNone(row["medianWithout"])


class ExperienceConcentrationTest(unittest.TestCase):
    def test_flat_employer_fills_more_than_half(self):
        rows = [
            {"exp": 0, "mid": 100000, "company": "A"},
            {"exp": 0, "mid": 200000, "company": "B"},
            {"exp": 0, "mid": 300000, "company": "C"},
            {"exp": 1, "mid": 450000, "company": "A"},
            {"exp": 1, "mid": 450000, "company": "A"},
            {"exp": 1, "mid": 450000, "company": "A"},
            {"exp": 1, "mid": 180000, "company": "B"},
        ]
        block = eda.experience_concentration(rows, ["младший", "старший"])
        self.assertEqual(len(block), 2)
        senior = block[1]
        self.assertEqual(senior["top"], "A")
        self.assertEqual(senior["topForks"], 3)
        self.assertEqual(senior["share"], 75.0)
        self.assertTrue(senior["warning"])
        self.assertIsNone(senior["medianWithout"])

    def test_thin_level_is_hidden(self):
        rows = [{"exp": 1, "mid": 100000, "company": "A"}] * 2
        self.assertEqual(eda.experience_concentration(rows, ["a", "b"]), [])

    def test_minority_employer_can_still_shift_median(self):
        rows = [
            {"exp": 0, "mid": 100000, "company": "A"},
            {"exp": 0, "mid": 100000, "company": "A"},
            {"exp": 0, "mid": 100000, "company": "A"},
            {"exp": 0, "mid": 200000, "company": "B"},
            {"exp": 0, "mid": 200000, "company": "C"},
            {"exp": 0, "mid": 300000, "company": "D"},
            {"exp": 0, "mid": 300000, "company": "E"},
        ]
        row = eda.experience_concentration(rows, ["уровень"])[0]
        self.assertFalse(row["warning"])
        self.assertTrue(row["material"])
        self.assertEqual(row["median"], 200000)
        self.assertEqual(row["medianWithout"], 250000)


class EdaJsonTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        path = ROOT / "public" / "assets" / "eda.json"
        if not path.exists():
            raise unittest.SkipTest("eda.json is not built")
        cls.eda = json.loads(path.read_text(encoding="utf-8"))

    def test_new_keys_present(self):
        for key in ("coverage", "expCurve", "concentration"):
            self.assertIn(key, self.eda)
            self.assertTrue(self.eda[key])

    def test_coverage_shape(self):
        coverage = self.eda["coverage"]
        self.assertLessEqual(coverage["withFork"], coverage["total"])
        self.assertLessEqual(coverage["atCeiling"], coverage["withFork"])
        self.assertGreaterEqual(coverage["share"], 0)
        self.assertLessEqual(coverage["share"], 100)
        self.assertGreaterEqual(coverage["ceilingShare"], 0)
        self.assertLessEqual(coverage["ceilingShare"], 100)

    def test_experience_curve_shape(self):
        curve = self.eda["expCurve"]
        self.assertTrue(curve["points"])
        for point in curve["points"]:
            self.assertIn("label", point)
            self.assertGreaterEqual(point["n"], 0)
            self.assertTrue(point["median"] is None or point["median"] > 0)
        if curve["r"] is not None:
            self.assertGreaterEqual(curve["r"], -1)
            self.assertLessEqual(curve["r"], 1)

    def test_concentration_shape(self):
        rows = self.eda["concentration"]
        self.assertTrue(rows)
        for row in rows:
            self.assertGreater(row["forks"], 0)
            self.assertGreaterEqual(row["topForks"], 0)
            self.assertLessEqual(row["topForks"], row["forks"])
            self.assertGreaterEqual(row["share"], 0)
            self.assertLessEqual(row["share"], 100)
            self.assertIsInstance(row["warning"], bool)

    def test_exp_concentration_shape(self):
        rows = self.eda.get("expConcentration")
        self.assertTrue(rows)
        for row in rows:
            self.assertGreater(row["forks"], 0)
            self.assertLessEqual(row["topForks"], row["forks"])
            self.assertGreaterEqual(row["share"], 0)
            self.assertLessEqual(row["share"], 100)
            self.assertIsInstance(row["warning"], bool)
            self.assertIsInstance(row["material"], bool)
            if row["warning"]:
                self.assertGreater(row["topForks"], row["forks"] / 2)


if __name__ == "__main__":
    unittest.main()
