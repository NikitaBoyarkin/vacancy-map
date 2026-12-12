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


class SkillsBlockTest(unittest.TestCase):
    """Знаменатель матрицы навыков — заполненные карточки, а не весь снимок."""

    def rows(self, roles_count):
        out, index = [], 0
        for role, count in enumerate(roles_count):
            for _ in range(count):
                out.append({"id": index, "role": role})
                index += 1
        return out

    def test_share_counts_filled_cards_not_all_vacancies(self):
        rows = [{"id": index, "role": 0} for index in range(4)]
        block = eda.skills_block(rows, ["роль"], {"0": ["SQL"], "1": ["SQL"]})
        self.assertTrue(block["available"])
        self.assertEqual(block["withSkills"], 2)
        self.assertEqual(block["total"], 4)
        # 2 из 2 заполненных, а не 2 из 4 вакансий.
        self.assertEqual(block["top"][0], {"name": "SQL", "n": 2, "share": 100.0})

    def test_empty_cache_is_unavailable(self):
        block = eda.skills_block([{"id": 0, "role": 0}], ["роль"], None)
        self.assertFalse(block["available"])
        self.assertEqual(block["top"], [])
        self.assertEqual(block["total"], 1)

    def test_cards_without_skills_are_not_a_denominator(self):
        block = eda.skills_block([{"id": 0, "role": 0}], ["роль"], {"0": []})
        self.assertFalse(block["available"])

    def test_thin_role_leaves_the_matrix(self):
        rows = self.rows([5, 2])
        cache = {str(row["id"]): ["SQL"] for row in rows}
        block = eda.skills_block(rows, ["толстая", "тонкая"], cache)
        self.assertEqual(block["roles"], ["толстая"])
        self.assertEqual(block["roleTotals"], {"толстая": 5})
        self.assertEqual(len(block["matrix"][0]["cells"]), 1)

    def test_matrix_share_is_within_role(self):
        rows = self.rows([6, 9])  # 0..5 — роль «a», 6..14 — роль «b»
        sql_ids = [0, 1, 2, 3, 4]  # 5 из 6 заполненных карточек роли «a»
        cache = {str(index): ["SQL"] for index in sql_ids}
        cache["5"] = ["Excel"]  # шестая карточка роли «a» — другой навык
        cache.update({str(index): ["Python"] for index in range(6, 15)})
        block = eda.skills_block(rows, ["a", "b"], cache)
        self.assertEqual(block["matrix"][0]["name"], "Python")
        cells = {cell["role"]: cell for cell in block["matrix"][0]["cells"]}
        self.assertEqual(cells["a"]["n"], 0)
        self.assertEqual(cells["b"]["n"], 9)
        self.assertEqual(cells["b"]["share"], 100.0)
        sql_cells = {cell["role"]: cell for cell in block["matrix"][1]["cells"]}
        self.assertEqual(sql_cells["a"]["n"], 5)
        self.assertEqual(sql_cells["a"]["share"], 83.3)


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


class SkillsAssetTest(unittest.TestCase):
    """`skills.json` — источник навыков для фильтров `/eda/`.

    В файле лежат уже сведённые имена: словарь синонимов живёт в Python, и
    браузер не должен заводить его вторую копию. Гейт: каждая запись — ровно
    то, что вернул `canonical_skills`, и все id принадлежат снимку.
    """

    @classmethod
    def setUpClass(cls):
        path = ROOT / "public" / "assets" / "skills.json"
        if not path.exists():
            raise unittest.SkipTest("skills.json is not built")
        cls.asset = json.loads(path.read_text(encoding="utf-8"))
        vacancies = json.loads(
            (ROOT / "public" / "assets" / "vacancies.json").read_text(encoding="utf-8")
        )
        cls.ids = {str(row[0]) for row in vacancies["vacancies"]}
        # Кэш навыков лежит на дату, когда он снят, а `generated` — дата
        # снимка, в который ассет попал. Пока путь строился по `generated`,
        # `test_matches_source_cache` не запускался никогда: файла ровно на
        # дату снимка обычно нет (`daily.py` навыки не перекачивает).
        stamp = cls.asset.get("skillsFrom") or cls.asset["generated"]
        cache_path = ROOT / "data" / "skills" / f"{stamp}.json"
        cls.cache = (
            json.loads(cache_path.read_text(encoding="utf-8"))
            if cache_path.exists()
            else None
        )

    def test_ids_belong_to_snapshot(self):
        self.assertTrue(set(self.asset["skills"]).issubset(self.ids))

    def test_names_are_canonical(self):
        for entry in self.asset["skills"].values():
            self.assertEqual(entry, eda.canonical_skills(entry))

    def test_matches_source_cache(self):
        stamp = self.asset.get("skillsFrom") or self.asset["generated"]
        if self.cache is None:
            self.skipTest(f"кэш навыков data/skills/{stamp}.json не сохранён")
        expected = {}
        for vid, names in self.cache.items():
            if vid not in self.ids:
                continue
            canonical = eda.canonical_skills(names)
            if canonical:
                expected[vid] = canonical
        self.assertEqual(self.asset["skills"], expected)


class CityMedianGateTest(unittest.TestCase):
    """Медиана города — по тому же порогу, что и везде: от трёх вилок."""

    def test_city_median_needs_three_forks(self):
        path = ROOT / "public" / "assets" / "eda.json"
        if not path.exists():
            self.skipTest("eda.json is not built")
        payload = json.loads(path.read_text(encoding="utf-8"))
        for city in payload["cities"]:
            if city["withSalary"] < eda.MIN_MEDIAN:
                self.assertIsNone(city["median"], city["name"])


if __name__ == "__main__":
    unittest.main()
