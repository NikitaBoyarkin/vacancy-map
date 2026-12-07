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
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LOG = Path.home() / "Library" / "Logs" / "vacancy-map.log"
STATE_DIR = Path.home() / "Library" / "Application Support" / "vacancy-map"
STATUS = STATE_DIR / "status.json"
GIT = "/usr/bin/git"
# cron has a minimal PATH, so the browser-less site build is invoked by absolute path.
BUN = str(Path.home() / ".bun" / "bin" / "bun")
MIN_PAGES = 5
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
    snapshot = ROOT / "data" / "snapshots" / datetime.now().strftime("%Y-%m-%d") / "raw"
    return len(list(snapshot.glob("*.json"))) if snapshot.exists() else 0


def save_status(payload):
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    STATUS.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8"
    )


def main():
    started = time.time()
    rotate(LOG)
    log("=== сборка снимка ===")
    status = {"started": stamp(), "ok": False, "steps": []}

    try:
        run([sys.executable, "data/collect.py", "--pages", "18"])
        pages = pages_collected()
        status["steps"].append({"step": "collect", "pages": pages})
        if pages < MIN_PAGES:
            raise RuntimeError(
                f"собрано {pages} страниц из минимум {MIN_PAGES} — снимок неполный"
            )
        log(f"страниц в снимке: {pages}")

        run([sys.executable, "data/build_web.py"])
        # `/eda/` собирает панели из `vacancies.json` (+ `skills.json`), а
        # `eda.json` остаётся каноном для тестов и README. Без этого шага
        # раздел «Аналитика» навсегда остаётся на снимке, которым его собрали
        # вручную.
        run([sys.executable, "data/eda.py"])
        # Стенд карты (`design-plans/d3-map/map.html`) вшивает снимок в HTML.
        # Без пересборки он навсегда остаётся на дате, когда его собрали
        # вручную, и `tests/test_map_stand.py` ловит именно это расхождение.
        run([sys.executable, "design-plans/d3-map/build_map.py"])
        # Контакты живут отдельно от снимка: их собирают research-агенты, но
        # в файл для сборки они попадают здесь, иначе `src/data/contacts.json`
        # расходится с `data/contacts/raw/`.
        run([sys.executable, "scripts/build_contacts.py"])
        status["steps"].append({"step": "data"})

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
                # Только сгенерированный артефакт: шаблон стенда — код, и
                # планировщик не должен тащить недоделанную правку в репозиторий.
                "design-plans/d3-map/map.html",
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
