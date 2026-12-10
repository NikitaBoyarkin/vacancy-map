"""Английская версия существует и связана с русской.

Три обещания, которые нельзя проверить глазами на 1636 страницах:

1. **У каждой русской страницы есть английский двойник.** `getStaticPaths` у
   двух маршрутов общий (`src/lib/routes.ts`), но это соглашение, а не
   механизм: разойдись они — половина сайта потеряет язык молча.
2. **Английская страница объявляет себя английской.** `<html lang="en">`
   читает и скринридер, и поисковик; без атрибута английский текст
   произносится русскими правилами.
3. **Пара ссылается друг на друга через `hreflang`.** Иначе поисковик считает
   английскую страницу дублем русского текста, а не переводом.

Тест читает закоммиченный `docs/`, как `test_sitemap_parity.py`: нет сборки —
нечего проверять, тест пропускается, а не падает.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"

HTML_LANG = re.compile(r'<html[^>]*\blang="([^"]+)"')
HREFLANG = re.compile(
    r'<link[^>]*rel="alternate"[^>]*hreflang="([^"]+)"[^>]*href="([^"]+)"'
)
CANONICAL = re.compile(r'<link[^>]*rel="canonical"[^>]*href="([^"]+)"')
# Переключатель языка в боковом меню: `<a>`/`<span>` с классом `lang-switch-link`.
SWITCH_BLOCK = re.compile(r'<div class="lang-switch".*?</div>', re.S)
SWITCH_ITEM = re.compile(
    r'<(a|span)([^>]*class="lang-switch-link[^"]*"[^>]*)>\s*([A-Z]{2})\s*</\1>'
)
ATTR = lambda html, name: (re.search(rf'\b{name}="([^"]*)"', html) or [None, None])[1]  # noqa: E731

# `404.html` — одна страница на оба языка, пары у неё нет: адрес потерянной
# страницы не говорит, на каком языке её искали.
NO_TWIN = {"404.html"}


def pages(subdir: str = "") -> list[Path]:
    """Собранные `index.html` одного дерева; `subdir` — `""` или `"en"`.

    Без `subdir` английское дерево исключается явно: `rglob` по `docs/` находит
    и `docs/en/**`, и тогда «русских» страниц оказывалось вдвое больше, а у
    каждой английской требовался двойник — тест падал на верной сборке.
    """
    root = DOCS / subdir if subdir else DOCS
    return sorted(
        page
        for page in root.rglob("index.html")
        if subdir or page.relative_to(DOCS).parts[0] != "en"
    )


def rel(path: Path) -> str:
    """Путь страницы от корня `docs/`: `en/city/moskva/`; корень — пустая строка."""
    parent = path.parent.relative_to(DOCS).as_posix()
    return "" if parent == "." else parent


def twin(path: Path) -> Path:
    """`docs/about/index.html` → `docs/en/about/index.html` и наоборот."""
    return DOCS / "en" / path.parent.relative_to(DOCS) / "index.html"


def switch_items(html: str) -> dict[str, str]:
    """`{"ru": "<a …>RU</a>", "en": "<span …>EN</span>"}` из бокового меню.

    Ключ — код языка из подписи: он есть и у активного `<span>`, и у ссылки,
    а `hreflang` у активного элемента нет.
    """
    block = SWITCH_BLOCK.search(html)
    if block is None:
        return {}
    return {
        label.lower(): f"<{tag}{attrs}>{label}</{tag}>"
        for tag, attrs, label in SWITCH_ITEM.findall(block.group(0))
    }


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class EnglishTwinTest(unittest.TestCase):
    def test_every_russian_page_has_an_english_twin(self):
        missing = [rel(page) for page in pages() if not twin(page).exists()]
        self.assertEqual(missing, [], "страницы без английской версии")

    def test_english_tree_has_no_orphans(self):
        russian = {rel(page) for page in pages()}
        orphans = [
            rel(page) for page in pages("en") if rel(page)[len("en/") :] not in russian
        ]
        self.assertEqual(orphans, [], "английские страницы без русской пары")

    def test_both_trees_are_non_empty(self):
        # Пустой набор прошёл бы проверки выше молча — это и есть ложный зелёный.
        self.assertGreater(len(pages()), 100, "русское дерево пустое")
        self.assertGreater(len(pages("en")), 100, "английское дерево пустое")


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class LanguageDeclarationTest(unittest.TestCase):
    def test_english_pages_declare_english(self):
        wrong = [
            rel(page)
            for page in pages("en")
            if HTML_LANG.search(page.read_text(encoding="utf-8")).group(1) != "en"
        ]
        self.assertEqual(wrong, [], 'английская страница без <html lang="en">')

    def test_russian_pages_declare_russian(self):
        # 404 двуязычен, но объявлен русским: русский блок в нём первый.
        wrong = [
            rel(page)
            for page in pages()
            if HTML_LANG.search(page.read_text(encoding="utf-8")).group(1) != "ru"
        ]
        self.assertEqual(wrong, [], 'русская страница без <html lang="ru">')


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class HreflangTest(unittest.TestCase):
    def test_pair_points_at_each_other(self):
        for page in pages():
            ru_html = page.read_text(encoding="utf-8")
            en_page = twin(page)
            if not en_page.exists():
                continue
            en_html = en_page.read_text(encoding="utf-8")
            ru_canonical = CANONICAL.search(ru_html).group(1)
            en_canonical = CANONICAL.search(en_html).group(1)
            with self.subTest(page=rel(page)):
                self.assertNotEqual(
                    ru_canonical, en_canonical, "у пары одинаковый canonical"
                )
                ru_alternates = dict(HREFLANG.findall(ru_html))
                en_alternates = dict(HREFLANG.findall(en_html))
                self.assertEqual(
                    ru_alternates.get("en"),
                    en_canonical,
                    "русская страница не ссылается на английскую",
                )
                self.assertEqual(
                    en_alternates.get("ru"),
                    ru_canonical,
                    "английская страница не ссылается на русскую",
                )
                self.assertEqual(
                    ru_alternates.get("x-default"),
                    ru_canonical,
                    "x-default ведёт не на русскую версию",
                )

    def test_404_has_no_dangling_alternates(self):
        html = (DOCS / "404.html").read_text(encoding="utf-8")
        self.assertNotIn(
            'rel="alternate"', html, "404 обещает пару языков, которой у неё нет"
        )


@unittest.skipUnless(DOCS.exists(), "нет собранного docs/ — сначала bun run build")
class LanguageSwitcherTest(unittest.TestCase):
    def test_sidebar_has_both_languages(self):
        for page in (DOCS / "index.html", DOCS / "en" / "index.html"):
            with self.subTest(page=rel(page)):
                items = switch_items(page.read_text(encoding="utf-8"))
                self.assertEqual(
                    set(items), {"ru", "en"}, "переключатель без одного из языков"
                )

    def test_active_language_is_not_a_link(self):
        """Текущий язык — `<span aria-current>`, а не ссылка на саму себя."""
        block = SWITCH_BLOCK.search(
            (DOCS / "en" / "index.html").read_text(encoding="utf-8")
        )
        self.assertIsNotNone(block, "в меню нет переключателя языка")
        items = SWITCH_ITEM.findall(block.group(0))
        active = [
            (tag, attrs, label)
            for tag, attrs, label in items
            if 'aria-current="true"' in attrs
        ]
        self.assertEqual(len(active), 1, "текущий язык отмечен не один раз")
        tag, attrs, label = active[0]
        self.assertEqual(label, "EN", "на английской странице отмечен не английский")
        self.assertEqual(tag, "span", "текущий язык остался ссылкой на саму себя")
        self.assertIsNone(ATTR(attrs, "href"), "у текущего языка есть href")

    def test_switcher_keeps_the_page(self):
        """Ссылка ведёт на ту же страницу, а не на главную чужого языка."""
        page = DOCS / "en" / "city" / "moskva" / "index.html"
        if not page.exists():
            self.skipTest("нет английской страницы города")
        items = switch_items(page.read_text(encoding="utf-8"))
        self.assertTrue(
            'href="/vacancy-map/city/moskva/"' in items.get("ru", ""),
            f"переключатель на русский уводит не туда: {items.get('ru')}",
        )


if __name__ == "__main__":
    unittest.main()
