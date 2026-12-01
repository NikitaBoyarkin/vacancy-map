"""Добирает ключевые навыки вакансий через api.hh.ru и кладёт их в кэш.

Выдача hh (её парсит collect.py) навыков не содержит — только название,
компанию, вилку, адрес. Навыки живут в карточке вакансии:

    GET https://api.hh.ru/vacancies/{id}  →  key_skills: [{"name": "SQL"}, ...]

Кэш — `data/skills/<дата снимка>.json`, ключ — id вакансии, значение — список
навыков как их написал работодатель. Канонизацию (SQL/sql/«SQL» → SQL) делает
eda.py: кэш хранит источник, а не наше прочтение.

Запуск:
    python3 data/enrich.py                    # добить текущий снимок
    python3 data/enrich.py --limit 50         # только первые 50
    python3 data/enrich.py --snapshot 2026-11-29
"""

import argparse
import json
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOTS = ROOT / "data" / "snapshots"
CACHE = ROOT / "data" / "skills"
API = "https://api.hh.ru/vacancies/{}"
HEADERS = {"User-Agent": "vacancy-map/1.0 (github.com/NikitaBoyarkin)"}
PAUSE = 0.35  # hh просит не долбить API; 3 запроса в секунду переживает 550 вакансий за ~4 минуты


def snapshot_ids(date=None):
    usable = [
        path
        for path in sorted(SNAPSHOTS.iterdir())
        if path.is_dir()
        and (path / "meta.json").exists()
        and any((path / "raw").glob("*.json"))
    ]
    if not usable:
        raise SystemExit("нет снимков со страницами — сначала python3 data/collect.py")
    target = SNAPSHOTS / date if date else usable[-1]
    ids = []
    for file in sorted((target / "raw").glob("*.json")):
        for item in json.loads(file.read_text(encoding="utf-8")):
            if item.get("id") and item["id"] not in ids:
                ids.append(item["id"])
    return target.name, ids


def fetch_skills(vacancy_id, attempts=3):
    request = urllib.request.Request(API.format(vacancy_id), headers=HEADERS)
    last = None
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                payload = json.loads(response.read())
            return [str(skill.get("name") or "").strip() for skill in payload.get("key_skills") or [] if skill.get("name")]
        except Exception as error:  # 429, 404, обрыв — повторяем, потом пропускаем
            last = error
            time.sleep(2 * (attempt + 1))
    raise last


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--snapshot", help="дата снимка, по умолчанию последний с вакансиями")
    parser.add_argument("--limit", type=int, default=0, help="сколько вакансий добрать за прогон")
    args = parser.parse_args()

    date, ids = snapshot_ids(args.snapshot)
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{date}.json"
    cache = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    todo = [vid for vid in ids if str(vid) not in cache]
    if args.limit:
        todo = todo[: args.limit]

    print(f"снимок {date}: {len(ids)} вакансий, в кэше {len(cache)}, добрать {len(todo)}")
    errors = 0
    for index, vid in enumerate(todo, 1):
        try:
            cache[str(vid)] = fetch_skills(vid)
        except Exception as error:
            errors += 1
            print(f"  ! {vid}: {error}")
        if index % 50 == 0:
            path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
            print(f"  … {index}/{len(todo)}")
        time.sleep(PAUSE)

    path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    with_skills = sum(1 for names in cache.values() if names)
    print(f"готово: {len(cache)} в кэше, из них с навыками {with_skills}, ошибок {errors}")


if __name__ == "__main__":
    main()
