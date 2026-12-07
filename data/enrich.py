"""Добирает ключевые навыки вакансий и кладёт их в кэш.

Выдача hh (её парсит collect.py) навыков не содержит — только название,
компанию, вилку, адрес. Навыки живут в карточке вакансии, и взять их можно
двумя путями:

    GET https://api.hh.ru/vacancies/{id}        →  key_skills: [{"name": "SQL"}]
    GET https://hh.ru/vacancy/{id}  (HTML)      →  "keySkills":["SQL", ...]

API чище, но отвечает 403 с чужих IP: DDoS-Guard закрывает его для дата-центров,
и тогда единственный рабочий путь — страница карточки (она отдаётся, тот же
`keySkills` лежит в HTML-эскейпленном состоянии). Отсюда два режима: по
умолчанию API, `--html` — карточка.

Кэш — `data/skills/<дата снимка>.json`, ключ — id вакансии, значение — список
навыков как их написал работодатель. Канонизацию (SQL/sql/«SQL» → SQL) делает
eda.py: кэш хранит источник, а не наше прочтение.

Запуск:
    python3 data/enrich.py                    # добить текущий снимок через API
    python3 data/enrich.py --html --workers 3 # через карточки, когда API закрыт
    python3 data/enrich.py --limit 50         # только первые 50
    python3 data/enrich.py --snapshot 2026-11-29
"""

import argparse
import gzip
import json
import re
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOTS = ROOT / "data" / "snapshots"
CACHE = ROOT / "data" / "skills"
API = "https://api.hh.ru/vacancies/{}"
# Домены группы hh отдают одни и те же вакансии по одному id; разные хосты
# падают независимо, поэтому попытки чередуются между ними.
CARD = "https://{host}/vacancy/{vid}"
CARD_HOSTS = ("hh.ru", "hh.kz", "hh1.az")
HEADERS = {"User-Agent": "vacancy-map/1.0 (github.com/NikitaBoyarkin)"}
# Страница карточки отдаётся только браузерному UA: строка вида `vacancy-map/1.0`
# получает челлендж DDoS-Guard вместо вакансии.
BROWSER_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
# Состояние страницы лежит в HTML-эскейпленном JSON: `&#34;keySkills&#34;:[...]`.
KEY_SKILLS = re.compile(r'"keySkills":\[([^\]]*)\]')
PAUSE = 0.35  # hh просит не долбить: 3 запроса в секунду переживает 550 вакансий за ~4 минуты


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
            return [
                str(skill.get("name") or "").strip()
                for skill in payload.get("key_skills") or []
                if skill.get("name")
            ]
        except Exception as error:  # 429, 404, обрыв — повторяем, потом пропускаем
            last = error
            time.sleep(2 * (attempt + 1))
    raise last


def fetch_skills_html(vacancy_id, attempts=6):
    """Навыки из HTML карточки — путь, который работает, когда API закрыт.

    Страница отдаётся без авторизации, но только браузерному UA. Навыки лежат в
    том же состоянии, что отдаёт API, — просто внутри разметки: после снятия
    HTML-эскейпа это `"keySkills":["SQL","Python"]`.

    Сеть до hh рвётся по одному хосту и не рвётся по другому, поэтому попытки
    чередуют домены группы, а не долбят один.
    """
    last = None
    for attempt in range(attempts):
        host = CARD_HOSTS[attempt % len(CARD_HOSTS)]
        request = urllib.request.Request(
            CARD.format(host=host, vid=vacancy_id),
            headers={**HEADERS, "User-Agent": BROWSER_UA, "Accept-Encoding": "gzip"},
        )
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                body = response.read()
                if response.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            decoded = (
                body.decode("utf-8", "replace")
                .replace("&#34;", '"')
                .replace("&quot;", '"')
            )
            match = KEY_SKILLS.search(decoded)
            if match is None:
                # 200 без `keySkills` — это челлендж-страница, а не вакансия.
                raise ValueError("в карточке нет keySkills")
            return [
                str(name).strip()
                for name in json.loads(f"[{match.group(1)}]")
                if str(name).strip()
            ]
        except Exception as error:  # 403, обрыв, челлендж — повторяем, потом пропускаем
            last = error
            time.sleep(1.5 * (attempt + 1))
    raise last


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--snapshot", help="дата снимка, по умолчанию последний с вакансиями"
    )
    parser.add_argument(
        "--limit", type=int, default=0, help="сколько вакансий добрать за прогон"
    )
    parser.add_argument(
        "--html",
        action="store_true",
        help="брать навыки из карточки, а не из API (когда api.hh.ru отвечает 403)",
    )
    parser.add_argument(
        "--workers", type=int, default=1, help="сколько карточек тянуть параллельно"
    )
    args = parser.parse_args()

    date, ids = snapshot_ids(args.snapshot)
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f"{date}.json"
    cache = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    todo = [vid for vid in ids if str(vid) not in cache]
    if args.limit:
        todo = todo[: args.limit]

    fetch = fetch_skills_html if args.html else fetch_skills
    print(
        f"снимок {date}: {len(ids)} вакансий, в кэше {len(cache)}, добрать {len(todo)} "
        f"({'карточки' if args.html else 'API'}, потоков {args.workers})"
    )
    errors = 0
    done = 0

    def pull(vid):
        try:
            return vid, fetch(vid), None
        except Exception as error:
            return vid, None, error

    with ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        for vid, names, error in pool.map(pull, todo):
            done += 1
            if error is not None:
                errors += 1
                print(f"  ! {vid}: {error}")
            else:
                cache[str(vid)] = names
            if done % 50 == 0:
                path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
                print(f"  … {done}/{len(todo)}")
            time.sleep(PAUSE)

    path.write_text(json.dumps(cache, ensure_ascii=False), encoding="utf-8")
    with_skills = sum(1 for names in cache.values() if names)
    print(
        f"готово: {len(cache)} в кэше, из них с навыками {with_skills}, ошибок {errors}"
    )


if __name__ == "__main__":
    main()
