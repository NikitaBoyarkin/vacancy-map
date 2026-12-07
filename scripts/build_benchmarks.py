#!/usr/bin/env python3
"""Внешний ориентир по зарплатам: Levels.fyi → `src/data/levels-fyi.json`.

Зачем отдельный источник. Снимок hh отвечает на вопрос «сколько обещают в
объявлении»: медиана вилки, только по вакансиям, где вилку вообще назвали
(26% рынка). Levels.fyi отвечает на другой вопрос — «сколько люди там реально
получают»: self-reported total comp (база + акции + бонус) за год, по ступеням.
Это два разных числа, и страница компании показывает их рядом, не складывая:
медиана вилки в рублях в месяц и годовой total comp — не одна шкала.

Вход — дамп LLM-страниц Levels.fyi (`/companies/<slug>/salaries/<family>.md`),
собранный вне репозитория: MCP отдаёт только западные компании, страницы .md
открыты для агентов и содержат медиану и разбивку по уровням.

Ключ доступа к снимку — имя компании в hh, а оно грязное: «МАГНИТ, Розничная
сеть», «RWB (Wildberries & Russ)», «СБЕР». Поэтому ALIASES — точный список
соответствий, а не поиск подстроки: «Газпром нефть» и «Газпром» — разные
юрлица, «СберСтрахование» и «СБЕР» — тоже, и склеивать их молча нельзя.

Запуск:
    python3 scripts/build_benchmarks.py                  # путь по умолчанию
    python3 scripts/build_benchmarks.py --source /path/to/companies.json
"""

import argparse
import json
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "data" / "levels-fyi.json"
DEFAULT_SOURCE = Path(
    "/Users/nikitaboarkin/Desktop/00 obsidian/obsidian/data/levels-fyi-2026-12-07/companies.json"
)

# Подписи семейств — как их называет сам Levels.fyi, а не наши роли снимка:
# «продуктовый аналитик» и Product Manager — разные профессии, и притворяться,
# что это одна таксономия, значит соврать в таблице.
FAMILIES = {
    "da": "Аналитик данных",
    "ds": "Data Scientist",
    "pm": "Продакт-менеджер",
    "ba": "Бизнес-аналитик",
}

# Нормализованное имя компании в hh → слаг Levels.fyi. Только точное совпадение
# после `normalize()`: подстроки склеили бы «Газпром нефть» с «Газпром».
ALIASES = {
    "ozon": "ozon",
    "сбер": "sberbank",
    "сбербанк": "sberbank",
    "sberbank": "sberbank",
    "магнит": "magnit",
    "магнит розничная сеть": "magnit",
    "wildberries": "wildberries",
    "вайлдберриз": "wildberries",
    "rwb wildberries russ": "wildberries",
    "vk": "vk",
    "вконтакте": "vk",
    "мтс": "mts",
    "альфа банк": "alfa-bank",
    "альфабанк": "alfa-bank",
    "х5": "x5-retail-group",
    "x5": "x5-retail-group",
    "х5 group": "x5-retail-group",
    "т банк": "tinkoff-bank",
    "тбанк": "tinkoff-bank",
    "тинькофф": "tinkoff-bank",
    "яндекс": "yandex",
    "yandex": "yandex",
    "авито": "avito",
    "avito": "avito",
    "lamoda": "lamoda",
    "amazon": "amazon",
    "jetbrains": "jetbrains",
    "wise": "wise",
    "indrive": "indriver",
    "sumup": "sumup",
    "hellofresh": "hellofresh",
}

LEGAL = ("ооо", "ао", "пао", "оао", "зао", "ип", "группа компаний", "гк")


def normalize(name):
    """То же правило, что `normalizeName()` в `src/lib/benchmark.ts`.

    Нижний регистр, «ё» → «е», пунктуация → пробел, служебные формы срезаются.
    Обе стороны обязаны нормализовать одинаково, иначе матч развалится молча.
    """
    low = (name or "").lower().replace("ё", "е")
    cleaned = "".join(char if char.isalnum() else " " for char in low)
    words = [word for word in cleaned.split() if word]
    while words and words[0] in LEGAL:
        words.pop(0)
    return " ".join(words)


def pack_company(slug, payload):
    families = {}
    for key, family in (payload.get("families") or {}).items():
        if key not in FAMILIES or family.get("status") != "ok":
            continue
        median = family.get("median")
        if not median:
            continue
        levels = [
            {"level": str(row.get("level")), "median": round(row["median"])}
            for row in family.get("levels") or []
            if row.get("level") and row.get("median")
        ]
        families[key] = {
            "median": round(median),
            "currency": family.get("currency") or "USD",
            "location": family.get("location") or "",
            "levels": levels,
        }
    if not families:
        return None
    return {
        "name": payload.get("families", {}).get("da", {}).get("vault_name") or slug,
        "url": f"https://www.levels.fyi/companies/{slug}/salaries",
        "families": {key: families[key] for key in FAMILIES if key in families},
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--source", default=str(DEFAULT_SOURCE))
    parser.add_argument(
        "--date",
        default=date.today().isoformat(),
        help="дата среза Levels.fyi (не дата запуска: дамп снимают реже, чем гоняют сборку)",
    )
    args = parser.parse_args()

    source = Path(args.source)
    if not source.exists():
        raise SystemExit(f"нет дампа Levels.fyi: {source}")
    raw = json.loads(source.read_text(encoding="utf-8"))

    companies = {}
    for slug, payload in raw.items():
        packed = pack_company(slug, payload)
        if packed:
            companies[slug] = packed
    if not companies:
        raise SystemExit("в дампе нет ни одной компании с медианой")

    # Алиасы чистим от ссылок на компании, которых нет в дампе: битая ссылка в
    # таблице хуже отсутствующей строки.
    aliases = {name: slug for name, slug in ALIASES.items() if slug in companies}
    dropped = sorted(slug for slug in set(ALIASES.values()) if slug not in companies)

    payload = {
        "source": "Levels.fyi",
        "site": "https://www.levels.fyi",
        "collected": args.date,
        "families": FAMILIES,
        "aliases": aliases,
        "companies": companies,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    rows = sum(len(item["families"]) for item in companies.values())
    print(f"компаний: {len(companies)} · строк роль×компания: {rows}")
    print(
        f"алиасов: {len(aliases)}" + (f" · без компании: {dropped}" if dropped else "")
    )
    print(f"файл: {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
