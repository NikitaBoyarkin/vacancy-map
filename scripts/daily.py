#!/usr/bin/env python3
"""Ежедневный проход: собрать снимок, пересобрать сайт, закоммитить и запушить.

Запускается по cron (см. scripts/schedule.sh). Пишет только в stdout — cron
сам перенаправляет поток в ~/Library/Logs/vacancy-map.log, а скрипт лишь
обрезает этот файл, если он вырос (переименование не работает: cron держит
дескриптор старого inode).

Правила, чтобы не опубликовать полусобранный рынок:
  - сбор упал или принёс меньше пяти страниц — выходим без сборки и коммита;
  - нет изменений в docs/ — не коммитим;
  - push не удался — статус пишется как ошибка, но данные уже в коммите.
"""

import json
import subprocess
import sys
import time
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOG = Path.home() / "Library" / "Logs" / "vacancy-map.log"
STATE_DIR = Path.home() / "Library" / "Application Support" / "vacancy-map"
STATUS = STATE_DIR / "status.json"
SNAPSHOTS = ROOT / "data" / "snapshots"
GIT = "/usr/bin/git"
# cron has a minimal PATH, so the browser-less site build is invoked by absolute path.
BUN = str(Path.home() / ".bun" / "bin" / "bun")
# Scrapy нет в системном Python: краулер живёт в эфемерном окружении `uv --with`.
UV = str(Path.home() / ".local" / "bin" / "uv")
MIN_PAGES = 5
# Один повтор канонического сбора: 09.12 cron упал на DNS, и день пропал целиком
# (`status.json`: 0 страниц, каталоги 10–12.12 не появились). Сетевой отказ
# длится минуты, поэтому повтор — дешевле, чем сутки без свежего снимка.
# `collect.py` без `--fresh` докачивает только недостающие страницы, так что
# повтор после частичного провала не перекачивает уже сохранённое.
COLLECT_RETRY_DELAY = 120
# Больше этого — это не «пара новых вакансий», а первый прогон или смена запроса.
# Такой краул (сотни карточек) запускается руками, а не ночью втихую.
MAX_DESCRIPTIONS_PER_RUN = 200
DESCRIPTIONS = "data/descriptions"
LOG_LIMIT = 5_000_000


def rotate(path, limit=LOG_LIMIT):
    try:
        if path.exists() and path.stat().st_size > limit:
            with path.open("r+") as handle:
                handle.truncate(0)
            print(f"[{stamp()}] лог обрезан: было больше {limit // 1_000_000} МБ")
    except OSError as error:
        print(f"[{stamp()}] не удалось обрезать лог: {error}")


def stamp():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def log(message):
    print(f"[{stamp()}] {message}", flush=True)


def run(args, check=True):
    log("$ " + " ".join(args))
    result = subprocess.run(args, cwd=ROOT, capture_output=True, text=True)
    for stream in (result.stdout, result.stderr):
        for line in (stream or "").splitlines():
            if line.strip():
                print(f"    {line}")
    if check and result.returncode != 0:
        raise RuntimeError(f"команда вернула {result.returncode}: {args[0]}")
    return result


def pages_collected():
    """Страницы канонической выдачи. Группы (`x…`, `z…`) — не счётчик глубины:
    иначе провал канонического запроса проходил бы порог `MIN_PAGES` за счёт
    удачного лид-среза."""
    snapshot = ROOT / "data" / "snapshots" / datetime.now().strftime("%Y-%m-%d") / "raw"
    return len(list(snapshot.glob("p*.json"))) if snapshot.exists() else 0


def collect_market():
    """Канонический сбор с одним повтором.

    Повод — 09.12: `urlopen error [Errno 8] nodename nor servname` в 09:40,
    ноль страниц, и сайт пять дней показывал снимок 08.12. Повторяем и упавший
    прогон, и «слишком мало страниц»: и то и другое — сеть, а не рынок.
    """
    attempt = [sys.executable, "data/collect.py", "--pages", "18"]
    for number in (1, 2):
        try:
            run(attempt)
        except RuntimeError as error:
            log(f"сбор не прошёл ({error})")
        pages = pages_collected()
        if pages >= MIN_PAGES:
            return pages
        if number == 1:
            log(
                f"страниц {pages} из минимум {MIN_PAGES} — повтор через {COLLECT_RETRY_DELAY} с"
            )
            time.sleep(COLLECT_RETRY_DELAY)
    return pages_collected()


def pending_descriptions():
    """Id снимка, для которых описания ещё нет. Описание закреплено за снимком,
    в котором вакансия появилась: перекачивать весь рынок каждую ночь — сотни
    лишних запросов ради текста, который меняется раз в жизни объявления."""
    web = ROOT / "public" / "assets" / "vacancies.json"
    if not web.exists():
        return "", []
    payload = json.loads(web.read_text(encoding="utf-8"))
    snapshot = payload.get("generated", "")
    have = set()
    cache = ROOT / DESCRIPTIONS / f"{snapshot}.json"
    if cache.exists():
        have = set(json.loads(cache.read_text(encoding="utf-8")).get("items", {}))
    return snapshot, [
        str(row[0]) for row in payload["vacancies"] if str(row[0]) not in have
    ]


def seed_descriptions(snapshot):
    """Переносит прошлый кэш описаний в файл нового снимка.

    Без этого каждый новый снимок начинался бы с пустого кэша: `pending` стал
    бы «весь рынок > 200» и краул молча пропускался, а `vacancy-notes.ts` без
    файла оставил бы у всех страниц `jobPosting.description` без текста
    объявления. Текст описания не стареет вместе со снимком — карточка та же,
    дата съёмки у каждой записи своя (`fetched`), поэтому переносим записи, а
    не дату.
    """
    web = ROOT / "public" / "assets" / "vacancies.json"
    target = ROOT / DESCRIPTIONS / f"{snapshot}.json"
    if not snapshot or target.exists() or not web.exists():
        return None
    caches = sorted((ROOT / DESCRIPTIONS).glob("*.json"))
    if not caches:
        return None
    source = caches[-1]
    current = {
        str(row[0]) for row in json.loads(web.read_text(encoding="utf-8"))["vacancies"]
    }
    items = json.loads(source.read_text(encoding="utf-8")).get("items", {})
    kept = {key: value for key, value in items.items() if key in current}
    target.write_text(
        json.dumps({"snapshot": snapshot, "items": kept}, ensure_ascii=False),
        encoding="utf-8",
    )
    log(f"описания перенесены из {source.name}: {len(kept)} записей")
    return len(kept)


def refresh_descriptions(snapshot, ids):
    """Докачивает описания новых вакансий. Best-effort: без `uv`, без сети или с
    чужим ответом hh сайт всё равно должен собраться сегодня — описание это
    дополнение к странице, а не её условие."""
    if not ids:
        log("новых вакансий нет — описания не трогаем")
        return {"step": "descriptions", "fetched": 0}
    if len(ids) > MAX_DESCRIPTIONS_PER_RUN:
        log(
            f"описаний нет у {len(ids)} вакансий — это больше {MAX_DESCRIPTIONS_PER_RUN}; "
            "полный краул запускается руками (README → «Страницы вакансий»)"
        )
        return {"step": "descriptions", "skipped": "слишком много новых"}
    if not Path(UV).exists():
        log(f"нет uv ({UV}) — описания новых вакансий не докачаны")
        return {"step": "descriptions", "skipped": "нет uv"}
    try:
        result = subprocess.run(
            [
                UV,
                "run",
                "--with",
                "scrapy>=2.20,<3",
                "scrapy",
                "crawl",
                "vacancy",
                "-a",
                f"ids={','.join(ids)}",
                "-O",
                "../raw/descriptions_daily.jsonl:jsonl",
                "-s",
                "LOG_LEVEL=WARNING",
            ],
            cwd=ROOT / "data" / "crawl",
            capture_output=True,
            text=True,
        )
        for line in (result.stdout or "").splitlines()[-5:]:
            if line.strip():
                print(f"    {line}")
        if result.returncode != 0:
            raise RuntimeError(f"scrapy вернул {result.returncode}")
        run(
            [
                sys.executable,
                "data/crawl/normalize.py",
                "data/raw/descriptions_daily.jsonl",
                "--prune",
            ]
        )
        log(f"описания докачаны: {len(ids)} карточек")
        return {"step": "descriptions", "fetched": len(ids)}
    except Exception as error:
        log(f"описания не обновлены ({error}) — сборка продолжается")
        return {"step": "descriptions", "error": str(error)[:200]}


def save_status(payload):
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    STATUS.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def previous_run_warning(path=STATUS, snapshots=SNAPSHOTS, today=None):
    """Прошлый прогон упал и снимка за тот день нет — сказать об этом вслух.

    `status.json` писался с 09.12, но его никто не читал: сайт молча показывал
    снимок пятидневной давности. Возраст на странице теперь считает браузер,
    а здесь мы предупреждаем в логе и в статусе нового прогона — пропущенный
    день не должен выглядеть как обычный успешный старт.
    """
    if not path.exists():
        return None
    try:
        previous = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    if previous.get("ok") is not False:
        return None
    day = (previous.get("started") or previous.get("finished") or "")[:10]
    today = today or datetime.now().strftime("%Y-%m-%d")
    if not day or day == today:
        return None
    folder = snapshots / day
    if folder.exists() and any((folder / "raw").glob("*.json")):
        return None
    return f"прошлый прогон {day} не удался, снимка за этот день нет — сайт мог остаться на старой дате"


def main():
    started = time.time()
    rotate(LOG)
    log("=== сборка снимка ===")
    status = {"started": stamp(), "ok": False, "steps": []}
    gap = previous_run_warning()
    if gap:
        log(f"ПРЕДУПРЕЖДЕНИЕ: {gap}")
        status["steps"].append({"step": "previous-status", "warning": gap})

    try:
        pages = collect_market()
        status["steps"].append({"step": "collect", "pages": pages})
        if pages < MIN_PAGES:
            raise RuntimeError(
                f"собрано {pages} страниц из минимум {MIN_PAGES} — снимок неполный"
            )
        log(f"страниц в снимке: {pages}")

        # Второй источник — карьерный сайт Авито. Своего API с этой машины он не
        # отдаёт, поэтому сбор best-effort: sitemap + страницы публикаций. Если
        # сайт ответил не так — день продолжается без обновления этой полки.
        try:
            run([sys.executable, "data/collect_avito.py"])
            status["steps"].append({"step": "avito"})
        except Exception as error:
            log(f"Авито не обновился ({error}) — сборка продолжается")
            status["steps"].append({"step": "avito", "error": str(error)[:200]})
        # Хабр Карьера — второй источник той же полки. Сбор best-effort и по
        # времени дороже Авито (карточки читаются по одной ради текста), но без
        # него полка «Другие источники» уезжает в прошлое, а по правилу проекта
        # она обязана оставаться живой.
        try:
            run([sys.executable, "data/collect_habr.py"])
            status["steps"].append({"step": "habr"})
        except Exception as error:
            log(f"Хабр не обновился ({error}) — сборка продолжается")
            status["steps"].append({"step": "habr", "error": str(error)[:200]})
        # Заметки Z-core — те же Другие источники (GeekJob, Telegram, порталы):
        # полка обязана обновляться и когда сайты недоступны. Шаг best-effort:
        # vault — личный путь, на другой машине его может не быть.
        try:
            since = (datetime.now() - timedelta(days=1)).date().isoformat()
            run([sys.executable, "data/collect_zcore.py", since])
            status["steps"].append({"step": "zcore"})
        except Exception as error:
            log(f"Z-core не обновился ({error}) — сборка продолжается")
            status["steps"].append({"step": "zcore", "error": str(error)[:200]})

        run([sys.executable, "data/build_web.py"])
        # `/eda/` собирает панели из `vacancies.json` (+ `skills.json`), а
        # `eda.json` остаётся каноном для тестов и README. Без этого шага
        # раздел «Аналитика» навсегда остаётся на снимке, которым его собрали
        # вручную.
        run([sys.executable, "data/eda.py"])
        # Контакты живут отдельно от снимка: их собирают research-агенты, но
        # в файл для сборки они попадают здесь, иначе `src/data/contacts.json`
        # расходится с `data/contacts/raw/`.
        run([sys.executable, "scripts/build_contacts.py"])
        # Блок цифр README генерируется из stats.json: без этого шага он отстаёт
        # на один снимок, и `tests/test_readme_stats.py` краснеет — так и было
        # до 13.12, пока блок не поправили руками.
        run([sys.executable, "scripts/readme_stats.py"])
        status["steps"].append({"step": "data"})

        # Описания новых вакансий — до сборки: `prebuild` вставит блоки в заметки,
        # а страница прочитает кэш для `jobPosting`. Ошибка краула не останавливает
        # день: страница вакансии живёт и без описания.
        snapshot, _ = pending_descriptions()
        seeder = seed_descriptions(snapshot)
        if seeder is not None:
            status["steps"].append({"step": "descriptions-seed", "items": seeder})
        snapshot, missing = pending_descriptions()
        status["steps"].append(refresh_descriptions(snapshot, missing))

        # Astro копирует public/assets и рендерит страницы в docs/; prebuild
        # перегенерирует frontmatter заметок вакансий под новый снимок.
        run([BUN, "run", "build"])
        status["steps"].append({"step": "astro"})

        # Коммитим только данные: рабочая копия может содержать недоделанный
        # код, и планировщик не должен тащить его в репозиторий.
        run(
            [
                GIT,
                "add",
                "-A",
                "--",
                "docs",
                "data",
                "public/assets",
                "src/content/vacancies",
                "src/data",
                "README.md",
            ]
        )
        staged = run([GIT, "diff", "--cached", "--name-only"]).stdout.strip()
        if not staged:
            log("данные не изменились — коммит не нужен")
            status["steps"].append({"step": "commit", "skipped": True})
        else:
            message = f"data: снимок {datetime.now().strftime('%Y-%m-%d')}"
            run([GIT, "commit", "-m", message])
            run([GIT, "push", "origin", "HEAD:main"])
            log(f"закоммичено и отправлено: {message}")
            status["steps"].append({"step": "commit", "message": message})

        status["ok"] = True
    except Exception as error:
        log(f"ОШИБКА: {error}")
        status["error"] = str(error)
    finally:
        status["duration"] = round(time.time() - started, 1)
        status["finished"] = stamp()
        save_status(status)
        log(
            f"=== {'готово' if status['ok'] else 'провал'} за {status['duration']} с ==="
        )
    return 0 if status["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
