"""Собирает последний снимок в публичный каталог и второй срез.

Вход:  data/snapshots/<дата>/raw/*.json + meta.json
Выход: public/assets/vacancies.json  — точки для карты
       public/assets/stats.json      — сводка рынка
       public/assets/dynamics.json   — возраст вакансий, история снимков, медианы по срезам

Каталог компактный: вакансии лежат массивами, а не объектами. Города вынесены
отдельно, потому что на дальнем зуме карта рисует не точки, а города.

Запуск: python data/build_web.py
"""

import json
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Скрипт запускают напрямую и через importlib в тестах — общий модуль срезов
# должен находиться в обоих случаях.
sys.path.insert(0, str(ROOT))
from data.slice_stats import (  # noqa: E402
    experience_concentration,
    lower_bound,
    role_concentration,
)

SNAPSHOTS = ROOT / "data" / "snapshots"
AREAS = ROOT / "data" / "geo" / "areas.json"
ASSETS = ROOT / "public" / "assets"

FORMATS = {
    "ON_SITE": "офис",
    "REMOTE": "удалённо",
    "HYBRID": "гибрид",
    "FIELD_WORK": "разъездная",
}
GRADES = ["стажёр", "junior", "middle", "senior", "lead"]
ROLES = ["продуктовый", "данные", "BI и веб", "системный", "другое"]
EXPERIENCE = ["без опыта", "1–3 года", "3–6 лет", "6+ лет"]
EXPERIENCE_MAP = {
    "noExperience": 0,
    "between1And3": 1,
    "between3And6": 2,
    "moreThan6": 3,
}
JUNIOR = ("стажёр", "стажер", "intern", "trainee", "junior", "джун")
SENIOR = (
    "senior",
    "сеньор",
    "старший",
    "ведущий",
    "lead",
    "лид",
    "principal",
    "главный",
)
MIDDLE = ("middle", "мидл", "мид")


def clean_city(name):
    if not name:
        return ""
    return name.split("  (")[0].strip()


def role_of(name):
    low = (name or "").lower()
    if "продукт" in low or "product" in low:
        return "продуктовый"
    if (
        " bi" in low
        or "bi-" in low
        or low.startswith("bi")
        or "веб" in low
        or "web" in low
        or "маркетинг" in low
    ):
        return "BI и веб"
    if "систем" in low or "бизнес" in low:
        return "системный"
    if "данн" in low or "data" in low:
        return "данные"
    return "другое"


def grade_of(name):
    low = (name or "").lower()
    if any(word in low for word in JUNIOR):
        return "junior"
    if any(word in low for word in SENIOR):
        return "senior"
    if any(word in low for word in MIDDLE):
        return "middle"
    return "не указан"


def load_areas():
    data = json.loads(AREAS.read_text(encoding="utf-8"))
    index = {}

    def walk(node, region=None):
        is_region = node.get("parent_id") == str(data.get("id"))
        index[str(node.get("id"))] = {
            "name": node.get("name"),
            "lat": node.get("lat"),
            "lng": node.get("lng"),
            "region": node.get("name") if is_region else region,
        }
        for child in node.get("areas") or []:
            walk(child, node.get("name") if is_region else region)

    walk(data)
    return index


def snapshots():
    return sorted(
        path
        for path in SNAPSHOTS.iterdir()
        if path.is_dir() and (path / "meta.json").exists()
    )


# Что считается вакансией этого рынка по названию. Фильтр обязан совпадать с
# запросом `collect.py`: тот ищет и «BI-разработчик», и «product analytics», и
# «специалист по анализу данных», а прежняя проверка `"аналит" or "analyst"`
# молча выбрасывала всё это — 14 найденных вакансий не доезжали до сайта.
# Data Scientist и AI Engineer остаются за бортом: их названия ни одному
# шаблону не отвечают, и это другой рынок.
ANALYST_TITLE = ("аналит", "analyst", "анализ")
# Неаналитические формулировки, которые запрос всё же ищет осознанно.
# `analytics engineer` / `bi engineer` / `разработчик BI` — это тот же
# BI-разработчик, только названный по-другому: запрос ловит их лемматизацией
# («BI-разработчик» ≈ «разработчик BI»), а проверка по подстроке — нет, поэтому
# без этих трёх форм найденное молча выбрасывалось (замер 2026-12-13: 4 строки).
ADJACENT_TITLE = (
    "bi-разработ",
    "bi разработ",
    "разработчик bi",
    "bi developer",
    "bi-developer",
    "bi engineer",
    "analytics engineer",
    "product analytics",
    "analytics manager",
    "analytics lead",
)


def analyst_title(name):
    low = (name or "").lower()
    return any(term in low for term in ANALYST_TITLE + ADJACENT_TITLE)


# Лид-роли — отдельный запрос `LEAD_TERMS` в `collect.py`, и он шире рынка:
# «руководитель отдела аналитиков 1С» и «руководитель направления аналитики
# снабжения» — это закупки и учёт, а не продуктовая аналитика. Поэтому лид-
# строка входит в рынок только когда в названии есть продуктовая или дата-ось.
# Обычные строки канонического запроса этот гейт не трогает: он не должен
# выкинуть из снимка то, что уже было в рынке.
LEAD_TITLE = re.compile(
    r"руководител|\bлид\b|тимлид|head of|директор|начальник|team lead", re.IGNORECASE
)
MARKET_ANCHOR = re.compile(
    r"продукт|product|данн|\bdata\b|\bbi\b|\bbi-|e-?com|веб|web|мобильн|маркетинг|цифров",
    re.IGNORECASE,
)
# «Аналитик-ассистент руководителя отдела маркетинга» — не лид-роль: слово
# «руководителя» стоит в родительном падеже и описывает, кому помогают.
ASSISTANT_TITLE = re.compile(
    r"^\s*(аналитик-)?(ассистент|помощник|стажёр|стажер)", re.IGNORECASE
)
# Системный и бизнес-аналитик — другой рынок (README). Через гейт дыр словаря
# такие строки просачиваются систематически: у каждой программы лояльности есть
# свой системный аналитик, а формулировка «аналитик программ лояльности» его
# лемматизацией ловит. Пропускаем, только если ось всё-таки продуктовая или
# дата, — тогда это тот же рынок, а не соседний.
SYSTEM_TITLE = re.compile(r"системн|бизнес-?\s?аналит", re.IGNORECASE)
SYSTEM_AXIS = re.compile(r"продукт|product|данн|\bdata\b", re.IGNORECASE)

# Режимы гейта: из какой группы пришла строка снимка (см. `PREFIX_GATE`).
GATE_CANONICAL = "canonical"
GATE_LEAD = "lead"
GATE_GAP = "gap"


def market_title(name, gate=GATE_CANONICAL):
    """Название в рынке. `gate` — из какой группы пришла строка.

    - `canonical` (`p…`): хватает того, что заголовок вообще про аналитику.
      Гейт здесь не должен выкинуть то, что уже было в рынке.
    - `lead` (`x…`): нужна и лид-роль, и продуктовая или дата-ось в названии —
      иначе запрос приносит «руководителя отдела аналитиков 1С».
    - `gap` (`z…`): заголовок той же роли другим словом. Управленческую форму
      без оси отдаём лид-группе, а не тащим мимо её гейта: формулировка
      «аналитик лояльности» лемматизацией ловит и «Руководитель аналитики
      лояльности», которого лид-гейт справедливо отклонил бы. Ассистентская и
      системная строка здесь тоже отсекается — в каноническом снимке эти правила
      не действуют: гейт `p…` не должен выкинуть то, что уже было в рынке.
    """
    if not analyst_title(name):
        return False
    if gate == GATE_CANONICAL:
        return True
    if ASSISTANT_TITLE.search(name or ""):
        return False
    anchored = bool(MARKET_ANCHOR.search(name or ""))
    if gate == GATE_LEAD:
        return bool(LEAD_TITLE.search(name or "")) and anchored
    if SYSTEM_TITLE.search(name or "") and not SYSTEM_AXIS.search(name or ""):
        return False
    if LEAD_TITLE.search(name or ""):
        return anchored
    return True


# Префикс файла в `raw/` → гейт названия. Порядок чтения — `sorted()`, то есть
# `p…` < `x…` < `z…`: строгий лид-гейт читается раньше мягкого `z…`. Вторая
# страховка от протечки — сам `GATE_GAP`: на лид-заголовке он требует ту же ось,
# что и `GATE_LEAD`, и добавляет отказы (системный, ассистент), поэтому строго
# строже. `p…` идёт первым и решает за себя: отклонённая им строка не занимает id,
# и следующая группа вправе рассмотреть её своим гейтом.
PREFIX_GATE = {"p": GATE_CANONICAL, "x": GATE_LEAD, "z": GATE_GAP}


def gate_for(filename):
    """Гейт по префиксу файла снимка. Неизвестный префикс — ошибка, а не канон.

    Молчаливый фолбэк в самый мягкий гейт — это дыра: новая группа, чья буква
    сортируется раньше `x…`, забрала бы у лид-строки дедуп по id и пустила бы в
    рынок то, что лид-гейт отклонил. Поэтому группа без строки здесь падает
    сборкой, а не портит медианы.
    """
    prefix = filename[:1]
    if prefix not in PREFIX_GATE:
        raise ValueError(
            f"неизвестный префикс снимка {filename!r}: добавьте его в PREFIX_GATE "
            "в data/build_web.py (и в collect.py рядом с запросом группы)"
        )
    return PREFIX_GATE[prefix]


def load_snapshot(path):
    seen = {}
    for file in sorted((path / "raw").glob("*.json")):
        gate = gate_for(file.name)
        for item in json.loads(file.read_text(encoding="utf-8")):
            vid = item.get("id")
            if not vid or vid in seen:
                continue
            if not market_title(item.get("name"), gate):
                continue
            seen[vid] = item
    meta = json.loads((path / "meta.json").read_text(encoding="utf-8"))
    return list(seen.values()), meta


def midpoint(item):
    low, high = item.get("salary_from"), item.get("salary_to")
    if low and high:
        return (low + high) / 2
    return low or high


def gross_mid(item):
    """hh помечает gross=True (до НДФЛ) или False (на руки). Мешать их в одной
    медиане — занижать рынок на 13%: 77 из 123 вилок в текущем снимке — net.
    Приводим к gross; исходные from/to остаются как в объявлении.

    Валюта не пересчитывается, поэтому у не-рублёвой вилки `mid` нет вовсе:
    EUR 5 085 в рублёвой шкале — это «5 085 ₽» на карте, то есть враньё о
    зарплате. Строка остаётся в каталоге с исходными `salary_from`/`salary_to`
    и `currency`; агрегаты её и раньше отбрасывали фильтром `RUR`, но теперь
    это гарантирует сборка, а не внимательность читателя.
    """
    currency = (item.get("currency") or "").upper()
    if currency and currency != "RUR":
        return None
    value = midpoint(item)
    if value and item.get("gross") is False:
        return round(value * 1.13)
    return value


def median(values):
    return round(statistics.median(values)) if values else None


def workplace_of(formats):
    formats = [FORMATS.get(f, (f or "").lower()) for f in formats or []]
    if "удалённо" in formats and len(formats) == 1:
        return "удалённо"
    if formats:
        return " / ".join(formats)
    return "не указан"


def build_history(available, current_ids, generated):
    """Вакансии прошлых снимков, которых нет в текущем.

    Архив нужен, чтобы собранный корпус не пропадал: вакансия закрывается —
    и её страница, вилка и компания исчезают из сайта. Здесь они остаются
    списком с датами первой и последней съёмки. Это не рынок и не медиана:
    гейт `current_ids` отсекает всё, что живо сейчас, а страница «Закрытые»
    подписана словами, а не цветом.
    """
    seen = {}
    for path in available:
        date = path.name
        for file in sorted((path / "raw").glob("*.json")):
            gate = gate_for(file.name)
            for item in json.loads(file.read_text(encoding="utf-8")):
                vid = item.get("id")
                if not vid or not market_title(item.get("name"), gate):
                    continue
                entry = seen.get(vid)
                if entry is None:
                    seen[vid] = {
                        "id": vid,
                        "title": item.get("name") or "",
                        "company": item.get("company") or "",
                        "city": clean_city(item.get("area_name")) or "",
                        "role": role_of(item.get("name")),
                        "experience": EXPERIENCE[
                            EXPERIENCE_MAP.get(item.get("experience") or "", 1)
                        ],
                        "workplace": workplace_of(item.get("formats")),
                        "salary_from": item.get("salary_from"),
                        "salary_to": item.get("salary_to"),
                        "currency": item.get("currency")
                        if (item.get("salary_from") or item.get("salary_to"))
                        else None,
                        "mid": gross_mid(item),
                        "published": (item.get("published") or "")[:10],
                        "url": item.get("url"),
                        "first_seen": date,
                        "last_seen": date,
                    }
                else:
                    entry["first_seen"] = min(entry["first_seen"], date)
                    entry["last_seen"] = max(entry["last_seen"], date)
    items = [row for vid, row in seen.items() if vid not in current_ids]
    items.sort(key=lambda row: (row["last_seen"], row["published"]), reverse=True)
    # Даты, где действительно лежат страницы выдачи: six снимков без `raw/` —
    # упавшие сборки, и «в этот день вакансии не было» про них сказать нельзя.
    read = [path.name for path in available if any((path / "raw").glob("*.json"))]
    return {
        "generated": generated,
        "total": len(items),
        "first_snapshot": read[0] if read else None,
        "last_snapshot": read[-1] if read else None,
        "snapshots": read,
        "items": items,
    }


# Строки, которые источники кладут в `city`, но города в них нет: страна,
# «города присутствия» или пустое поле. Считать их городом — заводить на карте
# и в справочнике несуществующий населённый пункт.
NON_CITIES = {
    "",
    "не указан",
    "россия",
    "рф",
    "russia",
    "города присутствия",
}


def primary_city(value):
    """Первый город из строки источника: «Москва, Санкт-Петербург» → «Москва».

    Источник умеет перечислять несколько локаций, а счётчики и страницы города
    считают вакансию один раз. Полная строка остаётся в `city`/`location` для
    карточки; для статистики и группировки берём первый город.
    """
    text = (value or "").strip()
    for separator in (" или ", ",", " / "):
        if separator in text:
            text = text.split(separator, 1)[0].strip()
    return "" if text.lower() in NON_CITIES else text


# Города источников, которых нет в справочнике hh (зарубежье и столицы
# соседей). Координаты — центр города: у источника нет адреса здания, и
# точка на карте значит «вакансия в этом городе», а не офис на улице.
CITY_COORDS_MANUAL = {
    "Алматы": (43.238949, 76.889709),
    "Баку": (40.409264, 49.867092),
    "Белград": (44.786568, 20.448922),
    "Минск": (53.902284, 27.561831),
    "Кипр": (34.707130, 33.022617),
    "Limassol": (34.707130, 33.022617),
    "Lithuania": (54.687157, 25.279653),
    "Poland": (52.229676, 21.012229),
}
# Куда ставить вакансии без города (удалёнка, «Россия», «не указан»): у карты
# каждая точка обязана иметь координаты, но выдавать их за город нельзя —
# подпись прямо говорит «Город не указан», а координаты — центр России.
UNKNOWN_MAP_CITY = ("Город не указан", 61.524010, 105.318756)
_GEO_CITIES = None


def geo_cities():
    """Справочник `areas.json` (вложенные области hh) → `{имя города: (lat, lng)}`."""
    global _GEO_CITIES
    if _GEO_CITIES is not None:
        return _GEO_CITIES
    found = {}

    def walk(node):
        if isinstance(node, dict):
            name = node.get("name")
            lat, lng = node.get("lat"), node.get("lng")
            if name and lat is not None and lng is not None:
                found.setdefault(name, (lat, lng))
            for child in node.get("areas") or []:
                walk(child)
        elif isinstance(node, list):
            for child in node:
                walk(child)

    if AREAS.exists():
        walk(json.loads(AREAS.read_text(encoding="utf-8")))
    _GEO_CITIES = found
    return found


def build_external(root, generated):
    """Вакансии других источников: карьерные сайты и импорт из Z-core.

    Сейчас источники — Авито (`data/avito/`), Хабр (`data/habr/`), GeekJob,
    Telegram, карьерный портал Циана и Getmatch (импорт из Z-core,
    `data/collect_zcore.py`), по файлу на источник и дату. Строки всех
    источников складываются в один ассет; `source` в каждой строке говорит,
    откуда она, а `role`, `grade`, `city_primary` и `published` приводят её к
    той же форме, что строки hh, чтобы сайт считал их в общих числах.

    Роль и грейд у источников не всегда заполнены, поэтому они выводятся из
    заголовка тем же классификатором, что у hh (`role_of`, `grade_of`).
    Опыт не выдумываем: поле остаётся пустым и на сайте значит «не указан».
    Вилки источники не публикуют, поэтому медианы считаются только по строкам
    с вилкой — по hh.
    """
    sources = []
    for folder in ("avito", "habr", "geekjob", "telegram", "cian", "getmatch"):
        files = (
            sorted((root / "data" / folder).glob("*.json"))
            if (root / "data" / folder).exists()
            else []
        )
        if not files:
            continue
        latest = json.loads(files[-1].read_text(encoding="utf-8"))
        collected = latest.get("collected") or generated
        items = []
        for raw in latest.get("items") or []:
            if raw.get("id") is None:
                continue
            item = dict(raw)
            item.setdefault("source", latest.get("source") or folder)
            item.setdefault("collected", collected)
            item["role"] = role_of(item.get("title"))
            item["grade"] = grade_of(item.get("title"))
            item["city_primary"] = primary_city(item.get("city"))
            item.setdefault("published", None)
            city = item["city_primary"]
            coords = geo_cities().get(city) or CITY_COORDS_MANUAL.get(city)
            if coords:
                item["map_city"] = city
                item["lat"], item["lng"] = coords
            else:
                item["map_city"], item["lat"], item["lng"] = UNKNOWN_MAP_CITY
            items.append(item)
        if not items:
            continue
        sources.append(
            {
                "source": latest.get("source") or folder,
                "generated": collected,
                "total": len(items),
                "items": items,
            }
        )
    if not sources:
        return None
    items = [item for block in sources for item in block["items"]]
    return {
        # Дата снимка — самая поздняя из источников: карточка не должна
        # выдавать свежий Хабр за старую дату Авито.
        "generated": max(block["generated"] for block in sources),
        "source": ", ".join(dict.fromkeys(block["source"] for block in sources)),
        "sources": sources,
        "total": len(items),
        "items": items,
    }


def main():
    available = snapshots()
    if not available:
        raise SystemExit("нет снимков: сначала python data/collect.py")

    # Пустой снимок (упавший сбор) не должен ронять нормализацию: берём
    # последний, в котором реально есть страницы выдачи.
    usable = [path for path in available if any((path / "raw").glob("*.json"))]
    if not usable:
        raise SystemExit("во всех снимках пусто — сначала python data/collect.py")
    latest = usable[-1]
    raw, meta = load_snapshot(latest)
    if not raw:
        raise SystemExit(
            f"в {latest.relative_to(ROOT)}/raw нет страниц — сначала python data/collect.py"
        )
    if not AREAS.exists():
        raise SystemExit("нет data/geo/areas.json — сначала python data/collect.py")

    areas = load_areas()

    rows = []
    for item in raw:
        area = areas.get(item.get("area_id") or "") or {}
        city = clean_city(item.get("area_name")) or area.get("name") or "Не указан"
        lat, lng = area.get("lat"), area.get("lng")
        # Адрес точнее города, но иногда он из другого региона: удалённая вакансия
        # с зарубежным офисом. Тогда верим справочнику городов.
        if item.get("lat") and item.get("lng") and lat and lng:
            if abs(item["lat"] - lat) < 1.5 and abs(item["lng"] - lng) < 1.5:
                lat, lng = item["lat"], item["lng"]
        elif item.get("lat") and item.get("lng"):
            lat, lng = item["lat"], item["lng"]
        if lat is None or lng is None:
            continue

        formats = [FORMATS.get(f, f.lower()) for f in item.get("formats") or []]
        if "удалённо" in formats and len(formats) == 1:
            workplace = "удалённо"
        elif formats:
            workplace = " / ".join(formats)
        else:
            workplace = "не указан"

        rows.append(
            {
                "id": item["id"],
                "name": item.get("name"),
                "city": city,
                "region": area.get("region") or "",
                "lat": round(lat, 5),
                "lng": round(lng, 5),
                "company": item.get("company") or "",
                "salary_from": item.get("salary_from"),
                "salary_to": item.get("salary_to"),
                "currency": item.get("currency")
                if (item.get("salary_from") or item.get("salary_to"))
                else None,
                "mid": gross_mid(item),
                "grade": grade_of(item.get("name")),
                "role": role_of(item.get("name")),
                "exp": EXPERIENCE_MAP.get(item.get("experience") or "", 1),
                "workplace": workplace,
                "remote": "удалённо" in formats,
                "published": (item.get("published") or "")[:10],
                "url": item.get("url"),
            }
        )

    city_stats = defaultdict(lambda: {"count": 0, "salaries": []})
    for row in rows:
        entry = city_stats[row["city"]]
        entry["count"] += 1
        entry["lat"] = entry.get("lat") or row["lat"]
        entry["lng"] = entry.get("lng") or row["lng"]
        if row["mid"] and row["currency"] == "RUR":
            entry["salaries"].append(row["mid"])

    city_list = []
    city_index = {}
    for name, entry in sorted(city_stats.items(), key=lambda pair: -pair[1]["count"]):
        city_index[name] = len(city_list)
        # Медиана по одной-двум вакансиям — шум, а не сигнал: такой город
        # остаётся на карте серым, а не красится в «высокооплачиваемый».
        reliable = median(entry["salaries"]) if len(entry["salaries"]) >= 3 else None
        city_list.append(
            [
                name,
                round(entry["lat"], 4),
                round(entry["lng"], 4),
                entry["count"],
                reliable,
                len(entry["salaries"]),
            ]
        )

    vacancies = [
        [
            row["id"],
            row["name"],
            city_index[row["city"]],
            row["lat"],
            row["lng"],
            row["company"],
            row["salary_from"],
            row["salary_to"],
            row["mid"],
            GRADES.index(row["grade"]) if row["grade"] in GRADES else -1,
            row["workplace"],
            row["url"],
            row["published"],
            ROLES.index(row["role"]),
            row["exp"],
            row["currency"] or "",
        ]
        for row in rows
    ]
    vacancies.sort(key=lambda v: v[12], reverse=True)

    payload = {
        "generated": meta.get("date"),
        "formats": [
            FORMATS["ON_SITE"],
            FORMATS["REMOTE"],
            FORMATS["HYBRID"],
            FORMATS["FIELD_WORK"],
        ],
        "grades": GRADES,
        "roles": ROLES,
        "experience": EXPERIENCE,
        "cities": city_list,
        "vacancies": vacancies,
    }
    ASSETS.mkdir(parents=True, exist_ok=True)
    (ASSETS / "vacancies.json").write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )

    # Архив: вакансии прошлых снимков, которых нет в текущем. Ассет отдельный,
    # чтобы медианы и статистика читали только рынок: счётчики выше в архив не
    # смотрят, а страница «Закрытые» берёт числа отсюда.
    current_ids = {item["id"] for item in raw}
    history_asset = build_history(available, current_ids, payload["generated"])
    (ASSETS / "history.json").write_text(
        json.dumps(history_asset, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    external = build_external(ROOT, payload["generated"])
    external_path = ASSETS / "external.json"
    if external:
        external_path.write_text(
            json.dumps(external, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )
    elif external_path.exists():
        external_path.unlink()

    # Компактные точки других источников для карты: полный `external.json` с
    # описаниями весит сотни килобайт, а карте нужны только координаты,
    # подпись, ссылка, роль и источник. Карта складывает их с `vacancies.json`
    # на клиенте, поэтому снимок hh остаётся нетронутым для остальных слоёв.
    map_external = {
        "generated": external["generated"] if external else payload["generated"],
        "items": [
            [
                item["id"],
                item["title"],
                item.get("company") or "",
                item.get("map_city") or UNKNOWN_MAP_CITY[0],
                item.get("lat"),
                item.get("lng"),
                item.get("workplace") or "не указан",
                item.get("url") or "",
                item.get("published") or "",
                item.get("role") or "другое",
                item.get("source") or "",
            ]
            for item in (external["items"] if external else [])
        ],
    }
    (ASSETS / "map-external.json").write_text(
        json.dumps(map_external, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    salaries = [r["mid"] for r in rows if r["mid"] and r["currency"] == "RUR"]
    ext_items = external["items"] if external else []
    all_total = len(rows) + len(ext_items)

    # Города: к городам снимка hh добавляются города источников (первый город
    # строки). Медиана остаётся там, где её посчитал hh: вилка есть только у
    # его строк, и ноль у источника — не «дёшево», а отсутствие данных.
    merged_cities = {c[0]: [c[0], c[3], c[4], c[5]] for c in city_list}
    for item in ext_items:
        name = item.get("city_primary") or ""
        if not name:
            continue
        entry = merged_cities.setdefault(name, [name, 0, None, 0])
        entry[1] += 1
    top_cities = sorted(merged_cities.values(), key=lambda c: (-c[1], c[0]))

    all_roles = Counter(r["role"] for r in rows) + Counter(
        item.get("role") or "другое" for item in ext_items
    )
    all_grades = Counter(r["grade"] for r in rows) + Counter(
        item.get("grade") or "не указан" for item in ext_items
    )
    all_companies = Counter(r["company"] for r in rows if r["company"]) + Counter(
        item.get("company") for item in ext_items if item.get("company")
    )
    by_source = {"hh.ru": len(rows)}
    for block in (external or {}).get("sources", []):
        by_source[block["source"]] = block["total"]

    stats = {
        "generated": payload["generated"],
        # Общее число — все вакансии, которые знает сайт: снимок hh и другие
        # источники. Вилки и медианы — только по строкам с вилкой (hh).
        "total": all_total,
        "hh_total": len(rows),
        "external_total": len(ext_items),
        "by_source": by_source,
        "cities": len(merged_cities),
        "with_salary": len(salaries),
        "median_salary": median(salaries),
        "salary_source": "hh.ru",
        "remote_share": round(
            100
            * (
                sum(1 for r in rows if r["remote"])
                + sum(
                    1
                    for item in ext_items
                    if "удалённо" in (item.get("workplace") or "").lower()
                )
            )
            / all_total
        )
        if all_total
        else 0,
        "moscow_share": round(
            100
            * (
                sum(1 for r in rows if r["city"] == "Москва")
                + sum(
                    1
                    for item in ext_items
                    if (item.get("city_primary") or "") == "Москва"
                )
            )
            / all_total
        )
        if all_total
        else 0,
        "grades": all_grades.most_common(),
        "roles": all_roles.most_common(),
        "top_companies": all_companies.most_common(12),
        "top_cities": [c for c in top_cities[:15]],
    }

    # Второй срез: возраст открытых вакансий (из totals hh, без выборки страниц)
    # и медианы по ролям и опыту — они считаются по собранным строкам.
    role_medians = []
    for role in ROLES:
        subset = [
            r["mid"]
            for r in rows
            if r["role"] == role and r["mid"] and r["currency"] == "RUR"
        ]
        role_medians.append(
            [role, sum(1 for r in rows if r["role"] == role), median(subset)]
        )

    exp_medians = []
    for index, label in enumerate(EXPERIENCE):
        subset = [
            r["mid"]
            for r in rows
            if r["exp"] == index and r["mid"] and r["currency"] == "RUR"
        ]
        exp_medians.append(
            [label, sum(1 for r in rows if r["exp"] == index), median(subset)]
        )

    # Оговорки к тем же срезам: из общего расчёта с `/eda/`, чтобы главная не
    # показывала медиану роли или опыта без числа вилок и доли работодателя.
    caveat_rows = [
        {
            "role": ROLES.index(row["role"]),
            "exp": row["exp"],
            "company": row["company"],
            "mid": row["mid"],
        }
        for row in rows
        if row["mid"]
    ]
    exp_values = [
        [row["mid"] for row in caveat_rows if row["exp"] == index]
        for index in range(len(EXPERIENCE))
    ]
    exp_top = max((value for values in exp_values for value in values), default=None)
    exp_caveats = experience_concentration(caveat_rows, EXPERIENCE)
    for point in exp_caveats:
        index = EXPERIENCE.index(point["label"])
        point["lowerBound"] = lower_bound(exp_values[index], exp_top)

    # Пустые снимки (сбор упал) остаются на диске для разбора, но в историю
    # не попадают: график с провалами-нулями читается как обвал рынка.
    history = []
    for path in available:
        _, snapshot_meta = load_snapshot(path)
        totals = snapshot_meta.get("periodTotals") or {}
        value = totals.get(30) or totals.get("30")
        if value:
            history.append([snapshot_meta.get("date"), value])

    dynamics = {
        "generated": meta.get("date"),
        "flow": meta.get("flow") or [],
        "flowBase": meta.get("periodTotals", {}).get(30)
        or meta.get("periodTotals", {}).get("30"),
        "roleMedians": role_medians,
        "expMedians": exp_medians,
        "sliceCaveats": {
            "role": role_concentration(caveat_rows, ROLES),
            "exp": exp_caveats,
        },
        "history": history,
    }
    (ASSETS / "stats.json").write_text(
        json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (ASSETS / "dynamics.json").write_text(
        json.dumps(dynamics, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    print(f"снимок: {payload['generated']}")
    print(
        f"вакансий: {len(rows)} | городов: {len(city_list)} | с вилкой: {len(salaries)}"
    )
    print(
        f"медиана: {stats['median_salary']} ₽ | удалёнка: {stats['remote_share']}% | Москва: {stats['moscow_share']}%"
    )
    if dynamics["flow"]:
        print(
            "возраст вакансий: "
            + ", ".join(f"{r['label']} {r['share']}%" for r in dynamics["flow"])
        )
    print(
        f"файлы: vacancies {int((ASSETS / 'vacancies.json').stat().st_size / 1024)} КБ, "
        f"dynamics {int((ASSETS / 'dynamics.json').stat().st_size / 1024)} КБ, "
        f"history {history_asset['total']} закрытых"
        + (f", external {external['total']}" if external else "")
    )


if __name__ == "__main__":
    main()
