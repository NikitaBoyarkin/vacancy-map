"""Прошлый `status.json` больше не молчит после упавшего ночного прогона."""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("daily", ROOT / "scripts" / "daily.py")
daily = importlib.util.module_from_spec(spec)
spec.loader.exec_module(daily)


class PreviousRunWarningTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        self.status = self.base / "status.json"
        self.snapshots = self.base / "snapshots"

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, payload):
        self.status.write_text(json.dumps(payload), encoding="utf-8")

    def test_failed_run_without_snapshot_is_visible(self):
        self.write(
            {
                "ok": False,
                "started": "2026-12-09 09:40:00",
                "finished": "2026-12-09 09:41:00",
            }
        )
        warning = daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        self.assertIn("2026-12-09", warning)
        self.assertIn("снимка", warning)

    def test_failed_run_with_a_snapshot_is_not_a_gap(self):
        self.write({"ok": False, "started": "2026-12-09 09:40:00"})
        raw = self.snapshots / "2026-12-09" / "raw"
        raw.mkdir(parents=True)
        (raw / "page-0.json").write_text("{}", encoding="utf-8")
        self.assertIsNone(
            daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        )

    def test_success_and_same_day_are_not_a_gap(self):
        self.write({"ok": True, "started": "2026-12-09 09:40:00"})
        self.assertIsNone(
            daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        )
        self.write({"ok": False, "started": "2026-12-10 09:40:00"})
        self.assertIsNone(
            daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        )

    def test_missing_and_broken_status_are_not_a_gap(self):
        self.assertIsNone(
            daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        )
        self.status.write_text("{", encoding="utf-8")
        self.assertIsNone(
            daily.previous_run_warning(self.status, self.snapshots, "2026-12-10")
        )


if __name__ == "__main__":
    unittest.main()
