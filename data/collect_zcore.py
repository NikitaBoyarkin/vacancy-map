#!/usr/bin/env python3
"""Новые заметки-вакансии Z-core → полка «Другие источники».

Берёт заметки `Вакансия — *.md` с created >= SINCE и пишет
data/<folder>/<дата>.json в форме строк Авито/Хабр. Хаб `00 vacancy.md` — индекс,
но не каждая новая заметка уже вставлена в него, поэтому читается весь корпус.
Тело заметки — наш конспект, а не текст работодателя, поэтому описание не
копируется: страница честно называет состояние «Описание — у источника».

Запуск: python3 data/collect_zcore.py [YYYY-MM-DD]
"""

import hashlib
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parents[1]
VAULT = Path("/Users/nikitaboarkin/Desktop/00 obsidian/obsidian/Obsidian/Z-core")
SINCE = sys.argv[1] if len(sys.argv) > 1 else "2026-12-19"
FOLDERS = {
    "career.habr.com": "habr",
    "geekjob.ru": "geekjob",
    "t.me": "telegram",
    "cian.huntflow.io": "cian",
    "getmatch.ru": "getmatch",
}
SOURCE = {folder: host for host, folder in FOLDERS.items()}


def field(fm, key):
    match = re.search(rf"^{re.escape(key)}:\s*(.*)$", fm, re.M)
    return match.group(1).strip().strip('"').strip("'") if match else ""


def workplace(fmt):
    f = (fmt or "").lower()
    parts = []
    if "удалён" in f or "удален" in f or "remote" in f:
        parts.append("удалённо")
    if "гибрид" in f or "hybrid" in f:
        parts.append("гибрид")
    if "офис" in f or "office" in f:
        parts.append("офис")
    return " / ".join(parts) if parts else "не указан"


def make_id(url, used):
    # ponytail: стабильный номер из URL | when: нужен адрес страницы, которого нет в источнике
    number = (
        200_000_000
        + int.from_bytes(hashlib.sha1(url.encode()).digest()[:4], "big") % 90_000_000
    )
    while number in used:
        number += 1
    used.add(number)
    return number


def known_ids():
    used, by_url = set(), {}
    for path in (ROOT / "public" / "assets").glob("*.json"):
        data = json.loads(path.read_text(encoding="utf-8"))
        if path.name == "vacancies.json":
            used.update(row[0] for row in data.get("vacancies", []))
        elif path.name == "external.json":
            for item in data.get("items", []):
                used.add(item["id"])
                by_url[item["url"]] = item["id"]
    return used, by_url


def rows():
    used, by_url = known_ids()
    groups = {}
    for path in sorted(VAULT.glob("Вакансия — *.md")):
        text = path.read_text(encoding="utf-8", errors="replace")
        match = re.match(r"^---\n(.*?)\n---", text, re.S)
        if not match:
            continue
        fm = match.group(1)
        created = field(fm, "created")[:10]
        if created < SINCE:
            continue
        url_match = re.search(r"https?://[^\s\"'\]>]+", fm)
        if not url_match:
            continue
        url = url_match.group(0).rstrip(".,;)")
        host = urlparse(url).netloc.removeprefix("www.")
        folder = FOLDERS.get(host)
        if not folder:
            continue
        mode = workplace(field(fm, "format"))
        city = field(fm, "city")
        groups.setdefault(folder, []).append(
            {
                "id": by_url.get(url) or make_id(url, used),
                "title": field(fm, "role") or path.stem.split(" — ", 1)[-1],
                "company": field(fm, "company"),
                "city": city,
                "workplace": mode,
                "location": f"{city}, {mode}" if mode != "не указан" else city,
                "url": url,
                "source": host,
                "published": created,
                "description": [],
                "description_state": "unavailable",
            }
        )
    return groups


def main():
    for folder, items in rows().items():
        target = ROOT / "data" / folder
        target.mkdir(exist_ok=True)
        latest = sorted(target.glob("*.json"))
        old = json.loads(latest[-1].read_text(encoding="utf-8")) if latest else {}
        previous = old.get("items", [])
        seen = {item.get("url") for item in previous}
        merged = previous + [item for item in items if item["url"] not in seen]
        date = max(item["published"] for item in merged)
        out = {"source": SOURCE[folder], "collected": date, "items": merged}
        if old.get("query"):
            out["query"] = old["query"]
        (target / f"{date}.json").write_text(
            json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
        )
        print(
            f"{folder}: +{len(merged) - len(previous)} → {date}.json, всего {len(merged)}"
        )


if __name__ == "__main__":
    main()
