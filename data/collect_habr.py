"""Собирает вакансии аналитиков с карьерного сайта Хабра (career.habr.com).

Третий слой сайта рядом со снимком hh.ru и Авито. Не рынок: строки источника
живут своей полкой `/vacancy/` → «Другие источники» и не входят ни в счётчики,
ни в медианы, ни в денежные полосы.

Как собираем. Список — публичный JSON-интерфейс `api/frontend/vacancies`: он
отдаёт заголовок, компанию, грейд, дату и навыки, но **не** отдаёт город и текст.
Текст и город лежат в разметке карточки (`/vacancies/<id>`) в JSON-LD
`JobPosting`: `jobLocation[0].address` (город), `datePosted`, `description` —
дословный HTML объявления. Это и есть объявление работодателя, а не пересказ,
поэтому источник проходит тот же договор, что hh и Авито («Описания вакансий» в
AGENTS.md).

Границы. `q` у Хабра ищет по всему объявлению, а не по заголовку: «аналитик» даёт
413 вакансий, включая «Аналитик 1С» и «Бизнес-аналитик». Поэтому заголовок
фильтруется тем же гейтом рынка, что и снимок hh (`market_title` из
`build_web.py`), плюс отсекаются чужие рынки, которых у Хабра много: 1С/ERP,
системный и бизнес-анализ, HR, риски, закупки. Вилка в источниках не участвует в
медианах, поэтому её наличие или отсутствие на строку не влияет.

Запуск: python3 data/collect_habr.py [--date 2026-12-13] [--no-description] [--pages 20]
Выход:  data/habr/<дата>.json — сырьё источника, его читает `build_web.py`.
"""

import argparse
import html as htmllib
import importlib.util
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "habr"

SOURCE = "career.habr.com"
LIST_API = "https://career.habr.com/api/frontend/vacancies"
CARD = "https://career.habr.com/vacancies/{id}"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

# Запросы списка. Два, а не сорок: `q` у Хабра — полнотекстовый поиск, и русское
# слово «аналитик» с английским «analyst» накрывает заголовки рынка; дальше
# работает фильтр названия.
QUERIES = ("аналитик", "analyst")

# Чужие рынки, которые полнотекстовый поиск приносит вместе с аналитикой.
# Список шире, чем у снимка hh: у Хабра рядом с продуктовой аналитикой стоят
# аптеки, сырьё, клинические исследования, DWH-разработка и безопасность, и без
# отсева полка «Другие источники» перестаёт быть про аналитику продукта. Роли,
# которые пишут через «инженер» или «разработчик» (Analytics engineer, BI-инженер),
# здесь тоже отсекаются: на hh они в рынке, а на полке источника важнее, чтобы
# карточка не оказалась вакансией разработчика.
FOREIGN_TITLE = re.compile(
    r"1с|1c|erp|sap|системн|бизнес-?\s?аналит|business analyst|system analyst|"
    r"разработчик|developer|\bengineer|инженер|архитектор|architect|security|"
    r"безопасн|тестир|\bqa\b|devops|dynamics|bitrix|битрикс|big data|dwh|кхд|etl|"
    r"\bml\b|ai/ml|машинн|нейросет|"
    r"hr|кадр|риск|взыскан|закуп|снабж|логист|финанс|страх|бухгалт|налот|"
    r"академическ|\bsoc\b|тендер|маркетплейс|аудитор|эконом|"
    r"аптек|провизор|сыр|медицин|клинич|лаборатор|химик|эколог|биолог",
    re.IGNORECASE,
)

# Разделы описания: заголовок h2/h3 открывает новый, абзацы и списки идут в него.
SECTION_TAGS = ("h2", "h3", "h4")
BLOCK_TAGS = ("p", "li", "blockquote")


def load_build_web():
    """Гейт названия — один на проект: рынок и источник не должны разойтись."""
    spec = importlib.util.spec_from_file_location(
        "build_web", ROOT / "data" / "build_web.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def fetch(url, accept="application/json", attempts=3):
    last = None
    for attempt in range(attempts):
        try:
            request = urllib.request.Request(
                url, headers={"User-Agent": USER_AGENT, "Accept": accept}
            )
            with urllib.request.urlopen(request, timeout=40) as response:
                return response.read().decode("utf-8", "replace")
        except Exception as error:  # URLError, таймаут, обрыв TLS
            last = error
            if attempt < attempts - 1:
                time.sleep(2 * (attempt + 1))
    raise last


def plain(value):
    text = re.sub(r"<[^>]+>", " ", value or "")
    return re.sub(r"\s+", " ", htmllib.unescape(text)).strip()


class Sections(HTMLParser):
    """HTML объявления → разделы `{title, blocks}` в том же виде, что у Авито."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.sections = []
        self.title = "Об объявлении"
        self._buffer = []
        self._kind = None
        self._list = None

    def _flush(self):
        text = re.sub(r"\s+", " ", " ".join(self._buffer)).strip()
        self._buffer = []
        if not text:
            return
        if self._kind == "li" and self._list is not None:
            self._list.append(text)
        elif self._kind == "ul" and self._list:
            self.sections.append(
                {
                    "title": self.title,
                    "blocks": [{"kind": "ul", "items": list(self._list)}],
                }
            )
            self._list = None
        else:
            self.sections.append(
                {"title": self.title, "blocks": [{"kind": "p", "text": text}]}
            )
        self._kind = None

    def handle_starttag(self, tag, attrs):
        if tag in SECTION_TAGS:
            self._flush()
            self._pending_title = True
        elif tag in ("ul", "ol"):
            self._flush()
            self._list = []
        elif tag == "li":
            self._flush()
            self._kind = "li"
        elif tag in BLOCK_TAGS:
            self._flush()
            self._kind = "p"

    def handle_endtag(self, tag):
        if tag in SECTION_TAGS:
            if getattr(self, "_pending_title", False):
                title = re.sub(r"\s+", " ", " ".join(self._buffer)).strip()
                self._buffer = []
                self._pending_title = False
                if title and title != self.title:
                    self.title = title
        elif tag in ("ul", "ol"):
            self._flush()
            if self._list:
                self.sections.append(
                    {
                        "title": self.title,
                        "blocks": [{"kind": "ul", "items": list(self._list)}],
                    }
                )
            self._list = None
        elif tag in BLOCK_TAGS:
            self._flush()

    def handle_data(self, data):
        if data.strip():
            self._buffer.append(data)


def sections_of(markup):
    parser = Sections()
    parser.feed(markup or "")
    parser.close()
    merged = []
    for section in parser.sections:
        if merged and merged[-1]["title"] == section["title"]:
            merged[-1]["blocks"].extend(section["blocks"])
        else:
            merged.append(section)
    return [section for section in merged if section["blocks"]]


def job_posting(markup):
    match = re.search(
        r'<script type="application/ld\+json">(.*?)</script>', markup, re.S
    )
    if not match:
        return None
    try:
        payload = json.loads(match.group(1))
    except json.JSONDecodeError:
        return None
    return payload if payload.get("@type") == "JobPosting" else None


def city_of(posting):
    places = posting.get("jobLocation") or []
    names = []
    for place in places if isinstance(places, list) else [places]:
        address = place.get("address") if isinstance(place, dict) else None
        if isinstance(address, dict):
            address = address.get("addressLocality") or address.get("address")
        if isinstance(address, str) and address.strip():
            names.append(address.strip())
    # Несколько городов — перечисление: карточка не должна выбрать один за автора.
    return ", ".join(dict.fromkeys(names))


def collect_list(build_web, pages_limit):
    seen = {}
    for query in QUERIES:
        page = 1
        while page <= pages_limit:
            url = f"{LIST_API}?q={urllib.parse.quote(query)}&type=all&page={page}"
            payload = json.loads(fetch(url))
            items = payload.get("list") or []
            for item in items:
                title = item.get("title") or ""
                if not build_web.market_title(title, build_web.GATE_CANONICAL):
                    continue
                if FOREIGN_TITLE.search(title):
                    continue
                seen.setdefault(item["id"], item)
            meta = payload.get("meta") or {}
            if page >= (meta.get("totalPages") or 1):
                break
            page += 1
            time.sleep(0.9)
        time.sleep(0.9)
    return list(seen.values())


def collect_detail(vacancy_id):
    markup = fetch(CARD.format(id=vacancy_id), accept="text/html")
    posting = job_posting(markup)
    if not posting:
        return None
    return {
        "city": city_of(posting),
        "published": (posting.get("datePosted") or "")[:10],
        "sections": sections_of(posting.get("description") or ""),
        "valid_through": (posting.get("validThrough") or "")[:10],
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", default=date.today().isoformat())
    parser.add_argument(
        "--pages", type=int, default=20, help="страниц списка на запрос"
    )
    parser.add_argument("--no-description", action="store_true")
    args = parser.parse_args()

    build_web = load_build_web()
    today = args.date
    listed = collect_list(build_web, args.pages)
    print(f"список: {len(listed)} вакансий по названию")

    items = []
    unavailable = expired = 0
    for index, row in enumerate(sorted(listed, key=lambda item: item["id"]), start=1):
        detail = None if args.no_description else collect_detail(row["id"])
        if detail and detail["valid_through"] and detail["valid_through"] < today:
            expired += 1
            continue
        city = (detail or {}).get("city") or ""
        sections = (detail or {}).get("sections") or []
        if not sections:
            unavailable += 1
        company = row.get("company") or {}
        items.append(
            {
                "id": row["id"],
                "title": row.get("title") or "",
                "company": (company.get("title") or "").strip(),
                "city": city,
                "workplace": "удалённо" if row.get("remoteWork") else "не указан",
                "location": city,
                "url": CARD.format(id=row["id"]),
                "source": SOURCE,
                "published": (detail or {}).get("published")
                or (row.get("publishedDate") or {}).get("date", "")[:10],
                "description": sections,
                "description_state": "ok" if sections else "unavailable",
            }
        )
        print(
            f"  {index}/{len(listed)} {items[-1]['title'][:52]} | {items[-1]['city'] or '—'} | "
            f"описание: {'ok' if sections else 'нет'}"
        )
        if not args.no_description:
            time.sleep(0.7)

    OUT.mkdir(parents=True, exist_ok=True)
    target = OUT / f"{args.date}.json"
    target.write_text(
        json.dumps(
            {
                "source": SOURCE,
                "collected": args.date,
                "query": list(QUERIES),
                "items": items,
            },
            ensure_ascii=False,
            indent=1,
        ),
        encoding="utf-8",
    )
    print(
        f"готово: {target.relative_to(ROOT)} — {len(items)} вакансий, "
        f"без описания {unavailable}, снято с публикации {expired}"
    )


if __name__ == "__main__":
    main()
