"""Главная и `/eda/` обязаны говорить об оговорках одним языком.

`dynamics.json` кормит диалог «Срезы рынка», `eda.json` — страницу аналитики.
Оба считают оговорки из `data/slice_stats.py`. Тест сверяет готовые артефакты:
если одна из копий расходится, это не «разные срезы», а расхождение данных.
"""

import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"


def compare(eda, dynamics):
    """Сверяет общие поля оговорок. Возвращает список расхождений."""
    problems = []
    caveats = dynamics.get("sliceCaveats") or {}

    eda_roles = {row["role"]: row for row in eda.get("concentration", [])}
    dyn_roles = {row["label"]: row for row in caveats.get("role", [])}
    if set(eda_roles) != set(dyn_roles):
        problems.append(f"роли: {sorted(eda_roles)} != {sorted(dyn_roles)}")
    for label in sorted(set(eda_roles) & set(dyn_roles)):
        left, right = eda_roles[label], dyn_roles[label]
        for field in (
            "forks",
            "top",
            "topForks",
            "share",
            "median",
            "medianWithout",
            "warning",
        ):
            if left.get(field) != right.get(field):
                problems.append(
                    f"роль {label}.{field}: {left.get(field)} != {right.get(field)}"
                )

    eda_exp = {row["label"]: row for row in eda.get("expConcentration", [])}
    dyn_exp = {row["label"]: row for row in caveats.get("exp", [])}
    if set(eda_exp) != set(dyn_exp):
        problems.append(f"опыт: {sorted(eda_exp)} != {sorted(dyn_exp)}")
    for label in sorted(set(eda_exp) & set(dyn_exp)):
        left, right = eda_exp[label], dyn_exp[label]
        for field in (
            "forks",
            "top",
            "topForks",
            "share",
            "median",
            "medianWithout",
            "warning",
            "material",
        ):
            if left.get(field) != right.get(field):
                problems.append(
                    f"опыт {label}.{field}: {left.get(field)} != {right.get(field)}"
                )

    curve = {row["label"]: row for row in eda.get("expCurve", {}).get("points", [])}
    for label, row in dyn_exp.items():
        if label in curve and row.get("lowerBound") != curve[label].get("lowerBound"):
            problems.append(
                f"опыт {label}.lowerBound: {row.get('lowerBound')} != {curve[label].get('lowerBound')}"
            )
    return problems


class SliceCaveatsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        paths = [ASSETS / "dynamics.json", ASSETS / "eda.json"]
        if not all(path.exists() for path in paths):
            raise unittest.SkipTest("нет собранных dynamics.json / eda.json")
        cls.dynamics = json.loads(paths[0].read_text(encoding="utf-8"))
        cls.eda = json.loads(paths[1].read_text(encoding="utf-8"))

    def test_artifacts_agree(self):
        self.assertEqual(compare(self.eda, self.dynamics), [])

    def test_caveats_present(self):
        caveats = self.dynamics["sliceCaveats"]
        self.assertTrue(caveats["role"])
        self.assertTrue(caveats["exp"])
        for row in caveats["role"] + caveats["exp"]:
            self.assertGreater(row["forks"], 0)
            self.assertTrue(row["top"])
            self.assertGreaterEqual(row["share"], 0)
            self.assertLessEqual(row["share"], 100)

    def test_snapshot_13_12_markers(self):
        """Конкретные цифры ловят потерю оговорки, а не только расхождение копий."""
        if self.dynamics.get("generated") != "2026-12-13":
            self.skipTest("снимок сменился — проверяем только согласованность")
        caveats = self.dynamics["sliceCaveats"]
        bi = next(row for row in caveats["role"] if row["label"] == "BI и веб")
        self.assertEqual(bi["forks"], 44)
        self.assertEqual(bi["share"], 31.8)
        self.assertTrue(bi["warning"])
        self.assertEqual(bi["medianWithout"], 149725)
        senior = next(row for row in caveats["exp"] if row["label"] == "6+ лет")
        self.assertEqual(senior["forks"], 22)
        self.assertEqual(senior["share"], 72.7)
        self.assertTrue(senior["warning"])
        self.assertTrue(senior["lowerBound"])
        self.assertEqual(senior["medianWithout"], 172750)

    def test_mutation_is_detected(self):
        """Храповик: подмена одного числа делает сравнение красным."""
        broken = json.loads(json.dumps(self.dynamics))
        broken["sliceCaveats"]["role"][0]["medianWithout"] += 1
        self.assertTrue(compare(self.eda, broken))


if __name__ == "__main__":
    unittest.main()
