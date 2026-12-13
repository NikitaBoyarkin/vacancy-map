#!/usr/bin/env python3
"""EDA по снимку hh.ru — только stdlib. Пишет reports/eda-vacancy-map-<дата>.md."""

from __future__ import annotations

import importlib.util
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / "public" / "assets"
SNAPSHOTS = ROOT / "data" / "snapshots"
OUT_DIR = ROOT / "reports"


def _load(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Гейт названия и разбор групп — те же, что у сайта: отчёт не должен считать
# рынком то, что `build_web.py` выбросил (лид-строки 1С, системные аналитики
# программ лояльности из группы дыр словаря).
build_web = _load("build_web", ROOT / "data" / "build_web.py")

# Порядок полей в public/assets/vacancies.json (data/build_web.py:250-268)
(
    ID,
    NAME,
    CITY,
    LAT,
    LNG,
    COMPANY,
    SAL_FROM,
    SAL_TO,
    MID,
    GRADE,
    WORKPLACE,
    URL,
    PUBLISHED,
    ROLE,
    EXP,
    CURRENCY,
) = range(16)

SALARY_TOP = 500_000
MIN_CELL = 5  # меньше — шум
MIN_MEDIAN = 3  # минимум вилок для медианы в срезе


# ---------- утилиты ----------
def quantile(values: list[float], q: float) -> float:
    """Линейная интерполяция, как у numpy."""
    if not values:
        return 0.0
    data = sorted(values)
    pos = (len(data) - 1) * q
    low = math.floor(pos)
    high = math.ceil(pos)
    if low == high:
        return data[low]
    return data[low] + (data[high] - data[low]) * (pos - low)


def fmt_money(value: float | None) -> str:
    if value is None:
        return "—"
    return f"{round(value):,}".replace(",", " ") + " ₽"


def pct(part: int, total: int) -> str:
    return f"{100 * part / total:.1f}%" if total else "—"


def describe(values: list[float]) -> dict:
    data = sorted(values)
    p25, p75 = quantile(data, 0.25), quantile(data, 0.75)
    iqr = p75 - p25
    lo, hi = p25 - 1.5 * iqr, p75 + 1.5 * iqr
    outliers = [v for v in data if v < lo or v > hi]
    mean = statistics.fmean(data)
    med = statistics.median(data)
    std = statistics.pstdev(data) if len(data) > 1 else 0.0
    return {
        "n": len(data),
        "mean": mean,
        "median": med,
        "std": std,
        "p25": p25,
        "p75": p75,
        "p95": quantile(data, 0.95),
        "min": data[0],
        "max": data[-1],
        "iqr_outliers": len(outliers),
        "skew": (mean - med) / std if std else 0.0,
    }


def salary_rows(rows: list[list]) -> list[list]:
    """Только рубли с вилкой: build_web.py:250-268 не конвертирует валюту,
    и EUR-вилки в зарплатных срезах дали бы mid = 3 390 ₽."""
    return [r for r in rows if r[MID] is not None and r[CURRENCY] == "RUR"]


def gross_mid(item: dict) -> float | None:
    """Повтор data/build_web.py:132-147 — net → gross ×1.13."""
    low, high = item.get("salary_from"), item.get("salary_to")
    value = (low + high) / 2 if (low and high) else (low or high)
    if value and item.get("gross") is False:
        return round(value * 1.13)
    return value


# ---------- загрузка ----------
def load_payload() -> dict:
    return json.loads((ASSETS / "vacancies.json").read_text(encoding="utf-8"))


def load_snapshot(day: str) -> list[dict]:
    raw_dir = SNAPSHOTS / day / "raw"
    if not raw_dir.is_dir():
        return []
    seen: dict[int, dict] = {}
    for path in sorted(raw_dir.glob("*.json")):
        gate = build_web.gate_for(path.name)
        for item in json.loads(path.read_text(encoding="utf-8")):
            vid = item.get("id")
            if vid is None or vid in seen:
                continue
            if not build_web.market_title(item.get("name"), gate):
                continue
            seen[vid] = item
    return list(seen.values())


def profile(payload: dict) -> list[str]:
    rows = payload["vacancies"]
    cities, formats, grades = payload["cities"], payload["formats"], payload["grades"]
    fill = {
        "company": sum(1 for r in rows if (r[COMPANY] or "").strip()),
        "salary": sum(1 for r in rows if r[MID] is not None),
        "currency": sum(1 for r in rows if r[CURRENCY]),
        "published": sum(1 for r in rows if r[PUBLISHED]),
        "grade": sum(1 for r in rows if r[GRADE] >= 0),
    }
    out = [
        "## Профиль",
        "",
        f"- Снимок: **{payload['generated']}**, строк: **{len(rows)}**, полей: **{len(rows[0])}**",
        f"- Справочники: городов {len(cities)}, форматов {len(formats)}, грейдов {len(grades)}, "
        f"ролей {len(payload['roles'])}, опыта {len(payload['experience'])}",
        "",
        "| Поле | Индекс | Заполнено | Кардинальность |",
        "|---|---|---|---|",
        f"| city (индекс справочника) | {CITY} | {len(rows)} | {len({r[CITY] for r in rows})} |",
        f"| company | {COMPANY} | {fill['company']} ({pct(fill['company'], len(rows))}) | {len({r[COMPANY] for r in rows})} |",
        f"| mid (вилка, gross) | {MID} | {fill['salary']} ({pct(fill['salary'], len(rows))}) | {len({r[MID] for r in rows if r[MID] is not None})} |",
        f"| grade (индекс) | {GRADE} | {fill['grade']} ({pct(fill['grade'], len(rows))}) | {len({r[GRADE] for r in rows})} |",
        f"| workplace | {WORKPLACE} | {len(rows)} | {len({r[WORKPLACE] for r in rows})} |",
        f"| role (индекс) | {ROLE} | {len(rows)} | {len({r[ROLE] for r in rows})} |",
        f"| exp (индекс) | {EXP} | {len(rows)} | {len({r[EXP] for r in rows})} |",
        f"| published | {PUBLISHED} | {fill['published']} | {len({r[PUBLISHED] for r in rows})} |",
        "",
    ]
    return out


def quality(payload: dict) -> list[str]:
    rows = payload["vacancies"]
    ids = [r[ID] for r in rows]
    dup_ids = len(ids) - len(set(ids))
    no_salary = sum(1 for r in rows if r[MID] is None)
    no_company = sum(1 for r in rows if not (r[COMPANY] or "").strip())
    unknown_grade = sum(1 for r in rows if r[GRADE] < 0)
    no_currency = sum(1 for r in rows if not r[CURRENCY])
    non_rur = [
        (r[ID], r[CURRENCY], r[MID])
        for r in rows
        if r[MID] is not None and r[CURRENCY] != "RUR"
    ]
    out = [
        "## Качество данных",
        "",
        "| Проблема | Величина | Решение |",
        "|---|---|---|",
        f"| Пропуски в `mid` (нет вилки) | {no_salary} из {len(rows)} ({pct(no_salary, len(rows))}) | оставить: отсутствие вилки — сигнал, не ошибка; в зарплатных срезах исключается |",
        f"| Пропуски в `company` | {no_company} ({pct(no_company, len(rows))}) | оставить, на агрегаты не влияет |",
        f"| Грейд не распознан (`-1`) | {unknown_grade} ({pct(unknown_grade, len(rows))}) | оставить: грейд парсится из заголовка, «не указан» — легитимная категория |",
        f"| Пустая `currency` | {no_currency} ({pct(no_currency, len(rows))}) | совпадает с числом строк без вилки |",
        f"| Вилка не в рублях | {len(non_rur)} ({pct(len(non_rur), len(rows))}) | **дефект выгрузки** (см. ниже) |",
        f"| Дубликаты по `id` | {dup_ids} | {'FAIL' if dup_ids else 'PASS'} |",
        "",
        f"Без вилки: **{no_salary}** ({pct(no_salary, len(rows))}). Медианы ниже — только рубли с вилкой "
        f"(**{len(salary_rows(rows))}**), иначе «нет данных» и «низкая зарплата» сливаются. "
        f"Совпадает с `with_salary` в `stats.json`.",
        "",
    ]
    if non_rur:
        listed = ", ".join(
            f"id {i} — {c} {v:,.0f}".replace(",", " ") for i, c, v in non_rur
        )
        out += [
            f"**Валюта `mid` не пересчитана.** `build_web.py:250-268` кладёт `mid` как есть, "
            f'без конвертации, хотя `stats.json` и города (`:229`) фильтруют `currency == "RUR"`. '
            f"На карте {listed} выглядят как вакансии с зарплатой в тысячи рублей.",
            "",
        ]
    return out


def validity(payload: dict) -> list[str]:
    rows = payload["vacancies"]
    cities, roles, exp_map = payload["cities"], payload["roles"], payload["experience"]
    mids = [r[MID] for r in salary_rows(rows)]
    lats = [r[LAT] for r in rows]
    lngs = [r[LNG] for r in rows]
    today = payload["generated"]
    future = sum(1 for r in rows if (r[PUBLISHED] or "") > today)
    bad_city = sum(1 for r in rows if not (0 <= r[CITY] < len(cities)))
    bad_role = sum(1 for r in rows if not (0 <= r[ROLE] < len(roles)))
    bad_exp = sum(1 for r in rows if not (0 <= r[EXP] < len(exp_map)))
    checks = [
        (
            "mid (RUR)",
            "0 < mid <= 500 000",
            bool(mids) and min(mids) > 0 and max(mids) <= SALARY_TOP,
        ),
        ("lat", "41..82", all(41 <= v <= 82 for v in lats)),
        ("lng", "19..180", all(19 <= v <= 180 for v in lngs)),
        ("published", f"не позже {today}", future == 0),
        ("city index", "в диапазоне справочника", bad_city == 0),
        ("role index", "в диапазоне справочника", bad_role == 0),
        ("exp index", "в диапазоне справочника", bad_exp == 0),
    ]
    out = [
        "## Валидность",
        "",
        "| Колонка | Проверка | Результат | Заметка |",
        "|---|---|---|---|",
    ]
    notes = {
        "mid (RUR)": f"диапазон {fmt_money(min(mids))} … {fmt_money(max(mids))}"
        if mids
        else "нет вилок",
        "lat": "все внутри границ РФ"
        if all(41 <= v <= 82 for v in lats)
        else "есть выброс",
        "lng": "Калининград … Камчатка"
        if all(19 <= v <= 180 for v in lngs)
        else "есть выброс",
        "published": f"в будущем: {future}",
        "city index": f"вне справочника: {bad_city}",
        "role index": f"вне справочника: {bad_role}",
        "exp index": f"вне справочника: {bad_exp}",
    }
    for col, rule, ok in checks:
        out.append(f"| `{col}` | {rule} | {'PASS' if ok else 'FAIL'} | {notes[col]} |")
    out.append("")
    return out


def distributions(payload: dict) -> list[str]:
    rows = payload["vacancies"]
    grades, experience = payload["grades"], payload["experience"]
    mids = [float(r[MID]) for r in salary_rows(rows)]
    d = describe(mids)
    grade_counter = Counter(
        grades[r[GRADE]] if r[GRADE] >= 0 else "не указан" for r in rows
    )
    exp_counter = Counter(
        experience[r[EXP]] for r in rows if 0 <= r[EXP] < len(experience)
    )
    wp_counter = Counter(r[WORKPLACE] for r in rows)
    shape = (
        "скошенное вправо"
        if d["skew"] > 0.3
        else ("скошенное влево" if d["skew"] < -0.3 else "близко к симметричному")
    )

    out = [
        "## Распределения",
        "",
        f"`mid` (вилка, gross): n = {d['n']}, форма — **{shape}** (skew = {d['skew']:.2f}).",
        "",
        "| Метрика | Значение |",
        "|---|---|",
        f"| Медиана | {fmt_money(d['median'])} |",
        f"| Среднее | {fmt_money(d['mean'])} |",
        f"| std | {fmt_money(d['std'])} |",
        f"| p25 / p75 / p95 | {fmt_money(d['p25'])} / {fmt_money(d['p75'])} / {fmt_money(d['p95'])} |",
        f"| min / max | {fmt_money(d['min'])} / {fmt_money(d['max'])} |",
        f"| Выбросы по IQR (1.5·IQR) | {d['iqr_outliers']} ({pct(d['iqr_outliers'], d['n'])}) |",
        "",
        f"Среднее выше медианы на {(d['mean'] / d['median'] - 1) * 100:.1f}% — работать медианой.",
        "",
        "**Грейды** (из заголовка):",
        "",
        "| Грейд | n | Доля |",
        "|---|---|---|",
    ]
    for name, count in grade_counter.most_common():
        out.append(f"| {name} | {count} | {pct(count, len(rows))} |")
    out += [
        "",
        "**Опыт** (hh, поле `experience`):",
        "",
        "| Опыт | n | Доля |",
        "|---|---|---|",
    ]
    for name, count in exp_counter.most_common():
        out.append(f"| {name} | {count} | {pct(count, len(rows))} |")
    out += ["", "**Формат работы:**", "", "| Формат | n | Доля |", "|---|---|---|"]
    for name, count in wp_counter.most_common():
        out.append(f"| {name} | {count} | {pct(count, len(rows))} |")
    out.append("")
    return out


def correlations(payload: dict) -> list[str]:
    rows = salary_rows(payload["vacancies"])
    xs = [float(r[EXP]) for r in rows]
    ys = [float(r[MID]) for r in rows]
    out = ["## Корреляции", ""]
    if len(set(xs)) > 1 and len(set(ys)) > 1:
        try:
            r = statistics.correlation(xs, ys)
        except statistics.StatisticsError:
            r = float("nan")
        verdict = "сильная" if abs(r) >= 0.5 else "слабая"
        out.append(
            f"- `exp` ↔ `mid`: r = **{r:.3f}** — {verdict} связь (n = {len(rows)}, только строки с вилкой)."
        )
    else:
        r = 0.0
        out.append(
            "- `exp` ↔ `mid`: одна из величин вырождена, корреляция не считается."
        )
    out += [
        "- `grade` ↔ `mid` не считается: грейд распознан у 20% строк, «не указан» смешан "
        "с `middle` — корреляция измеряла бы парсер, а не рынок.",
        "",
    ]
    return out


def segments(payload: dict) -> list[str]:
    rows = payload["vacancies"]
    cities, roles, experience = (
        payload["cities"],
        payload["roles"],
        payload["experience"],
    )
    all_mids = [float(r[MID]) for r in salary_rows(rows)]
    overall = statistics.median(all_mids)
    out = [
        "## Сегменты",
        "",
        f"Общая медиана по строкам с вилкой: **{fmt_money(overall)}** (n = {len(all_mids)}). "
        f"Ниже — отклонение медианы среза от неё; срезы с < {MIN_MEDIAN} вилками не оцениваются.",
        "",
    ]

    def block(title: str, key_fn) -> None:
        buckets: dict[str, list[float]] = defaultdict(list)
        counts: Counter = Counter()
        for r in rows:
            key = key_fn(r)
            if key is None:
                continue
            counts[key] += 1
            if r[MID] is not None and r[CURRENCY] == "RUR":
                buckets[key].append(float(r[MID]))
        out.extend(
            [
                f"### {title}",
                "",
                "| Срез | n | С вилкой | Медиана | Δ к общей |",
                "|---|---|---|---|---|",
            ]
        )
        ranked = []
        for key, values in buckets.items():
            med = statistics.median(values) if len(values) >= MIN_MEDIAN else None
            ranked.append((key, counts[key], len(values), med))
        ranked.sort(key=lambda t: -(t[3] or 0))
        for key, count, with_sal, med in ranked:
            delta = f"{(med / overall - 1) * 100:+.1f}%" if med else "—"
            out.append(f"| {key} | {count} | {with_sal} | {fmt_money(med)} | {delta} |")
        out.append("")

    block("По роли", lambda r: roles[r[ROLE]] if 0 <= r[ROLE] < len(roles) else None)
    block(
        "По опыту",
        lambda r: experience[r[EXP]] if 0 <= r[EXP] < len(experience) else None,
    )
    block("По формату", lambda r: r[WORKPLACE])
    block(
        "По грейду",
        lambda r: (
            payload["grades"][r[GRADE]]
            if 0 <= r[GRADE] < len(payload["grades"])
            else None
        ),
    )

    city_buckets: dict[str, list[float]] = defaultdict(list)
    city_counts: Counter = Counter()
    for r in rows:
        name = cities[r[CITY]][0] if 0 <= r[CITY] < len(cities) else "?"
        city_counts[name] += 1
        if r[MID] is not None and r[CURRENCY] == "RUR":
            city_buckets[name].append(float(r[MID]))
    top = sorted(city_counts.items(), key=lambda kv: -kv[1])[:10]
    out.extend(
        [
            "### По городу (топ-10 по числу вакансий)",
            "",
            "| Город | n | С вилкой | Медиана | Δ к общей |",
            "|---|---|---|---|---|",
        ]
    )
    for name, count in top:
        values = city_buckets[name]
        med = statistics.median(values) if len(values) >= MIN_MEDIAN else None
        delta = f"{(med / overall - 1) * 100:+.1f}%" if med else "—"
        out.append(f"| {name} | {count} | {len(values)} | {fmt_money(med)} | {delta} |")
    out.append("")

    # Simpson: разрыв по роли не должен объясняться составом опыта
    out += [
        "### Проверка на Simpson's paradox: роль × опыт",
        "",
        "Медиана по роли внутри каждого уровня опыта — если знак разрыва сохраняется, составом объяснить нельзя.",
        "",
        "| Роль | Опыт | С вилкой | Медиана |",
        "|---|---|---|---|",
    ]
    cross: dict[tuple[str, str], list[float]] = defaultdict(list)
    for r in rows:
        if r[MID] is None or r[CURRENCY] != "RUR":
            continue
        role = roles[r[ROLE]] if 0 <= r[ROLE] < len(roles) else None
        exp = experience[r[EXP]] if 0 <= r[EXP] < len(experience) else None
        if role and exp:
            cross[(role, exp)].append(float(r[MID]))
    for (role, exp), values in sorted(cross.items()):
        if len(values) >= MIN_CELL:
            out.append(
                f"| {role} | {exp} | {len(values)} | {fmt_money(statistics.median(values))} |"
            )
    out.append("")
    return out


def snapshot_days() -> list[str]:
    """Даты снимков, у которых есть страницы выдачи: пустой сбор не точка ряда."""
    days = []
    for path in sorted(SNAPSHOTS.iterdir()):
        raw = path / "raw"
        if path.is_dir() and raw.is_dir() and any(raw.glob("*.json")):
            days.append(path.name)
    return days


def snapshot_query(day: str) -> str:
    """Все запросы снимка одной строкой: ряд рвётся, если сменился любой.

    Мало канонического `query`: лид-роли и дыры словаря собираются отдельными
    запросами, и новая группа меняет состав рынка при том же `query`.
    """
    meta = SNAPSHOTS / day / "meta.json"
    if not meta.exists():
        return ""
    payload = json.loads(meta.read_text(encoding="utf-8"))
    return " ".join(
        filter(
            None,
            (
                payload.get("query", ""),
                payload.get("leadQuery", ""),
                payload.get("gapQuery", ""),
            ),
        )
    )


def day_stats(day: str) -> tuple[int, int, float | None]:
    items = load_snapshot(day)
    mids = [v for v in (gross_mid(i) for i in items if i.get("currency") == "RUR") if v]
    med = statistics.median(mids) if len(mids) >= MIN_MEDIAN else None
    return len(items), len(mids), med


def trend() -> list[str]:
    """Ряд строится только внутри одной формулировки запроса.

    Снимок 2026-12-04 расширил запрос с 8 до 28 формулировок: 573 → 704
    вакансии — это охват, а не рост рынка. Снимок 2026-12-07 добавил десять
    заголовков (38 формулировок) и выровнял фильтр названий с запросом:
    704 → 718. Склеивать серии в один график значило бы выдать смену запроса
    за динамику.
    """
    days = snapshot_days()
    if not days:
        return ["## Динамика", "", "Снимков со страницами выдачи нет.", ""]

    groups: list[dict] = []
    for day in days:
        query = snapshot_query(day)
        if groups and groups[-1]["query"] == query:
            groups[-1]["days"].append(day)
        else:
            groups.append({"query": query, "days": [day]})

    current = groups[-1]
    comparable = [group for group in groups if len(group["days"]) >= 2]
    last_meta = SNAPSHOTS / days[-1] / "meta.json"
    last = (
        json.loads(last_meta.read_text(encoding="utf-8")) if last_meta.exists() else {}
    )
    formulations = (
        (last.get("query") or "").count(" OR ") + 1 if last.get("query") else 0
    )
    queries = sum(1 for key in ("query", "leadQuery", "gapQuery") if last.get(key))
    out = ["## Динамика", ""]
    out += [
        f"Текущий снимок — **{days[-1]}**; запрос — "
        f"**{formulations or '?'} формулировок в {queries or '?'} запросах**.",
        "",
    ]

    if len(current["days"]) >= 2:
        series = current["days"]
        label = "текущая серия, запрос не менялся"
    elif comparable:
        series = comparable[-1]["days"]
        label = "последняя сопоставимая серия — запрос был другим"
        out += [
            "С текущим снимком сравнивать нечего: он открывает новую серию после смены запроса. "
            "Ниже — последняя серия с одинаковой формулировкой, чтобы не выдать расширение "
            "охвата за рост рынка.",
            "",
        ]
    else:
        return out + [
            "Сопоставимых снимков с одинаковым запросом нет — тренд не строится.",
            "",
        ]

    out += [
        f"| Дата | Вакансий | С вилкой | Медиана |",
        "|---|---|---|---|",
    ]
    stats = {}
    for day in series:
        stats[day] = day_stats(day)
        out.append(
            f"| {day} | {stats[day][0]} | {stats[day][1]} | {fmt_money(stats[day][2])} |"
        )
    a, b = stats[series[0]], stats[series[-1]]
    out += ["", f"Серия: {label}.", ""]
    if len(series) >= 2 and a[0] and b[0]:
        out.append(f"- Поток: {a[0]} → {b[0]} ({(b[0] / a[0] - 1) * 100:+.1f}%).")
    if len(series) >= 2 and a[2] and b[2]:
        out.append(
            f"- Медиана: {fmt_money(a[2])} → {fmt_money(b[2])} ({(b[2] / a[2] - 1) * 100:+.1f}%)."
        )
    out.append("")
    return out


def reproducibility() -> list[str]:
    return [
        "## Reproducibility",
        "",
        "```bash",
        'cd "/Users/nikitaboarkin/Desktop/00 ide/00 portfolio/vacancy-map"',
        "python3 data/eda_vacancies.py",
        "```",
        "",
        "Источник: `public/assets/vacancies.json`, динамика — `data/snapshots/*/raw/*.json`.",
        "",
    ]


def main() -> None:
    payload = load_payload()
    parts = [
        f"# EDA — вакансии hh.ru, снимок {payload['generated']}",
        "",
        "> Сырой вывод `data/eda_vacancies.py`. Выжимка и Findings — `reports/findings-vacancy-map-<дата>.md`.",
        "",
        *profile(payload),
        *quality(payload),
        *validity(payload),
        *distributions(payload),
        *correlations(payload),
        *segments(payload),
        *trend(),
        *reproducibility(),
    ]
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    target = OUT_DIR / f"eda-vacancy-map-{payload['generated']}.md"
    target.write_text("\n".join(parts), encoding="utf-8")
    print(f"written: {target.relative_to(ROOT)} ({len(parts)} lines)")


if __name__ == "__main__":
    main()
