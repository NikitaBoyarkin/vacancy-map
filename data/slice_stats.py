"""Оговорки срезов: концентрация работодателя и медиана-потолок.

Один источник для `/eda/` (`data/eda.py`) и диалога «Срезы рынка» на главной
(`data/build_web.py` → `dynamics.json`). Если считать формулы в двух местах,
на следующем снимке главная и аналитика начнут спорить о медиане «6+ лет».

Вход — нормализованные строки каталога: `role` и `exp` — индексы справочников,
`company` — имя, `mid` — вилка в рублях (у не-RUR уже `None`).
"""

import math
from collections import Counter

MIN_MEDIAN = 3
# Доля вилок одного работодателя, выше которой срез перестаём читать как ставку рынка.
WARN_SHARE = 30


def percentile(values, share):
    """Линейная интерполяция по отсортированной выборке, округление до ₽."""
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * share
    low, high = math.floor(position), math.ceil(position)
    value = ordered[low] + (ordered[high] - ordered[low]) * (position - low)
    return round(value)


def lower_bound(values, top):
    """Больше половины вилок стоят на максимуме шкалы — медиана только снизу."""
    return bool(values) and sum(1 for value in values if value == top) > len(values) / 2


def _concentration(rows, labels, key, *, min_forks, majority=False, material=False):
    out = []
    for index, label in enumerate(labels):
        forks = [row for row in rows if key(row) == index and row.get("mid")]
        if len(forks) < min_forks:
            continue
        counts = Counter((row.get("company") or "") for row in forks)
        top, top_n = counts.most_common(1)[0]
        mids = [row["mid"] for row in forks]
        without = [row["mid"] for row in forks if (row.get("company") or "") != top]
        median = percentile(mids, 0.5) if len(mids) >= MIN_MEDIAN else None
        median_without = (
            percentile(without, 0.5) if len(without) >= MIN_MEDIAN else None
        )
        share = round(100 * top_n / len(forks), 1)
        row = {
            "label": label,
            "forks": len(forks),
            "top": top,
            "topForks": top_n,
            "share": share,
            "median": median,
            "withoutForks": len(without),
            "medianWithout": median_without,
            "warning": (top_n > len(forks) / 2 if majority else share > WARN_SHARE),
        }
        if material:
            row["material"] = bool(
                median and median_without and abs(median_without / median - 1) >= 0.1
            )
        out.append(row)
    return out


def role_concentration(rows, roles):
    """Доля вилок роли у самого частого работодателя и медиана с ним / без него."""
    return _concentration(rows, roles, lambda row: row["role"], min_forks=1)


def experience_concentration(rows, experience):
    """Тот же вопрос для опыта: не держится ли уровень на одной компании."""
    return _concentration(
        rows,
        experience,
        lambda row: row["exp"],
        min_forks=MIN_MEDIAN,
        majority=True,
        material=True,
    )
