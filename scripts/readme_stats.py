"""Пересобирает цифровой блок README из stats.json и dynamics.json.

Между маркерами `<!-- stats:begin -->` и `<!-- stats:end -->` лежит только
сгенерированное: руками не править. `tests/test_readme_stats.py` падает,
если README разошёлся с данными — раньше он обещал 579 вакансий при 550.

Запуск: python3 scripts/readme_stats.py [--check]
"""

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "public" / "assets"
README = ROOT / "README.md"
BEGIN = "<!-- stats:begin -->"
END = "<!-- stats:end -->"


def money(value):
    return f"{value:,}".replace(",", " ") + " ₽" if value else "—"


def table(headers, rows):
    lines = [
        "| " + " | ".join(headers) + " |",
        "|" + "|".join("---" for _ in headers) + "|",
    ]
    lines += ["| " + " | ".join(str(cell) for cell in row) + " |" for row in rows]
    return "\n".join(lines)


def render(stats, dynamics):
    total, with_salary = stats["total"], stats["with_salary"]
    hh = stats.get("hh_total", total)
    external = stats.get("external_total", 0)
    share = round(100 * with_salary / total) if total else 0
    days = dynamics.get("flow") or []
    sources = f" ({hh} hh.ru + {external} с других источников)" if external else ""
    parts = [
        f"Снимок **{stats['generated']}**: {total} вакансий{sources} в {stats['cities']} городах, "
        f"вилка указана у {with_salary} ({share}%), медиана — {money(stats['median_salary'])} "
        f"(по hh.ru). Удалёнка — {stats['remote_share']}%, доля Москвы — {stats['moscow_share']}%.",
        "",
        table(
            ["Метрика", "Значение"],
            [
                ["Вакансий", f"{total}{sources}"],
                ["Городов", stats["cities"]],
                ["С вилкой", f"{with_salary} ({share}%)"],
                ["Медианная вилка", money(stats["median_salary"])],
                ["Удалёнка", f"{stats['remote_share']}%"],
                ["Доля Москвы", f"{stats['moscow_share']}%"],
            ],
        ),
        "",
        "### Медиана по городам",
        "",
        "Только города, где вилок хотя бы пять: медиана по двум вакансиям — шум.",
        "",
        table(
            ["Город", "Вакансий", "Медиана", "Вилок"],
            [
                [name, count, money(median), salaries]
                for name, count, median, salaries in stats["top_cities"]
                if salaries >= 5
            ],
        ),
        "",
        "### Роли и опыт",
        "",
        "Медианы считаются только по вакансиям с вилкой.",
        "",
        table(
            ["Роль", "Вакансий", "Медиана"],
            [
                [label, count, money(median)]
                for label, count, median in dynamics["roleMedians"]
            ],
        ),
        "",
        table(
            ["Опыт", "Вакансий", "Медиана"],
            [
                [label, count, money(median)]
                for label, count, median in dynamics["expMedians"]
            ],
        ),
    ]
    if days:
        parts += [
            "",
            f"### Возраст объявлений (по счётчикам hh, всего {dynamics['flowBase']})",
            "",
            table(
                ["Возраст", "Вакансий", "Доля"],
                [[row["label"], row["count"], f"{row['share']}%"] for row in days],
            ),
        ]
    return "\n".join(parts)


def build():
    stats = json.loads((ASSETS / "stats.json").read_text(encoding="utf-8"))
    dynamics = json.loads((ASSETS / "dynamics.json").read_text(encoding="utf-8"))
    block = f"{BEGIN}\n{render(stats, dynamics)}\n{END}"
    text = README.read_text(encoding="utf-8")
    start, end = text.find(BEGIN), text.find(END)
    if start < 0 or end < 0:
        raise SystemExit(f"в README нет маркеров {BEGIN} … {END}")
    return text[:start] + block + text[end + len(END) :]


def main():
    updated = build()
    if "--check" in sys.argv:
        if updated != README.read_text(encoding="utf-8"):
            print("README разошёлся с данными: запусти python3 scripts/readme_stats.py")
            raise SystemExit(1)
        print("README совпадает с данными")
        return
    README.write_text(updated, encoding="utf-8")
    print("README обновлён из stats.json и dynamics.json")


if __name__ == "__main__":
    main()
