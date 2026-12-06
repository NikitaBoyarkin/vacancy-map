"""Гейт на карточке соцсетей: `public/og/cover.svg` обязан совпадать со снимком.

Без этого теста cover разошёлся с сайтом на пять фактов и никто не заметил:
картинку открывают чаще, чем читают README.
"""

import importlib.util
import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _load():
    spec = importlib.util.spec_from_file_location(
        "make_cover", ROOT / "scripts" / "make_cover.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class CoverMatchesSnapshot(unittest.TestCase):
    def test_cover_is_generated_from_stats(self) -> None:
        make_cover = _load()
        stats = json.loads(
            (ROOT / "public" / "assets" / "stats.json").read_text(encoding="utf-8")
        )
        shipped = (ROOT / "public" / "og" / "cover.svg").read_text(encoding="utf-8")
        self.assertEqual(
            make_cover.build(stats),
            shipped,
            "cover.svg разошёлся со снимком: python3 scripts/make_cover.py",
        )

    def test_cover_states_no_stale_facts(self) -> None:
        shipped = (ROOT / "public" / "og" / "cover.svg").read_text(encoding="utf-8")
        for stale in ("550 вакансий", "59 городов", "158 200", "29 ноября"):
            self.assertNotIn(stale, shipped)


if __name__ == "__main__":
    unittest.main()
