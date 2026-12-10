"""Считает аналитику рынка из нормализованного каталога → public/assets/eda.json.

Вход:  public/assets/vacancies.json   — точки карты (вилки уже приведены к gross)
       public/assets/dynamics.json    — срезы hh (возраст, роли, опыт)
       data/skills/<дата>.json        — навыки из карточек (если enrich.py прогнан);
                                        берётся самый свежий файл не новее снимка
Выход: public/assets/eda.json         — квантили, гистограмма, компании, навыки, форматы
       public/assets/skills.json      — канонические навыки для `/eda/` и сырые
                                        термины (`terms`) для поиска по карте

Правило выборки: медиана считается только при n >= MIN_MEDIAN, срез не
публикуется при n < MIN_CELL. Иначе один дорогой «тимлид» рисует график,
которого рынок не поддерживает.

Запуск: python3 data/eda.py
"""

import json
import math
import re
import statistics
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
SKILLS = ROOT / "data" / "skills"

MIN_MEDIAN = 3
MIN_CELL = 5
HIST_STEP = 25_000
HIST_TOP = 500_000
# Потолок шкалы вилок: всё, что выше, попадает в последний бин гистограммы.
# Если в срезе больше половины значений упираются в него, медиана — оценка снизу.
SALARY_TOP = HIST_TOP

# Канонизация навыков: работодатели пишут SQL, sql, «SQL», MS SQL, Postgres,
# PostgreSQL. Без словаря топ засоряется дублями и карта навыков врёт.
SKILLS_DICT = {
    "SQL": r"\bsql\b|\bms sql\b|\bmssql\b",
    "Python": r"\bpython\b|\bпитон\b",
    "Excel": r"\bexcel\b|\bексель?\b",
    "Power BI": r"power\s*bi|\bpbi\b",
    "Tableau": r"\btableau\b",
    "ClickHouse": r"clickhouse",
    "PostgreSQL": r"postgresql|\bpostgres\b|\bpsql\b",
    "Airflow": r"airflow",
    "dbt": r"\bdbt\b",
    "A/B-тест": r"a/b|\bab[- ]?тест|\bab[- ]?test|сплит[- ]?тест",
    "Статистика": r"статистик|\bstatistic",
    "ML": r"(?<![а-яёa-z])ml(?![а-яёa-z])|машинное обучение|machine learning",
    "Git": r"\bgit\b",
    "Spark": r"\bspark\b",
    "Kafka": r"kafka",
    "Superset": r"superset",
    "Qlik": r"qlik",
    "DAX": r"\bdax\b",
    "Pandas": r"pandas",
    "1С": r"\b1с\b",
    "Яндекс.Метрика": r"яндекс[.\s]?метрик",
    "Google Analytics": r"google analytics|\bga4\b",
    "AppMetrica": r"appmetrica|app metrica",
    "Продуктовые метрики": r"продуктов\w+ метрик|метрик\w+ продукт",
    "ETL": r"\betl\b",
    "Docker": r"docker",
}
# «BI» в словарь не входит: голое BI цепляется за «Power BI» и за роль, а не
# за навык. Инструменты важнее зонтика.
SKILL_PATTERNS = {name: re.compile(pattern) for name, pattern in SKILLS_DICT.items()}


def pct(values, share):
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * share
    low, high = math.floor(position), math.ceil(position)
    value = ordered[low] + (ordered[high] - ordered[low]) * (position - low)
    return round(value)


def salary_block(values):
    return {
        "n": len(values),
        "p10": pct(values, 0.10),
        "p25": pct(values, 0.25),
        "p50": pct(values, 0.50),
        "p75": pct(values, 0.75),
        "p90": pct(values, 0.90),
    }


def histogram(values):
    bins = []
    for start in range(0, HIST_TOP, HIST_STEP):
        count = sum(1 for value in values if start <= value < start + HIST_STEP)
        bins.append([start, start + HIST_STEP, count])
    bins.append([HIST_TOP, None, sum(1 for value in values if value >= HIST_TOP)])
    return bins


def canonical_skills(names):
    low = " ; ".join(names).lower()
    return [name for name, pattern in SKILL_PATTERNS.items() if pattern.search(low)]


def skills_cache(snapshot):
    """Кэш навыков не новее снимка и его дата: `(cache, дата)` или `(None, None)`.

    `daily.py` каждый день собирает снимок и гоняет `eda.py`, но `enrich.py`
    (карточки hh → `key_skills`) не запускает: это отдельный краул. Поэтому
    файла ровно на дату снимка обычно НЕТ, и поиск по названию файла отдавал
    пустой раздел навыков при живом кэше на день-два старше. Пропуск по id
    делает старый кэш безопасным: навыки берутся только у вакансий, которые в
    снимке есть.
    """
    if not SKILLS.is_dir():
        return None, None
    dated = sorted(
        (path.stem, path)
        for path in SKILLS.glob("*.json")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", path.stem)
    )
    usable = [item for item in dated if item[0] <= snapshot]
    if not usable:
        return None, None
    date, path = usable[-1]
    return json.loads(path.read_text(encoding="utf-8")), date


def format_of(workplace):
    low = (workplace or "").lower()
    if "удалённо" in low:
        return "удалённо"
    if "гибрид" in low:
        return "гибрид"
    if "офис" in low:
        return "офис"
    return "не указан"


def cut(rows, key):
    groups = defaultdict(list)
    for row in rows:
        groups[key(row)].append(row)
    return groups


def salary_cut(rows, key, labels):
    out = []
    for label in labels:
        group = [row for row in rows if key(row) == label]
        salaries = [row["mid"] for row in group if row["mid"]]
        if len(group) < MIN_CELL:
            continue
        out.append(
            {
                "label": label,
                "n": len(group),
                "withSalary": len(salaries),
                **(
                    {
                        "p25": pct(salaries, 0.25),
                        "p50": pct(salaries, 0.5),
                        "p75": pct(salaries, 0.75),
                    }
                    if len(salaries) >= MIN_MEDIAN
                    else {"p25": None, "p50": None, "p75": None}
                ),
            }
        )
    return out


def pearson(xs, ys):
    """Корреляция Пирсона, округлённая до трёх знаков; None, если связь не считается."""
    if len(xs) < 2 or len(xs) != len(ys):
        return None
    try:
        value = statistics.correlation(xs, ys)
    except statistics.StatisticsError:
        return None
    return round(value, 3)


def coverage_block(rows):
    """Сколько вакансий вообще показывают вилку и сколько упирается в потолок шкалы."""
    total = len(rows)
    forks = [row for row in rows if row["mid"]]
    at_ceiling = sum(1 for row in forks if row["mid"] == SALARY_TOP)
    return {
        "total": total,
        "withFork": len(forks),
        "share": round(100 * len(forks) / total, 1) if total else 0.0,
        "ceiling": SALARY_TOP,
        "atCeiling": at_ceiling,
        "ceilingShare": round(100 * at_ceiling / len(forks), 1) if forks else 0.0,
        "actualMax": max((row["mid"] for row in forks), default=None),
        # Потолок искажает медиану, только если на нём стоит больше половины вилок.
        "medianIsLowerBound": at_ceiling > len(forks) / 2,
    }


def experience_curve(rows, experience):
    """Медиана вилки по уровням опыта и корреляция код опыта ↔ mid."""
    top = max((row["mid"] for row in rows if row["mid"]), default=None)
    points = []
    for index, label in enumerate(experience):
        values = [row["mid"] for row in rows if row["exp"] == index and row["mid"]]
        at_max = sum(1 for value in values if value == top)
        points.append(
            {
                "label": label,
                "n": len(values),
                "median": pct(values, 0.5) if len(values) >= MIN_MEDIAN else None,
                # Больше половины вилок среза стоят на максимуме шкалы: медиана — оценка снизу.
                "atMax": at_max,
                "lowerBound": bool(values) and at_max > len(values) / 2,
            }
        )
    xs = [row["exp"] for row in rows if row["mid"]]
    ys = [row["mid"] for row in rows if row["mid"]]
    return {"points": points, "r": pearson(xs, ys)}


def experience_concentration(rows, experience):
    """Тот же вопрос, что и к ролям: не держится ли срез опыта на одном работодателе.

    «6+ лет» — самый уязвимый срез: 16 из 21 вилки в нём может дать одна
    компания с единой ставкой. Тогда медиана описывает её прайс, а не рынок.
    """
    out = []
    for index, label in enumerate(experience):
        forks = [row for row in rows if row["exp"] == index and row["mid"]]
        if len(forks) < MIN_MEDIAN:
            continue
        counts = Counter(row["company"] for row in forks)
        top, top_n = counts.most_common(1)[0]
        without = [row["mid"] for row in forks if row["company"] != top]
        median = pct([row["mid"] for row in forks], 0.5)
        median_without = pct(without, 0.5) if len(without) >= MIN_MEDIAN else None
        out.append(
            {
                "label": label,
                "forks": len(forks),
                "top": top,
                "topForks": top_n,
                "share": round(100 * top_n / len(forks), 1),
                "median": median,
                "withoutForks": len(without),
                "medianWithout": median_without,
                # Больше половины среза — один работодатель: медиана не рыночная.
                "warning": top_n > len(forks) / 2,
                # Даже миноритарный работодатель сдвигает медиану на 10%+ — срез
                # всё равно нельзя читать как ставку рынка.
                "material": bool(
                    median
                    and median_without
                    and abs(median_without / median - 1) >= 0.1
                ),
            }
        )
    return out


def employer_concentration(rows, roles):
    """Доля вилок среза у самого частого работодателя и медиана с ним / без него."""
    out = []
    for index, label in enumerate(roles):
        forks = [row for row in rows if row["role"] == index and row["mid"]]
        if not forks:
            continue
        counts = Counter(row["company"] for row in forks)
        top, top_n = counts.most_common(1)[0]
        with_top = [row["mid"] for row in forks]
        without_top = [row["mid"] for row in forks if row["company"] != top]
        share = round(100 * top_n / len(forks), 1)
        out.append(
            {
                "role": label,
                "forks": len(forks),
                "top": top,
                "topForks": top_n,
                "share": share,
                "median": pct(with_top, 0.5) if len(with_top) >= MIN_MEDIAN else None,
                "withoutForks": len(without_top),
                "medianWithout": pct(without_top, 0.5)
                if len(without_top) >= MIN_MEDIAN
                else None,
                "warning": share > 30,
            }
        )
    return out


def skills_block(rows, roles, cache):
    """Навыки из карточек: частоты и матрица «навык × роль».

    hh отдаёт навыки не в выдаче, а в карточке вакансии — отдельным полем,
    которое заполнено примерно у половины объявлений. Поэтому знаменатель —
    вакансии с заполненным списком, а не весь снимок: доля от всех занизила бы
    каждый навык вдвое и выдала бы «редкость» за свойство рынка. Пустая карточка
    значит «не указали», а не «навык не нужен».

    `cache` — `{id вакансии: [навыки как их написал работодатель]}`; `None`,
    если `data/enrich.py` не прогнан.
    """
    total = len(rows)
    empty = {
        "available": False,
        "withSkills": 0,
        "total": total,
        "top": [],
        "roles": [],
        "roleTotals": {},
        "matrix": [],
    }
    if not cache:
        return empty

    overall = Counter()
    role_skill = defaultdict(Counter)
    role_total = Counter()
    tagged = 0
    for row in rows:
        names = canonical_skills(cache.get(str(row["id"]), []))
        if not names:
            continue
        role = roles[row["role"]]
        tagged += 1
        role_total[role] += 1
        overall.update(names)
        for name in names:
            role_skill[name][role] += 1
    if not tagged:
        return empty

    matrix_roles = [role for role in roles if role_total[role] >= MIN_CELL]
    top_skills = [name for name, _ in overall.most_common(12)]
    return {
        "available": True,
        "withSkills": tagged,
        "total": total,
        "top": [
            {"name": name, "n": count, "share": round(100 * count / tagged, 1)}
            for name, count in overall.most_common(20)
        ],
        "roles": matrix_roles,
        "roleTotals": {role: role_total[role] for role in matrix_roles},
        "matrix": [
            {
                "name": name,
                "cells": [
                    {
                        "role": role,
                        "n": role_skill[name][role],
                        "share": round(
                            100 * role_skill[name][role] / role_total[role], 1
                        ),
                    }
                    for role in matrix_roles
                ],
            }
            for name in top_skills
        ],
    }


def main():
    payload = json.loads((ASSETS / "vacancies.json").read_text(encoding="utf-8"))
    roles, experience = payload["roles"], payload["experience"]
    rows = []
    for row in payload["vacancies"]:
        rows.append(
            {
                "id": row[0],
                "city": row[2],
                "company": row[5],
                "mid": row[8] if row[15] == "RUR" else None,
                "role": row[13],
                "exp": row[14],
                "format": format_of(row[10]),
                "currency": row[15],
            }
        )
    salaries = [row["mid"] for row in rows if row["mid"]]

    companies = Counter(row["company"] for row in rows if row["company"])
    company_rows = []
    for name, count in companies.most_common(20):
        paid = [row["mid"] for row in rows if row["company"] == name and row["mid"]]
        company_rows.append(
            {
                "name": name,
                "n": count,
                "withSalary": len(paid),
                "median": pct(paid, 0.5) if len(paid) >= MIN_MEDIAN else None,
            }
        )
    top10 = sum(count for _, count in companies.most_common(10))

    eda = {
        "generated": payload["generated"],
        "total": len(rows),
        "coverage": coverage_block(rows),
        "expCurve": experience_curve(rows, experience),
        "expConcentration": experience_concentration(rows, experience),
        "concentration": employer_concentration(rows, roles),
        "salary": {**salary_block(salaries), "histogram": histogram(salaries)},
        "byRole": salary_cut(rows, lambda row: roles[row["role"]], roles),
        "byExp": salary_cut(rows, lambda row: experience[row["exp"]], experience),
        "byFormat": salary_cut(
            rows, lambda row: row["format"], ["офис", "удалённо", "гибрид"]
        ),
        "companies": {
            "total": len(companies),
            "top": company_rows,
            "top10Share": round(100 * top10 / len(rows), 1) if rows else 0,
        },
        "formatRole": [
            {"role": roles[index], "format": fmt, "n": len(group)}
            for (index, fmt), group in sorted(
                cut(rows, lambda row: (row["role"], row["format"])).items()
            )
            if len(group) >= MIN_CELL
        ],
        "cities": [
            {
                "name": payload["cities"][index][0],
                "n": len(group),
                "withSalary": len([row for row in group if row["mid"]]),
                # Медиана города — по тому же порогу, что и везде: две вилки
                # дают «277 500 ₽» у Краснодара, и страница сама себе
                # противоречит, обещая «мало данных» до трёх вилок.
                "median": (
                    pct([row["mid"] for row in group if row["mid"]], 0.5)
                    if len([row for row in group if row["mid"]]) >= MIN_MEDIAN
                    else None
                ),
            }
            for index, group in cut(rows, lambda row: row["city"]).items()
            if len(group) >= MIN_CELL
        ],
    }
    eda["cities"].sort(key=lambda city: -city["n"])

    cache, skills_from = skills_cache(payload["generated"])
    eda["skills"] = skills_block(rows, roles, cache)

    # Клиентская модель `/eda/` пересчитывает навыки при каждом фильтре, поэтому
    # канонические имена нужны и в браузере. Словарь синонимов живёт в Python:
    # отдаём уже сведённые навыки, а не сырые строки из карточек — второй копии
    # правила «Postgres → PostgreSQL» в TypeScript быть не должно.
    #
    # Здесь же лежит единственный ассет с навыками для карты: поиск индексирует
    # их наравне с подписями, поэтому «airflow», «dbt», «etl» находят вакансии,
    # где технология названа только в карточке.
    skills_asset = {"generated": payload["generated"], "skills": {}}
    if skills_from:
        skills_asset["skillsFrom"] = skills_from
    terms_asset = {}
    if cache:
        for row in rows:
            raw = cache.get(str(row["id"]), [])
            names = canonical_skills(raw)
            if names:
                skills_asset["skills"][str(row["id"])] = names
            # Поиск индексирует то, что написал работодатель, а не свёрнутый
            # словарь: «Jira», «BPMN», «Power Query» в канонический список не
            # входят, а словом вакансии они остаются. Канонизация живёт для
            # матрицы навыков, где дубли мешают, а не для поиска.
            if raw:
                terms_asset[str(row["id"])] = [name for name in raw if name.strip()]
    skills_asset["terms"] = terms_asset
    (ASSETS / "skills.json").write_text(
        json.dumps(skills_asset, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    (ASSETS / "eda.json").write_text(
        json.dumps(eda, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(
        f"EDA: {eda['total']} вакансий, вилок {len(salaries)}, медиана {eda['salary']['p50']}"
    )
    print(
        f"  покрытие вилками: {eda['coverage']['share']}% "
        f"({eda['coverage']['withFork']} из {eda['coverage']['total']}), "
        f"на потолке {eda['coverage']['atCeiling']}"
    )
    print(f"  опыт ↔ mid: r = {eda['expCurve']['r']}")
    print(
        f"  компании: {eda['companies']['total']}, топ-10 — {eda['companies']['top10Share']}%"
    )
    print(
        f"  навыки: {eda['skills']['withSkills']} из {eda['skills']['total']} вакансий"
        if eda["skills"]["available"]
        else "  навыки: нет кэша (python3 data/enrich.py)"
    )


if __name__ == "__main__":
    main()
