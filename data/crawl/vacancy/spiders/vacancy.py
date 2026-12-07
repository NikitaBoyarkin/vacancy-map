"""Спайдер карточек hh.ru: описание вакансии, навыки, заголовок.

Описание живёт только в карточке — `data/collect.py` парсит выдачу, где его нет.
API (`api.hh.ru/vacancies/{id}`) с этой машины отвечает 403, поэтому единственный
рабочий путь — SSR-разметка страницы `/vacancy/{id}`: описание лежит в
`<div itemprop="description" data-qa="vacancy-description">`, навыки — в
`[data-qa="skills-element"]`.

`robots.txt` hh для `User-agent: *` запрещает только адреса с query-строкой,
поэтому `ROBOTSTXT_OBEY` остаётся включённым и карточки берутся честно.

Список id берётся из снимка (`public/assets/vacancies.json`), а не из выдачи
hh: спайдер ходит ровно по тому множеству вакансий, которое уже на сайте.

Режимы (параметры `-a`):

    scrapy crawl vacancy -a sample=25     # пилот: 25 стратифицированных по роль×город
    scrapy crawl vacancy -a all=1         # весь снимок
    scrapy crawl vacancy -a ids=1,2,3     # конкретные id
"""

import json
from datetime import date
from pathlib import Path

import scrapy
from scrapy.exceptions import CloseSpider

ROOT = Path(__file__).resolve().parents[4]
MARKET = ROOT / "public" / "assets" / "vacancies.json"
CARD = "https://hh.ru/vacancy/{}"

# Индексы компактного кортежа снимка — см. `data/build_web.py`.
T_ID, T_NAME, T_CITY, _, _, T_COMPANY, T_FROM, T_TO = 0, 1, 2, 3, 4, 5, 6, 7
T_ROLE, T_EXP = 13, 14


def load_market():
    """Снимок → (дата, строки). Формат кортежей читается так же, как в `scripts/vacancy-notes.ts`."""
    if not MARKET.exists():
        raise SystemExit(
            f"нет каталога снимка: {MARKET} — сначала bun run build или data/build_web.py"
        )
    web = json.loads(MARKET.read_text(encoding="utf-8"))
    roles, cities, experience = web["roles"], web["cities"], web["experience"]
    rows = [
        {
            "id": v[T_ID],
            "title": (v[T_NAME] or "").strip(),
            "city": cities[v[T_CITY]][0],
            "company": (v[T_COMPANY] or "").strip(),
            "salary": v[T_FROM] is not None or v[T_TO] is not None,
            "role": roles[v[T_ROLE]],
            "exp": experience[v[T_EXP]],
        }
        for v in web["vacancies"]
    ]
    return web["generated"], rows


def stratified(rows, sample):
    """Пилот не должен повторять один шаблон: берём по одной вакансии на пару
    роль×город, потом добираем те, у кого вилки нет, — иначе пилот подтвердит
    «салари хорошо парсится», а половина рынка так и останется непроверенной.

    Обход идёт раундами по ролям: первый раунд — по одной вакансии каждой роли
    из первого города, второй — из второго города и так далее. Сортировка
    «ключ = (роль, город)» давала 25 вакансий одной роли: роли в ключе идут
    первыми, и до второй роли раунд просто не доходил.
    """
    by_role = {}
    for row in rows:
        by_role.setdefault(row["role"], {}).setdefault(row["city"], []).append(row)

    picked, seen = [], set()

    def take(row):
        if row["id"] in seen or len(picked) >= sample:
            return
        picked.append(row)
        seen.add(row["id"])

    roles = sorted(by_role)
    cities = {role: sorted(by_role[role]) for role in roles}
    for depth in range(max(len(cities[role]) for role in roles)):
        for role in roles:
            if depth < len(cities[role]):
                take(by_role[role][cities[role][depth]][0])
        if len(picked) >= sample:
            break

    for row in rows:
        if len(picked) >= sample:
            break
        if not row["salary"]:
            take(row)

    for row in sorted(rows, key=lambda r: r["id"]):
        take(row)

    return picked[:sample]


class VacancySpider(scrapy.Spider):
    name = "vacancy"
    allowed_domains = ["hh.ru"]

    def __init__(self, ids="", sample=0, all=0, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.snapshot, rows = load_market()
        # Сколько карточек подряд hh отдал капчей. Три подряд — это уже блокировка
        # по IP, а не случайный редирект: продолжать значит долбить закрытую дверь
        # и удлинять срок блокировки.
        self.blocked = 0
        if ids:
            wanted = [int(value) for value in str(ids).split(",") if value.strip()]
            by_id = {row["id"]: row for row in rows}
            missing = [vid for vid in wanted if vid not in by_id]
            if missing:
                raise SystemExit(f"этих id нет в снимке {self.snapshot}: {missing}")
            targets = [by_id[vid] for vid in wanted]
        elif all:
            targets = rows
        else:
            targets = stratified(rows, int(sample) or 25)
        self.targets = targets
        self.logger.info(
            "снимок %s: %s карточек из %s", self.snapshot, len(targets), len(rows)
        )

    async def start(self):
        for row in self.targets:
            yield scrapy.Request(
                CARD.format(row["id"]),
                callback=self.parse,
                errback=self.error,
                cb_kwargs={"vid": row["id"]},
                dont_filter=True,
                # 404/410 — это «вакансию сняли», а не сбой краула: состояние
                # должно попасть в датасет, иначе страница тихо останется без секции.
                meta={"handle_httpstatus_list": [403, 404, 410]},
            )

    def parse(self, response, vid):
        block = response.css('[data-qa="vacancy-description"]')
        title = (
            response.css('h1[data-qa="vacancy-title"]::text').get(default="").strip()
        )
        # Карточка доехала: серия блокировок прервана.
        self.blocked = 0
        skills = [
            value.strip()
            for value in response.css('[data-qa="skills-element"]')
            .xpath("string(.)")
            .getall()
            if value.strip()
        ]
        # Внутренние узлы, а не `.get()`: обёртку разбирает нормализатор, и ей не
        # нужно разбираться, что это был за тег.
        description = "".join(block.xpath("node()").getall()) if block else ""
        yield {
            "id": vid,
            "url": CARD.format(vid),
            "status": response.status,
            "fetched": date.today().isoformat(),
            "snapshot": self.snapshot,
            "title": title,
            "skills": skills,
            "state": "ok" if description.strip() and title else "unavailable",
            "description_html": description or None,
        }

    def error(self, failure):
        """Ошибка — это не всегда сеть. hh на всплеск запросов отвечает редиректом
        на `/account/captcha`, а его `robots.txt` запрещает, поэтому Scrapy
        приносит сюда `IgnoreRequest('Forbidden by robots.txt')`. Настоящая
        причина — капча, и от неё зависит, повторять ли запрос завтра."""
        vid = failure.request.cb_kwargs.get("vid")
        blocked = "/account/captcha" in failure.request.url
        if blocked:
            self.blocked += 1
        yield {
            "id": vid,
            "url": CARD.format(vid) if vid else failure.request.url,
            "status": None,
            "fetched": date.today().isoformat(),
            "snapshot": self.snapshot,
            "title": "",
            "skills": [],
            "state": "blocked" if blocked else "error",
            "error": "hh.ru: captcha redirect"
            if blocked
            else repr(failure.value)[:300],
            "description_html": None,
        }
        if blocked and self.blocked >= 3:
            raise CloseSpider(
                "hh.ru отдаёт капчу подряд — краул остановлен, повтори позже"
            )
