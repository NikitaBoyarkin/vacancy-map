"""Считает аналитику рынка из нормализованного каталога → public/assets/eda.json.

Вход:  public/assets/vacancies.json   — точки карты (вилки уже приведены к gross)
       public/assets/dynamics.json    — срезы hh (возраст, роли, опыт)
       data/skills/<дата>.json        — навыки из карточек (если enrich.py прогнан)
Выход: public/assets/eda.json         — квантили, гистограмма, компании, навыки, форматы

Правило выборки: медиана считается только при n >= MIN_MEDIAN, срез не
публикуется при n < MIN_CELL. Иначе один дорогой «тимлид» рисует график,
которого рынок не поддерживает.

Запуск: python3 data/eda.py
"""

import json
import math
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
SKILLS = ROOT / "data" / "skills"

MIN_MEDIAN = 3
MIN_CELL = 5
HIST_STEP = 25_000
HIST_TOP = 500_000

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
                **({"p25": pct(salaries, 0.25), "p50": pct(salaries, 0.5), "p75": pct(salaries, 0.75)} if len(salaries) >= MIN_MEDIAN else {"p25": None, "p50": None, "p75": None}),
            }
        )
    return out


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
        "salary": {**salary_block(salaries), "histogram": histogram(salaries)},
        "byRole": salary_cut(rows, lambda row: roles[row["role"]], roles),
        "byExp": salary_cut(rows, lambda row: experience[row["exp"]], experience),
        "byFormat": salary_cut(rows, lambda row: row["format"], ["офис", "удалённо", "гибрид"]),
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
                "median": pct([row["mid"] for row in group if row["mid"]], 0.5),
            }
            for index, group in cut(rows, lambda row: row["city"]).items()
            if len(group) >= MIN_CELL
        ],
    }
    eda["cities"].sort(key=lambda city: -city["n"])

    skills_path = SKILLS / f"{payload['generated']}.json"
    if skills_path.exists():
        cache = json.loads(skills_path.read_text(encoding="utf-8"))
        overall = Counter()
        role_skill = defaultdict(Counter)
        role_total = Counter()
        tagged = 0
        for row in rows:
            names = canonical_skills(cache.get(str(row["id"]), []))
            role_total[roles[row["role"]]] += 1
            if not names:
                continue
            tagged += 1
            overall.update(names)
            for name in names:
                role_skill[name][roles[row["role"]]] += 1
        matrix_roles = [role for role in roles if role_total[role] >= MIN_CELL]
        top_skills = [name for name, _ in overall.most_common(12)]
        eda["skills"] = {
            "available": True,
            "withSkills": tagged,
            "top": [
                {"name": name, "n": count, "share": round(100 * count / len(rows), 1)}
                for name, count in overall.most_common(20)
            ],
            "roles": matrix_roles,
            "matrix": [
                {
                    "name": name,
                    "cells": [
                        {
                            "role": role,
                            "n": role_skill[name][role],
                            "share": round(100 * role_skill[name][role] / role_total[role], 1),
                        }
                        for role in matrix_roles
                    ],
                }
                for name in top_skills
            ],
        }
    else:
        eda["skills"] = {"available": False}

    (ASSETS / "eda.json").write_text(
        json.dumps(eda, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    print(f"EDA: {eda['total']} вакансий, вилок {len(salaries)}, медиана {eda['salary']['p50']}")
    print(
        f"  компании: {eda['companies']['total']}, топ-10 — {eda['companies']['top10Share']}%"
    )
    print(
        f"  навыки: {'да, ' + str(eda['skills']['withSkills']) + ' вакансий' if eda['skills']['available'] else 'нет (python3 data/enrich.py)'}"
    )


if __name__ == "__main__":
    main()
