"""Собирает публичные HR-контакты работодателей: data/contacts/raw/*.json → public/assets/contacts.json.

Вход — файлы, которые пишут агенты-исследователи: одна компания на файл.
Выход — компактный каталог для сборки сайта, ключ — точное имя компании из снимка.

Правило одно: контакт без `evidence` (живой URL, где он виден) не существует.
Такой контакт отбрасывается с предупреждением, а `--check` на нём падает.
Это граница между данными и догадкой — не смягчать.

Запуск: python3 scripts/build_contacts.py [--check]
"""

import argparse
import json
import re
import sys
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT / "data" / "contacts" / "raw"
TARGETS = ROOT / "data" / "contacts" / "targets.json"
VACANCIES = ROOT / "public" / "assets" / "vacancies.json"
# Два адреса: `src/data` — сборка страниц (импорт модулем), `public/assets` — карта (fetch в браузере).
OUT_SRC = ROOT / "src" / "data" / "contacts.json"
OUT = ROOT / "public" / "assets" / "contacts.json"

TYPES = {"telegram", "linkedin", "careers", "email", "other"}
URL_RE = re.compile(r"^https?://[^\s]+$")


def companies_with_vacancies() -> set[str]:
    data = json.loads(VACANCIES.read_text(encoding="utf-8"))
    return {row[5] for row in data["vacancies"] if row[5]}


def normalise(contact: dict) -> dict | None:
    """Приводит запись к контракту или возвращает None, если она недоказуема."""
    kind = str(contact.get("type", "")).strip()
    value = str(contact.get("value", "")).strip()
    label = str(contact.get("label", "")).strip()
    evidence = str(contact.get("evidence", "")).strip()

    if kind not in TYPES or not value or not URL_RE.match(evidence):
        return None
    # `value` тоже становится `href`: голый адрес почты без `mailto:` — это
    # относительный путь (`/vacancy/<id>/hr@компания`), а `javascript:` — клик.
    if kind == "email":
        value = value if value.lower().startswith("mailto:") else f"mailto:{value}"
    elif kind == "telegram" and value.startswith("@"):
        value = f"https://t.me/{value.lstrip('@')}"
    elif not URL_RE.match(value):
        return None
    return {"type": kind, "value": value, "label": label or value, "evidence": evidence}


def load(known: set[str]) -> tuple[dict, list[str]]:
    problems: list[str] = []
    companies: dict[str, dict] = {}

    for path in sorted(RAW_DIR.glob("*.json")):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            problems.append(f"{path.name}: битый JSON ({exc})")
            continue

        company = str(raw.get("company", "")).strip()
        if company not in known:
            problems.append(f"{path.name}: компании «{company}» нет в снимке")
            continue

        contacts, seen = [], set()
        for item in raw.get("contacts") or []:
            clean = normalise(item)
            if clean is None:
                problems.append(
                    f"{path.name}: контакт без evidence ({item.get('value', '?')})"
                )
                continue
            key = (clean["type"], clean["value"])
            if key in seen:
                continue
            seen.add(key)
            contacts.append(clean)

        companies[company] = {
            "checked": str(raw.get("checked", "")),
            "notes": str(raw.get("notes", "")).strip(),
            "contacts": contacts,
        }

    return companies, problems


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--check", action="store_true", help="только проверить, не писать выход"
    )
    args = parser.parse_args()

    companies, problems = load(companies_with_vacancies())
    targets = (
        json.loads(TARGETS.read_text(encoding="utf-8")) if TARGETS.exists() else []
    )
    missing = [t["company"] for t in targets if t["company"] not in companies]
    filled = sum(1 for c in companies.values() if c["contacts"])
    total = sum(len(c["contacts"]) for c in companies.values())

    for line in problems:
        print(f"! {line}", file=sys.stderr)
    print(f"компаний: {len(companies)} | с контактами: {filled} | контактов: {total}")
    if missing:
        print(f"ещё не собрано ({len(missing)}): {', '.join(missing)}")

    if args.check and (problems or missing):
        print("--check: контакты неполные или недоказуемые", file=sys.stderr)
        return 1
    if problems:
        return 1
    if args.check:
        return 0

    payload = (
        json.dumps(
            {"generated": date.today().isoformat(), "companies": companies},
            ensure_ascii=False,
            indent=1,
        )
        + "\n"
    )
    for path in (OUT_SRC, OUT):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(payload, encoding="utf-8")
        print(f"→ {path.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
