"""Гейт на контактах: запись без `evidence` не существует, чужая компания не проходит.

Это единственное место, где контакт может стать данными, поэтому тест стоит
здесь, а не в ревью: агент, придумавший хэндл, должен упасть на сборке, а не
попасть в карточку вакансии.
"""

import importlib.util
from pathlib import Path

SPEC = importlib.util.spec_from_file_location(
    "build_contacts", Path(__file__).resolve().parent.parent / "scripts" / "build_contacts.py"
)
build_contacts = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(build_contacts)


def write_raw(tmp_path, name, payload):
    import json

    (tmp_path / name).write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")


def test_contact_without_evidence_is_dropped(tmp_path, monkeypatch):
    monkeypatch.setattr(build_contacts, "RAW_DIR", tmp_path)
    write_raw(
        tmp_path,
        "ozon.json",
        {
            "company": "Ozon",
            "checked": "2026-12-04",
            "contacts": [
                {"type": "telegram", "value": "@ozon_hr", "label": "догадка", "evidence": ""},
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

    assert [c["value"] for c in companies["Ozon"]["contacts"]] == ["https://job.ozon.ru"]
    assert any("без evidence" in line for line in problems)


def test_unknown_company_and_bad_type_are_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(build_contacts, "RAW_DIR", tmp_path)
    write_raw(tmp_path, "x.json", {"company": "Ромашка", "contacts": []})
    write_raw(
        tmp_path,
        "y.json",
        {
            "company": "Ozon",
            "contacts": [
                {"type": "phone", "value": "+7 999", "label": "личное", "evidence": "https://x.ru"}
            ],
        },
    )

    companies, problems = build_contacts.load({"Ozon"})

    assert companies["Ozon"]["contacts"] == []
    assert len(problems) == 2
    assert "нет в снимке" in problems[0]
    assert "без evidence" in problems[1]


def test_at_handle_becomes_telegram_url():
    assert build_contacts.normalise(
        {"type": "telegram", "value": "@ozon", "label": "", "evidence": "https://t.me/ozon"}
    )["value"] == "https://t.me/ozon"
