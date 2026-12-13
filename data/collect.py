"""Собирает снимок рынка аналитиков с hh.ru в data/snapshots/<дата>/.

Один канонический запрос (объединение через OR): так выдача дедуплицируется
на стороне hh, и карта, срезы и график считаются по одному и тому же
множеству вакансий. Восемь базовых формулировок покрывают продуктовую и
дата-аналитику, смежные — маркетинг, growth, CJM, BI и лидов аналитики.

hh.ru отдаёт страницу поиска как HTML с полным JSON выдачи внутри
`<template id="HH-Lux-InitialState">`: area, адрес с координатами, вилка,
компания, формат работы. Ни OAuth, ни API-ключ не нужны.

Вместе со страницами сохраняется поток: сколько открытых вакансий
опубликовано за последние 1, 3, 7 и 30 дней (search_period). Это второй
срез — возраст рынка, он не зависит от порядка выдачи.

Граница выдачи, замер 2026-12-07. OR-запрос hh отдаёт не полное объединение
формулировок, а ранжированную выборку: `totalResults = 729` и столько же
строк в 15 страницах, притом что каждая формулировка по отдельности находит
вакансии, в эту выборку не попавшие (93 id из первых страниц всех 40
формулировок отсутствовали в снимке; в рынке из них ~15, остальное — чужая
выборка). Отсюда два следствия: «больше вакансий» — это новая формулировка, а
не страница выдачи; и добирать по формулировкам вручную нельзя, потому что
лемматизация hh тянет чужой рынок (`reporting analyst` → «отчётность»).

Запуск: python data/collect.py [--pages 36] [--date 2026-11-24] [--fresh]
Повторный запуск пропускает уже сохранённые страницы.
"""

import argparse
import html as htmllib
import json
import random
import time
import urllib.parse
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SNAPSHOTS = ROOT / "data" / "snapshots"
AREAS = ROOT / "data" / "geo" / "areas.json"

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

# Канонический запрос: продуктовая и дата-аналитика. Системных и бизнес-
# аналитиков сюда не берём: они составляют две трети рынка «аналитиков»
# и утопили бы продуктовый срез.
BASE_TERMS = (
    "продуктовый аналитик",
    "аналитик данных",
    "product analyst",
    "data analyst",
    "аналитик продукта",
    "BI аналитик",
    "веб-аналитик",
    "продуктовый аналитик данных",
)
# Смежные роли, которые хаб вакансий ведёт отдельно, а базовый запрос
# пропускал: маркетинг и growth, CJM и клиентский опыт, BI-разработка,
# лиды продуктовой аналитики, англоязычные варианты названий.
ADJACENT_TERMS = (
    "маркетинговый аналитик",
    "marketing analyst",
    "marketing data analyst",
    "аналитик маркетинга",
    "маркетинг-аналитик",
    "growth analyst",
    "аналитик роста",
    "cjm аналитик",
    "аналитик клиентского опыта",
    "BI-аналитик",
    "BI-разработчик",
    "BI разработчик",
    "BI analyst",
    "аналитик BI",
    "руководитель продуктовой аналитики",
    "лид продуктовой аналитики",
    "team lead product analytics",
    "head of product analytics",
    "product data analyst",
    "web analyst",
)
# Третий проход по названиям: то, что базовый и смежный списки пропускали,
# хотя рынок тот же. Замер 2026-12-07 по каждой формулировке отдельно показал,
# что запрос выбран до конца (708 результатов при 15 страницах выдачи), поэтому
# «больше вакансий» — это только закрытие дыр в заголовках, а не глубина выдачи.
# Крупнейшая дыра — мобильная аналитика: 12 вакансий с таким названием не
# попадали ни в один список, хотя это продуктовый срез. Остальное — англоязычные
# формы, которые уже есть по-русски (BI-разработчик, аналитик клиентского опыта,
# маркетинговый аналитик), и роли-метрики. Системные и бизнес-аналитики сюда
# по-прежнему не входят: это другой рынок.
TITLE_GAP_TERMS = (
    "аналитик мобильной аналитики",
    "аналитик мобильных приложений",
    "mobile analyst",
    "product analytics",
    "monetization analyst",
    "advertising analyst",
    "customer analyst",
    "insights analyst",
    "reporting analyst",
    "BI developer",
)
# Четвёртый проход, замер 2026-12-07: две формулировки, которые пропускали
# вакансии того же рынка, но с другими словами в заголовке. `фуллстек-аналитик` —
# A/B + SQL + дашборды в одном человеке (Правительство Москвы, ГКУ Инфогород);
# `аналитик a/b` — те же продуктовые аналитики, у которых в названии стоит метод,
# а не роль (X5, Вкусно — и точка, AliExpress). Обе формулировки дают вакансии,
# которых OR-запрос без них не находил: по отдельности hh отдаёт 4 и 4.
TITLE_GAP_TERMS_2 = (
    "фуллстек-аналитик",
    "аналитик a/b",
)
# Пятый проход, замер 2026-12-08: лид-роли. Хаб вакансий ведёт их отдельной
# полкой («Лид продуктовой аналитики», «Руководитель команды аналитики»), а
# базовый запрос ловил только «руководитель продуктовой аналитики» — без
# слова «группа», «направление» и без английских форм. Отдельным запросом, а
# не добавкой к каноническому OR: у hh обрезка ~730 строк на сложный запрос, и
# восемь новых формулировок в общей скобке сдвинули бы ранжированную выборку,
# выкинув из неё столько же случайных строк. Здесь сбор аддитивный: снимок
# складывает канонический запрос и лид-запрос, `build_web.py` склеивает по id.
# Шум лид-среза (1С, финансы, закупки, «руководитель отдела аналитики
# недвижимости») отсекает гейт `market_title` в `build_web.py`: лид-роль
# попадает в рынок, только если в названии есть продуктовая или дата-ось.
LEAD_TERMS = (
    "руководитель аналитики",
    "руководитель отдела аналитики",
    "руководитель направления аналитики",
    "руководитель группы аналитиков",
    "тимлид аналитики",
    "team lead аналитики",
    "head of analytics",
    "директор по аналитике",
)
# Шестой проход, замер 2026-12-13: та же роль под другим словом. Выдача выбрана до
# дна: объединение четырёх групповых запросов (BASE / ADJACENT / TITLE_GAP /
# TITLE_GAP_2) по отдельности плюс лид-запрос дало ровно те же 807 id, что и
# канонический OR с лид-срезом, — ноль потерь. Поэтому «больше вакансий» здесь уже не глубина и не страницы, а
# только формулировки, которых нет ни в одном списке. Замер по 45 кандидатам
# (2026-12-13; база сравнения — канонический и лид-запрос, снятые в тот же день,
# иначе свежесть выглядит как дыра) оставил три семейства, где роль та же, а слово
# другое: клиентский опыт в латинской записи (CX), программы лояльности по-русски
# (в списке была только английская форма `product analyst in loyalty programs`) и
# современное название BI-разработчика — `analytics engineer`.
#
# Отклонены тем же замером: это другой рынок, а не другая запись (результатов по
# формулировке / почему не берём):
#   аналитик-разработчик      36 — 1С, ERP и SAP-программирование: продуктовых
#                                  гибридов в выдаче единицы, остальное разработка
#   аналитик DWH              23 — аналитик хранилища, а не продукта: в выдаче
#                                  «Аналитик DWH (Middle+/Senior)», Data Governance
#                                  и «Системный аналитик DWH / КХД»
#   специалист по аналитике   93 — НСИ, управление рисками, ценообразование
#   антифрод-аналитик         10 — риск-аналитика
#   аналитик по стратегии      7 — корпоративная стратегия, не продукт
#   аналитик ценообразования   6 — коммерческое ценообразование и запасы
#   дата аналитик / data аналитик (229) — 0 новых: лемматизация hh уже сводит их
#                                  к «аналитик данных»
#   «ведущий/старший аналитик» без роли (277) — 90 новых названий, но это грейд без
#                                  оси: в рынке ~5, а нужен второй гейт и правка
#                                  `/changes/`. Не берём.
#
# Как и лид-роли, идут отдельным запросом (`z…` в raw/), а не добавкой к
# каноническому OR: у hh обрезка ~730 строк на сложный запрос, и шесть новых
# формулировок в общей скобке выдвинули бы из выборки столько же случайных строк.
# Гейт — `market_title(..., "gap")` в `build_web.py`: заголовок аналитика входит,
# управленческая форма без продуктовой или дата-оси — нет (её собирает лид-группа).
GAP_TERMS = (
    "cx аналитик",
    "аналитик лояльности",
    "аналитик программ лояльности",
    "analytics engineer",
    "data analytics engineer",
    "bi engineer",
)
# Проверены и отклонены тем же замером — не потому, что мало вакансий, а потому
# что выборка чужая (заголовков с формулировкой / из них в рынке):
#   аналитик маркетплейсов  58 / ~0  — менеджеры-аналитики по продажам на WB/Ozon
#   crm аналитик            30 / ~2  — системные и бизнес-аналитики CRM (Bitrix24)
#   аналитик эффективности  20 / 0   — процессные, SFE, транспортная эффективность
#   e-commerce аналитик     18 / ~3  — системные аналитики e-commerce и 1С
#   аналитик рекламы        14 / ~2  — менеджеры по рекламе, а не аналитики
# Добавить их — значит сдвинуть медианы рынка вниз чужими вакансиями и
# противоречить определению рынка в README («системных и бизнес-аналитиков не
# берём»). Поэтому в запрос они не входят.
TERMS = BASE_TERMS + ADJACENT_TERMS + TITLE_GAP_TERMS + TITLE_GAP_TERMS_2
QUERY = "(" + " OR ".join(f'"{term}"' for term in TERMS) + ")"
LEAD_QUERY = "(" + " OR ".join(f'"{term}"' for term in LEAD_TERMS) + ")"
GAP_QUERY = "(" + " OR ".join(f'"{term}"' for term in GAP_TERMS) + ")"
PERIODS = [1, 3, 7, 30]
AREA_RUSSIA = 113
PER_PAGE = 50


def fetch_json_state(url):
    request = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept-Language": "ru-RU,ru;q=0.9,en;q=0.8",
            "Accept": "text/html,application/xhtml+xml",
        },
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        page_html = response.read().decode("utf-8", "replace")
    marker = 'id="HH-Lux-InitialState"'
    start = page_html.find(marker)
    if start < 0:
        return None
    body = page_html.find(">", start) + 1
    end = page_html.find("</template>", body)
    if end < 0:
        return None
    return (
        json.loads(htmllib.unescape(page_html[body:end])).get("vacancySearchResult")
        or {}
    )


def fetch_with_retry(url, attempts=4):
    """Сеть под cron отваливается целыми днями: DNS успевает не подняться к
    моменту запуска. Три повтора с ростом паузы переживают такой провал,
    не превращая снимок в пустой каталог.
    """
    last = None
    for attempt in range(attempts):
        try:
            return fetch_json_state(url)
        except Exception as error:  # URLError, таймаут, обрыв TLS
            last = error
            if attempt < attempts - 1:
                time.sleep(2 * (attempt + 1) + random.random())
    raise last


def search_url(page=None, period=None, text=None):
    params = {
        "text": text or QUERY,
        "search_field": "name",
        "area": AREA_RUSSIA,
        "items_on_page": PER_PAGE,
    }
    if page is not None:
        params["page"] = page
        params["order_by"] = "publication_time"
    if period is not None:
        params["search_period"] = period
    return "https://hh.ru/search/vacancy?" + urllib.parse.urlencode(params)


def flatten(node):
    """{"$": "..."} -> "..."; {"@id": 1, "name": "x"} -> оба поля."""
    if isinstance(node, dict):
        if "$" in node:
            return node["$"]
        out = {}
        for key, value in node.items():
            if key.startswith("@"):
                out[key[1:]] = value
            else:
                out[key] = flatten(value)
        return out
    if isinstance(node, list):
        return [flatten(item) for item in node]
    return node


def plain(value):
    if isinstance(value, list):
        return plain(value[0]) if value else None
    if isinstance(value, dict):
        return value.get("$") or value.get("name") or value.get("id")
    return value


def parse_vacancy(item):
    area = flatten(item.get("area") or {})
    address = flatten(item.get("address") or {})
    company = flatten(item.get("company") or {})
    links = flatten(item.get("links") or {})
    comp = item.get("compensation") or {}
    marker = address.get("marker") or {}

    formats = []
    for entry in item.get("workFormats") or []:
        formats.extend(entry.get("workFormatsElement") or [])

    published = item.get("publicationTime") or {}
    if isinstance(published, dict):
        published = published.get("$")

    return {
        "id": item.get("vacancyId"),
        "name": item.get("name"),
        "area_id": str(area.get("id")) if area.get("id") else None,
        "area_name": area.get("name"),
        "city": address.get("city"),
        "address": address.get("displayName"),
        "lat": marker.get("lat"),
        "lng": marker.get("lng"),
        "company": plain(company.get("name")) or company.get("name"),
        "salary_from": comp.get("from"),
        "salary_to": comp.get("to"),
        "currency": comp.get("currencyCode"),
        "gross": comp.get("gross"),
        "formats": formats,
        "experience": plain(item.get("workExperience")),
        "employee": plain((item.get("employment") or {}).get("type")),
        "published": published,
        "url": links.get("desktop") or f"https://hh.ru/vacancy/{item.get('vacancyId')}",
    }


def ensure_areas():
    """Справочник hh: 16.5k городов с координатами. Один запрос, кэшируется навсегда.

    Без него build_web.py не сможет поставить точки на карту.
    """
    if AREAS.exists():
        return
    AREAS.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(
        f"https://api.hh.ru/areas/{AREA_RUSSIA}",
        headers={"User-Agent": "vacancy-map/1.0 (github.com/NikitaBoyarkin)"},
    )
    with urllib.request.urlopen(request, timeout=40) as response:
        data = json.loads(response.read())
    AREAS.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
    print("  справочник городов сохранён")


def pause():
    time.sleep(0.9 + random.random() * 0.8)


def collect_pages(target, pages, fresh):
    raw = target / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    saved = 0
    for page in range(pages):
        path = raw / f"p{page:02d}.json"
        if path.exists() and not fresh:
            continue
        try:
            result = fetch_with_retry(search_url(page=page))
        except Exception as error:
            print(f"  ! страница {page}: {error}")
            break
        if not result:
            print(f"  ! страница {page}: нет состояния (возможно, captcha)")
            break
        items = result.get("vacancies") or []
        if not items:
            break
        path.write_text(
            json.dumps([parse_vacancy(item) for item in items], ensure_ascii=False),
            encoding="utf-8",
        )
        saved += 1
        print(f"  страница {page}: {len(items)} вакансий")
        pause()
    return saved


def collect_group(target, pages, fresh, query, prefix, label):
    """Аддитивная группа отдельным запросом: `{prefix}{страница}.json`.

    `build_web.py` отличает файлы группы от канонических `p…` по префиксу и
    применяет к ним свой гейт (`PREFIX_GATE`). Лид-роли (`x…`) идут через
    строгий гейт: роль руководителя без продуктовой или дата-оси в названии в
    рынок не входит. Дыры словаря (`z…`) — через свой (`GATE_GAP`): заголовок
    аналитика входит, управленческая форма без оси и системный аналитик без
    продуктовой оси — нет.

    Повторный запуск за ту же дату страницы не скачивает, но и мету не обнуляет:
    вернувшиеся нули (`pages: 0`) `main` не записывает, поэтому цифры первого
    прогона остаются, а не превращаются в «0 строк» при живых файлах на диске.
    """
    raw = target / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    saved, rows, total = 0, 0, None
    for page in range(pages):
        path = raw / f"{prefix}{page:02d}.json"
        if path.exists() and not fresh:
            continue
        try:
            result = fetch_with_retry(search_url(page=page, text=query))
        except Exception as error:
            print(f"  ! {label}, страница {page}: {error}")
            break
        if not result:
            print(f"  ! {label}, страница {page}: нет состояния")
            break
        items = result.get("vacancies") or []
        if not items:
            break
        total = result.get("totalResults")
        path.write_text(
            json.dumps([parse_vacancy(item) for item in items], ensure_ascii=False),
            encoding="utf-8",
        )
        saved += 1
        rows += len(items)
        print(f"  {label}, страница {page}: {len(items)} из {total}")
        # `totalResults` не обязателен: без него останавливаемся только по
        # пустой странице, а не после первой — иначе группа молча теряет хвост.
        if isinstance(total, int) and (page + 1) * PER_PAGE >= total:
            break
        pause()
    if saved == 0:
        print(f"  ! {label}: новых страниц нет (повторный запуск или сбой сети)")
    return {"total": total, "pages": saved, "rows": rows}


def collect_lead(target, pages, fresh):
    """Лид-роли отдельным запросом, аддитивно к каноническому снимку."""
    return collect_group(target, pages, fresh, LEAD_QUERY, "x", "лид-роли")


def collect_gap(target, pages, fresh):
    """Дыры словаря отдельным запросом, аддитивно к каноническому снимку."""
    return collect_group(target, pages, fresh, GAP_QUERY, "z", "дыры словаря")


def collect_flow():
    """Возраст открытых вакансий: сколько опубликовано за 1/3/7/30 дней."""
    totals = {}
    for period in PERIODS:
        try:
            result = fetch_with_retry(search_url(period=period))
            totals[period] = result.get("totalResults")
        except Exception as error:
            print(f"  ! период {period}: {error}")
            totals[period] = None
        pause()
    return totals


def build_flow(totals):
    if not all(totals.get(period) for period in PERIODS):
        return []
    total = totals[30]
    buckets = [
        ("до суток", totals[1]),
        ("1–3 дня", totals[3] - totals[1]),
        ("3–7 дней", totals[7] - totals[3]),
        ("неделя–месяц", totals[30] - totals[7]),
    ]
    rows = [
        {"label": label, "count": max(0, count), "share": round(100 * count / total)}
        for label, count in buckets
    ]
    return rows


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pages", type=int, default=36)
    parser.add_argument("--date", default=date.today().isoformat())
    parser.add_argument("--fresh", action="store_true")
    args = parser.parse_args()

    target = SNAPSHOTS / args.date
    target.mkdir(parents=True, exist_ok=True)

    print("Справочник городов:")
    ensure_areas()
    print(f"Снимок {args.date} → {target.relative_to(ROOT)}")
    saved = collect_pages(target, args.pages, args.fresh)
    print(f"страниц сохранено: {saved}")
    lead = collect_lead(target, args.pages, args.fresh)
    print(f"лид-роли: {lead['rows']} строк, страниц {lead['pages']}")
    gap = collect_gap(target, args.pages, args.fresh)
    print(f"дыры словаря: {gap['rows']} строк, страниц {gap['pages']}")

    print("Поток по возрасту:")
    totals = collect_flow()
    flow = build_flow(totals)
    for row in flow:
        print(f"  {row['label']}: {row['count']} ({row['share']}%)")

    meta_path = target / "meta.json"
    meta = (
        json.loads(meta_path.read_text(encoding="utf-8")) if meta_path.exists() else {}
    )
    meta.update(
        {
            "date": args.date,
            "query": QUERY,
            "leadQuery": LEAD_QUERY,
            "gapQuery": GAP_QUERY,
            "periodTotals": totals,
            "flow": flow,
        }
    )
    # Группа, которая на этом прогоне ничего не скачала (повторный запуск за ту же
    # дату, обрыв сети), не должна переписывать цифры первого прогона нулями.
    for key, block in (("lead", lead), ("gap", gap)):
        if block["pages"] or key not in meta:
            meta[key] = block
    meta_path.write_text(
        json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"готово: {meta_path.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
