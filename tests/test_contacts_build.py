"""Гейт на контактах: запись без `evidence` не существует, чужая компания не проходит.

Это единственное место, где контакт может стать данными, поэтому тест стоит
здесь, а не в ревью: агент, придумавший хэндл, должен упасть на сборке, а не
попасть в карточку вакансии.

Файл был написан в pytest-стиле (`tmp_path`, `monkeypatch`) и в наборе
`unittest` исполнял ноль тестов: в выводе стояло «Ran 0 tests», то есть гейт
существовал только на бумаге.
"""

import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
SPEC = importlib.util.spec_from_file_location(
    "build_contacts", ROOT / "scripts" / "build_contacts.py"
)
build_contacts = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build_contacts)


class ContactsGate(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self._tmp.name)
        patcher = mock.patch.object(build_contacts, "RAW_DIR", self.dir)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self._tmp.cleanup)

    def write_raw(self, name: str, payload: dict) -> None:
        (self.dir / name).write_text(
            json.dumps(payload, ensure_ascii=False), encoding="utf-8"
        )

    def test_contact_without_evidence_is_dropped(self) -> None:
        self.write_raw(
            "ozon.json",
            {
                "company": "Ozon",
                "checked": "2026-12-04",
                "contacts": [
                    {
                        "type": "telegram",
                        "value": "@ozon_hr",
                        "label": "догадка",
                        "evidence": "",
                    },
                    {
                        "type": "careers",
                        "value": "https://job.ozon.ru",
                        "label": "сайт",
                        "evidence": "https://job.ozon.ru",
                    },
                ],
            },
        )

        companies, problems = build_contacts.load({"Ozon"})

        self.assertEqual(
            [c["value"] for c in companies["Ozon"]["contacts"]], ["https://job.ozon.ru"]
        )
        self.assertTrue(any("без evidence" in line for line in problems))

    def test_unknown_company_and_bad_type_are_rejected(self) -> None:
        self.write_raw("x.json", {"company": "Ромашка", "contacts": []})
        self.write_raw(
            "y.json",
            {
                "company": "Ozon",
                "contacts": [
                    {
                        "type": "phone",
                        "value": "+7 999",
                        "label": "личное",
                        "evidence": "https://x.ru",
                    }
                ],
            },
        )

        companies, problems = build_contacts.load({"Ozon"})

        self.assertEqual(companies["Ozon"]["contacts"], [])
        self.assertEqual(len(problems), 2)
        self.assertIn("нет в снимке", problems[0])
        self.assertIn("без evidence", problems[1])

    def test_at_handle_becomes_telegram_url(self) -> None:
        self.assertEqual(
            build_contacts.normalise(
                {
                    "type": "telegram",
                    "value": "@ozon",
                    "label": "",
                    "evidence": "https://t.me/ozon",
                }
            )["value"],
            "https://t.me/ozon",
        )


if __name__ == "__main__":
    unittest.main()
