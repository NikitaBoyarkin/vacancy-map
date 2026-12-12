"""Описание вакансии обязано доехать до собранной страницы, а не остаться в кэше.

Проверяется рендер, а не шаблон: `docs/vacancy/<id>/index.html` — это то, что
увидит читатель и поисковик. Шаблон может быть верным, а сборка — потерять блок.

Запуск: python3 -m unittest discover tests
"""

import html
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "descriptions"
MARKET = ROOT / "public" / "assets" / "vacancies.json"
PAGES = ROOT / "docs" / "vacancy"
ANCHOR = 'data-description-id="{}"'


def latest_cache():
    files = sorted(CACHE.glob("*.json")) if CACHE.exists() else []
    return files[-1] if files else None


def fold(text):
    """Текст для сравнения «есть ли это на странице»: типографские кавычки и
    тире, которыми Astro заменяет прямые, не должны делать проверку ложной."""
    text = html.unescape(text)
    for source, target in (
        ("\u2018", "'"),
        ("\u2019", "'"),
        ("\u201c", '"'),
        ("\u201d", '"'),
        ("\u00ab", '"'),
        ("\u00bb", '"'),
        ("\u2013", "-"),
        ("\u2014", "-"),
    ):
        text = text.replace(source, target)
    return re.sub(r"\s+", " ", text)


def readable_line(markdown):
    """Строка, которая в HTML останется одной строкой текста: без разметки,
    которая режет её на теги (`**`, ссылки, `code`)."""
    for line in markdown.split("\n"):
        cleaned = line.strip()
        cleaned = re.sub(r"^(#{1,6}\s*|[-*]\s+|\d+\.\s+)", "", cleaned).strip()
        if len(cleaned) < 24:
            continue
        if any(marker in cleaned for marker in ("*", "](", "`", "|")):
            continue
        return cleaned
    return None


class DescriptionsOnPageTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.cache_file = latest_cache()
        if cls.cache_file is None:
            raise unittest.SkipTest(
                "кэша описаний нет: data/crawl/normalize.py ещё не запускался"
            )
        payload = json.loads(cls.cache_file.read_text(encoding="utf-8"))
        cls.snapshot = payload["snapshot"]
        cls.items = payload["items"]
        published = {
            str(row[0])
            for row in json.loads(MARKET.read_text(encoding="utf-8"))["vacancies"]
        }
        cls.published = published

    def test_cache_is_inside_snapshot(self):
        """Кэш — подмножество снимка: описание вакансии, которой на сайте нет,
        это строка, которую никто никогда не прочитает и не удалит."""
        outside = sorted(set(self.items) - self.published)
        self.assertEqual(
            [], outside[:10], f"{len(outside)} описаний вне снимка {self.snapshot}"
        )

    def test_cache_holds_no_network_failures(self):
        """`blocked` (капча hh) и `error` (сеть) — факты о нашей связи, а не о
        вакансии. В кэше им не место: иначе снятую вакансию не отличить от той,
        которую мы не смогли скачать."""
        states = {item.get("state") for item in self.items.values()}
        self.assertTrue(
            states <= {"ok", "unavailable"}, f"в кэше состояния сети: {sorted(states)}"
        )

    def test_every_description_renders(self):
        self.assertTrue(self.items, "кэш описаний пуст")
        broken = []
        for vid, item in self.items.items():
            page = PAGES / vid / "index.html"
            if not page.exists():
                broken.append(f"{vid}: нет страницы")
                continue
            raw = page.read_text(encoding="utf-8")
            if ANCHOR.format(vid) not in raw:
                broken.append(f"{vid}: нет якоря описания")
                continue
            if 'id="описание-вакансии"' not in raw:
                broken.append(f"{vid}: нет заголовка «Описание вакансии»")
                continue
            line = readable_line(item.get("markdown") or "")
            if line and fold(line[:40]) not in fold(raw):
                broken.append(f"{vid}: текста описания нет на странице")
        self.assertEqual([], broken[:10], f"{len(broken)} страниц без описания")

    def test_description_is_not_executable(self):
        """Описание — чужой HTML, прогнанный через Markdown. Если в собранной
        секции появился тег (`<script>`, `<img onerror>`, `<iframe>`, `<style>`)
        или `javascript:`, значит нормализатор пропустил разметку, а не
        «повезло с вакансией». `<3` в тексте — не тег: `&lt;3` и есть ответ."""
        bad = []
        for vid, item in self.items.items():
            page = PAGES / vid / "index.html"
            if not page.exists():
                continue
            raw = page.read_text(encoding="utf-8")
            start = raw.find(ANCHOR.format(vid))
            end = raw.find('<section class="vacancy-contacts"', start)
            chunk = raw[start : end if end != -1 else len(raw)]
            if re.search(
                r"<(?:script|iframe|style|object|embed|img|svg|form|input)\b"
                r"|javascript:",
                chunk,
                re.I,
            ):
                bad.append(vid)
        self.assertEqual(
            [], bad[:10], f"{len(bad)} страниц с исполняемой разметкой в описании"
        )

    def test_cached_markdown_has_no_raw_tags(self):
        """Инвариант кэша, а не страницы: текст работодателя не содержит
        незаэкранированных тегов. `<3` (эмодзи) — допустимый текст, `<img` — нет."""
        bad = [
            vid
            for vid, item in self.items.items()
            if re.search(r"(?<!\\)<[A-Za-z/!]", item.get("markdown") or "")
        ]
        self.assertEqual([], bad[:10], f"{len(bad)} описаний с сырой разметкой")

    def test_english_page_marks_the_russian_block(self):
        """Русский текст объявления на `/en/` объявлен русским: иначе скринридер
        читает его английскими правилами (WCAG 2.2 SC 3.1.2)."""
        pages = []
        for vid in self.items:
            page = ROOT / "docs" / "en" / "vacancy" / vid / "index.html"
            if page.exists():
                pages.append((vid, page))
        self.assertTrue(pages, "нет английских страниц вакансий — соберите docs/")
        vid, page = pages[0]
        raw = page.read_text(encoding="utf-8")
        anchor = ANCHOR.format(vid)
        before = raw[: raw.find(anchor)]
        self.assertIn(
            'lang="ru"',
            before[-400:],
            f"/en/vacancy/{vid}/: блок описания не объявлен русским",
        )


if __name__ == "__main__":
    unittest.main()
