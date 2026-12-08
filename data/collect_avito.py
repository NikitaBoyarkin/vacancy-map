"""Собирает вакансии направления «Аналитика данных» с карьерного сайта Авито.

Второй источник рядом со снимком hh.ru. Он не входит в рынок: Авито не
публикует вилку, поэтому строки источника не участвуют ни в медианах, ни в
денежных полосах доски — у них своя полка «Другие источники» на `/vacancy/`.

Как собираем. Публичного списка вакансий в HTML нет: `/vacancies/` рисуется
из API, в разметке лежат четыре карточки. Зато sitemap отдаёт все
опубликованные вакансии: `sitemap-iblock-29.xml` содержит адреса направления
`analitika-dannykh`. Каждая страница — Bitrix-HTML: из неё берём заголовок и
строку «Локация».

Описание берём не со страницы: текст объявления карьерный сайт рендерит в
iframe и в HTML не кладёт. Зато тот же iframe ходит в публичную ручку
`/service-ats-public-api/aviwork/v1/publications/<uuid>` (найдена по netlog
headless Chrome), а она отдаёт `content.attributes`: `team_description`,
`responsibilities`, `requirements`, `wishes`, `conditions` — HTML каждого
раздела. Это и есть дословное объявление работодателя, а не наш пересказ.
`service-ats-public-api` на `career-api.avito.ru` с этой машины отвечает 403;
работает именно хост `careers.avito.ru`.

Чего у Авито нет и почему это не ошибка сбора:
  - вилки — сайт её не публикует (`expiresAt` пуст, зарплаты нет);
  - опыта — поле не заполнено; «не указан» не значит «без опыта», поэтому не
    подставляем;
  - даты публикации — берём дату съёмки, а не выдумываем публикацию.

Запуск: python3 data/collect_avito.py [--date 2026-12-08] [--no-description]
Выход:  data/avito/<дата>.json — сырьё источника, его читает `build_web.py`.
"""

import argparse
import html as htmllib
import hashlib
import importlib.util
import json
import re
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "avito"

SOURCE = "career.avito.com"
SITEMAP = "https://career.avito.com/sitemap-iblock-29.xml"
DIRECTION = "/publications/analitika-dannykh/"
API = "https://careers.avito.ru/service-ats-public-api/aviwork/v1/publications"
USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)
# Идентификатор Авито — не hh-шный: публикация опознаётся uuid, а карточке
# нужен стабильный номер для ссылки и ключа. Восьмимиллионный диапазон не
# пересекается с hh (там восьмизначные id заканчиваются на 1xxxxxxx).
ID_BASE = 8_000_000

FORMAT_WORDS = (
    (r"удалённ\w*|удаленн\w*", "удалённо"),
    (r"гибрид\w*", "гибрид"),
    (r"офис\w*", "офис"),
)

# Разделы объявления в том порядке, в каком их читает человек. Ключи — поля
# `content.attributes` публичной ручки; заголовки — наши, потому что в API
# разделы без названий.
SECTIONS = (
    ("team_description", "О команде"),
    ("responsibilities", "Задачи"),
    ("requirements", "Требования"),
    ("wishes", "Будет плюсом"),
    ("conditions", "Условия"),
)


def _normalizer():
    """HTML → Markdown тем же кодом, что нормализует карточки hh.

    Импорт по пути, а не пакетом: `data/crawl/` — отдельный Scrapy-проект, в
    `sys.path` его нет. Модуль импортируется без побочных эффектов (`main`
    под guard).
    """
    path = ROOT / "data" / "crawl" / "normalize.py"
    spec = importlib.util.spec_from_file_location("vacancy_normalize", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


NORMALIZE = _normalizer()


def fetch(url, attempts=3):
    last = None
    for attempt in range(attempts):
        request = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept-Language": "ru-RU,ru;q=0.9",
                "Accept": "text/html,application/xhtml+xml",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=40) as response:
                return response.read().decode("utf-8", "replace")
        except Exception as error:  # таймаут, TLS, 5xx
            last = error
            time.sleep(2 * (attempt + 1))
    raise last


def publication_urls():
    xml = fetch(SITEMAP)
    urls = re.findall(r"<loc>(https://career\.avito\.com[^<]+)</loc>", xml)
    return [url for url in urls if DIRECTION in url]


def stable_id(url):
    slug = url.rstrip("/").rsplit("/", 1)[-1]
    digest = hashlib.md5(slug.encode("utf-8")).hexdigest()
    return ID_BASE + int(digest[:6], 16) % 1_000_000


def location_of(page):
    match = re.search(
        r'page-info__link-label">\s*Локация\s*</span>.*?'
        r'page-info__link-wrap-text">(.*?)</span>',
        page,
        re.DOTALL,
    )
    if not match:
        return ""
    return htmllib.unescape(re.sub(r"\s+", " ", match.group(1))).strip()


def split_location(location):
    """«Москва, удалённая работа или гибрид» → города и форматы.

    Форматы вынимаются словами, города — тем, что осталось; порядок городов
    сохраняется, потому что в карточке он читается как «где эта роль».
    """
    formats = []
    rest = location
    for pattern, label in FORMAT_WORDS:
        if re.search(pattern, rest, re.IGNORECASE):
            formats.append(label)
        rest = re.sub(pattern, " ", rest, flags=re.IGNORECASE)
    rest = re.sub(r"\bили\b|\bи\b", " ", rest, flags=re.IGNORECASE)
    # «удалённая работа» → после вырезания формата остаётся слово «работа»:
    # это не город, и в карточке оно читалось бы как ещё одна локация.
    rest = re.sub(r"\bработ[аыуе]\b", " ", rest, flags=re.IGNORECASE)
    cities = [part.strip(" .") for part in rest.split(",")]
    cities = [city for city in cities if city and len(city) > 2]
    return cities, formats


def parse_publication(url, page):
    title = re.search(r"<title>(.*?)</title>", page, re.DOTALL)
    title = htmllib.unescape(title.group(1)).strip() if title else ""
    location = location_of(page)
    cities, formats = split_location(location)
    return {
        "id": stable_id(url),
        "title": title,
        "company": "Авито",
        "city": ", ".join(cities),
        "workplace": " / ".join(formats) if formats else "не указан",
        "location": location,
        "url": url,
        "source": SOURCE,
    }


def publication_uuid(url):
    return url.rstrip("/").rsplit("/", 1)[-1]


def html_to_blocks(raw):
    """HTML раздела → абзацы и списки. `normalize.html_to_markdown` уже умеет
    списки, жирный и ссылки; здесь Markdown снова режется на блоки, потому что
    страница рендерит их элементами, а не сырой разметкой."""
    markdown = NORMALIZE.html_to_markdown(raw or "").strip()
    blocks, paragraph, items = [], [], []

    def flush_paragraph():
        if paragraph:
            blocks.append({"kind": "p", "text": " ".join(paragraph).strip()})
            paragraph.clear()

    def flush_items():
        if items:
            blocks.append({"kind": "ul", "items": list(items)})
            items.clear()

    for line in markdown.split("\n"):
        line = line.strip()
        if not line:
            flush_paragraph()
            flush_items()
            continue
        if line.startswith("#"):
            flush_paragraph()
            flush_items()
            blocks.append({"kind": "p", "text": line.lstrip("# ").strip()})
            continue
        if re.match(r"^[-*]\s+", line):
            flush_paragraph()
            items.append(re.sub(r"^[-*]\s+", "", line))
            continue
        if items:
            flush_items()
        paragraph.append(line)

    flush_paragraph()
    flush_items()
    return [block for block in blocks if block.get("text") or block.get("items")]


def fetch_description(url):
    """Полный текст объявления из публичной ручки Авито.

    Возвращает `(sections, state)`: `sections` — список `{title, blocks}`,
    `state` — «ok» или «unavailable». Ошибку сети не превращаем в пустое
    описание: страница должна назвать состояние, а не притвориться, что
    объявление короткое.
    """
    endpoint = f"{API}/{publication_uuid(url)}"
    request = urllib.request.Request(
        endpoint,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "Accept-Language": "ru-RU,ru;q=0.9",
            "Referer": "https://careers.avito.ru/",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=40) as response:
            payload = json.loads(response.read())
    except Exception as error:
        print(f"  ! описание {publication_uuid(url)}: {error}")
        return [], "unavailable"

    attributes = (payload.get("content") or {}).get("attributes") or {}
    sections = []
    for key, heading in SECTIONS:
        blocks = html_to_blocks(attributes.get(key))
        if blocks:
            sections.append({"title": heading, "blocks": blocks})
    return sections, ("ok" if sections else "unavailable")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", default=date.today().isoformat())
    parser.add_argument(
        "--no-description",
        action="store_true",
        help="не ходить в ручку описаний (быстрый режим: заголовки и локации)",
    )
    args = parser.parse_args()

    urls = publication_urls()
    print(f"публикаций направления: {len(urls)}")
    items = []
    for url in urls:
        try:
            page = fetch(url)
        except Exception as error:
            print(f"  ! {url}: {error}")
            continue
        item = parse_publication(url, page)
        if not item["title"] or not item["city"]:
            print(f"  ! {url}: не разобрались заголовок или локация")
            continue

        if args.no_description:
            item["description"] = []
            item["description_state"] = "unavailable"
        else:
            sections, state = fetch_description(url)
            item["description"] = sections
            item["description_state"] = state

        items.append(item)
        filled = sum(len(section["blocks"]) for section in item["description"])
        print(
            f"  {item['title'][:55]} | {item['city']} | {item['workplace']} | "
            f"описание: {filled} блоков ({item['description_state']})"
        )
        time.sleep(0.7)

    payload = {
        "source": SOURCE,
        "collected": args.date,
        "direction": "Аналитика данных",
        "items": items,
    }
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{args.date}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    described = sum(1 for item in items if item["description_state"] == "ok")
    print(
        f"готово: {path.relative_to(ROOT)} — {len(items)} вакансий, "
        f"с описанием {described}"
    )


if __name__ == "__main__":
    main()
