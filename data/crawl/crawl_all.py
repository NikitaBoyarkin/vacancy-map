"""Докачивает описания вакансий порциями с паузами, продолжая с того места, где
остановился прошлый прогон.

Зачем не один прогон: hh отвечает капчей на всплеск. 723 карточки подряд с
задержкой 0.35 с дали 102 успеха и 621 редирект на `/account/captcha`. Порции
по 50 с паузами держат темп, при котором карточки отдаются, а прогресс
сохраняется после каждой порции — прерванный краул не начинается заново.

Что считается «уже есть»: запись в `data/descriptions/<снимок>.json` со
стоянием `ok` или `unavailable`. `unavailable` — это проверенный факт (карточки
нет), его повторять незачем; `blocked`/`error` в кэш не пишутся вовсе
(`normalize.py`), поэтому такие вакансии остаются в очереди.

Запуск:
    cd data/crawl && uv run python crawl_all.py                 # докачать всё
    cd data/crawl && uv run python crawl_all.py --chunk 40 --pause 180
    cd data/crawl && uv run python crawl_all.py --ids 1,2,3     # конкретные
"""

import argparse
import json
import subprocess
import sys
import time
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MARKET = ROOT / "public" / "assets" / "vacancies.json"
CACHE = ROOT / "data" / "descriptions"
RAW = ROOT / "data" / "raw"
CRAWL = ROOT / "data" / "crawl"


def market():
    web = json.loads(MARKET.read_text(encoding="utf-8"))
    return web["generated"], [str(row[0]) for row in web["vacancies"]]


def done_ids(snapshot):
    file = CACHE / f"{snapshot}.json"
    if not file.exists():
        return set()
    items = json.loads(file.read_text(encoding="utf-8")).get("items", {})
    return {
        vid for vid, item in items.items() if item.get("state") in ("ok", "unavailable")
    }


def chunks(items, size):
    for start in range(0, len(items), size):
        yield items[start : start + size]


def run_chunk(ids, index):
    output = RAW / f"descriptions_chunk_{index:03d}.jsonl"
    command = [
        "uv",
        "run",
        "scrapy",
        "crawl",
        "vacancy",
        "-a",
        f"ids={','.join(ids)}",
        "-O",
        str(output) + ":jsonl",
        "-s",
        "LOG_LEVEL=WARNING",
    ]
    started = time.time()
    result = subprocess.run(command, cwd=CRAWL, capture_output=True, text=True)
    if result.returncode != 0:
        print((result.stderr or result.stdout)[-800:])
    rows = []
    if output.exists():
        # `split("\n")`, а не `splitlines()`: в описаниях hh встречается U+2028
        # (LINE SEPARATOR), и `splitlines()` режет по нему строку JSONL пополам —
        # `json.loads` падает «Unterminated string» на ровном месте.
        rows = [
            json.loads(line)
            for line in output.read_text(encoding="utf-8").split("\n")
            if line.strip()
        ]
    subprocess.run(
        [sys.executable, "data/crawl/normalize.py", str(output)],
        cwd=ROOT,
        capture_output=True,
        text=True,
    )
    counts = {}
    for row in rows:
        counts[row.get("state", "?")] = counts.get(row.get("state", "?"), 0) + 1
    return counts, round(time.time() - started, 1), output


def main():
    parser = argparse.ArgumentParser(description="Докачка описаний порциями с паузами")
    parser.add_argument("--chunk", type=int, default=50, help="карточек за порцию")
    parser.add_argument(
        "--pause", type=int, default=150, help="пауза между порциями, секунды"
    )
    parser.add_argument(
        "--max-chunks", type=int, default=0, help="0 — докачивать до конца"
    )
    parser.add_argument(
        "--ids", help="конкретные id через запятую (без очереди и пауз)"
    )
    parser.add_argument(
        "--stop-after-blocks",
        type=int,
        default=2,
        help="выйти, если столько порций подряд ушли в капчу без единого ok",
    )
    args = parser.parse_args()

    snapshot, all_ids = market()
    if args.ids:
        wanted = [value.strip() for value in args.ids.split(",") if value.strip()]
        queue = [vid for vid in wanted if vid in set(all_ids)]
    else:
        have = done_ids(snapshot)
        queue = [vid for vid in all_ids if vid not in have]

    if not queue:
        print(
            f"снимок {snapshot}: описания есть у всех {len(all_ids)} вакансий — докачивать нечего"
        )
        return 0

    print(
        f"снимок {snapshot}: готово {len(all_ids) - len(queue)} из {len(all_ids)}, в очереди {len(queue)}"
    )
    print(f"порция {args.chunk}, пауза {args.pause} с\n")

    dry_chunks = 0
    processed = 0
    for index, chunk in enumerate(chunks(queue, args.chunk), start=1):
        counts, seconds, output = run_chunk(chunk, index)
        ok = counts.get("ok", 0)
        blocked = counts.get("blocked", 0)
        failed = counts.get("error", 0) + counts.get("unavailable", 0)
        processed += len(chunk)
        print(
            f"[{index:02d}] {len(chunk):>3} карточек за {seconds:>6.1f} с: "
            f"ok {ok}, капча {blocked}, недоступно/ошибки {failed} "
            f"→ {output.relative_to(ROOT)}"
        )
        dry_chunks = dry_chunks + 1 if ok == 0 and blocked else 0
        if dry_chunks >= args.stop_after_blocks:
            print(
                f"\nстоп: {dry_chunks} порции подряд без единой карточки — hh держит "
                f"блокировку. Прогресс сохранён, повтори позже."
            )
            return 2
        if args.max_chunks and index >= args.max_chunks:
            print(f"\nостановлено по --max-chunks {args.max_chunks}")
            return 0
        if index * args.chunk < len(queue) and args.pause:
            print(f"    пауза {args.pause} с\n", flush=True)
            time.sleep(args.pause)

    print(
        f"\nготово: обработано {processed} карточек, снимок {snapshot}, дата {date.today().isoformat()}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
