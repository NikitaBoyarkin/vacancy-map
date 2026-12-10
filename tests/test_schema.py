"""У каждой страницы честная schema.org-разметка, а не дефолтный `Dataset`.

`Base.astro` печатает `Dataset`, если страница не передала свой блок. `Dataset`
правдив только для карты (`/`) и `/eda/` — они и правда публикуют набор данных.
Для 404, вакансии и списка работодателей это ложь в разметке: поисковик получает
«набор данных» вместо страницы.

Тест статический: он читает `.astro`-файлы, а не собранный HTML, — поэтому
падает раньше сборки и не требует `docs/`. Имя функции-билдера ловится, чтобы
`webPage` нельзя было подменить обратно на `dataset`.

С версии с двумя языками маршрут может быть тонким: файл в `src/pages/` вызывает
компонент из `src/components/pages/`, и `<Base>` живёт там. `tests/support.py`
разрешает такую ссылку, поэтому проверка идёт по телу страницы, а не по обёртке.
"""

import re
import unittest

from support import COMPONENT_PAGES, PAGES, page_files, resolve_source

# Страницы, для которых `Dataset` из `Base` — правда: карта публикует срез,
# `/eda/` — агрегаты того же среза. Английские двойники входят сюда же: это те
# же страницы, только на другом языке, и `jsonLd` им передавать нельзя —
# иначе обратная проверка ниже падает на верной странице.
DATASET_PAGES = ("index.astro", "eda.astro", "en/index.astro", "en/eda.astro")

# Билдер, который обязан стоять на странице. Ключ — имя файла относительно
# `src/pages`, значение — имя функции из `src/lib/schema.ts`.
EXPECTED_BUILDER = {
    "404.astro": "webPage",
    "about.astro": "webPage",
    "changes/[...slug].astro": "webPage",
    "company/[slug].astro": "organization",
    "company/index.astro": "collectionPage",
    "role/[role].astro": "collectionPage",
    "role/index.astro": "collectionPage",
    "vacancy/[id].astro": "jobPosting",
    "vacancy/index.astro": "collectionPage",
}

BASE_TAG = re.compile(r"<Base\b[^>]*>", re.DOTALL)


def page_text(rel: str) -> str:
    """Тело страницы: сам файл, если он рисует `<Base>`, иначе её компонент."""
    source = resolve_source(PAGES / rel)
    assert source is not None, f"{rel}: не найден <Base> ни в файле, ни в компоненте"
    return source.read_text(encoding="utf-8")


class EveryPageHasJsonLdTest(unittest.TestCase):
    def test_pages_were_actually_found(self):
        # Пустой rglob прошёл бы все проверки ниже молча — это и есть ложный зелёный.
        self.assertGreater(len(page_files()), len(DATASET_PAGES))

    def test_every_page_resolves_to_a_base(self):
        for page in page_files():
            rel = page.relative_to(PAGES).as_posix()
            with self.subTest(page=rel):
                self.assertIsNotNone(
                    resolve_source(page),
                    f"{rel}: нет ни <Base>, ни ссылки на src/components/pages/",
                )

    def test_no_page_silently_falls_back_to_dataset(self):
        for page in page_files():
            rel = page.relative_to(PAGES).as_posix()
            if rel in DATASET_PAGES:
                continue
            with self.subTest(page=rel):
                text = page_text(rel)
                tags = BASE_TAG.findall(text)
                self.assertTrue(tags, f"{rel}: нет тега <Base>")
                self.assertTrue(
                    any("jsonLd" in tag for tag in tags),
                    f"{rel}: <Base> без jsonLd — страница получит дефолтный Dataset",
                )

    def test_dataset_pages_do_not_pass_their_own_block(self):
        # Обратная сторона контракта: дефолт остаётся дефолтом, а не копией.
        for rel in DATASET_PAGES:
            with self.subTest(page=rel):
                text = page_text(rel)
                for tag in BASE_TAG.findall(text):
                    self.assertNotIn(
                        "jsonLd", tag, f"{rel}: jsonLd переопределяет Dataset"
                    )


class BuilderMatchesPageTypeTest(unittest.TestCase):
    def test_each_page_uses_its_own_builder(self):
        for rel, builder in EXPECTED_BUILDER.items():
            with self.subTest(page=rel, builder=builder):
                text = page_text(rel)
                self.assertIn(
                    f"{builder}(",
                    text,
                    f"{rel}: нет вызова {builder}()",
                )

    def test_not_found_page_is_noindex_and_not_a_dataset(self):
        text = page_text("404.astro")
        self.assertIn("noindex", text, "404.astro: страница попадёт в индекс")
        self.assertNotIn("dataset(", text, "404.astro: Dataset вместо WebPage")
        self.assertNotIn('"Dataset"', text, "404.astro: тип Dataset в разметке")

    def test_not_found_links_back_to_sections(self):
        """404 рендерит полный список разделов из навигации, а не свой огрызок.

        Раньше здесь стояли четыре ссылки руками, и «Города», «Граф», «Метод»
        и «Изменения» на странице ошибки отсутствовали. Теперь источник один —
        `navItems()`, поэтому проверяется механизм, а не совпадение строк.
        """
        text = page_text("404.astro")
        self.assertIn("navItems(", text, "404.astro: список разделов не из navItems()")
        self.assertIn(
            "NAV.map", text, "404.astro: разделы перечислены руками, а не из навигации"
        )
        nav_source = (PAGES.parent / "lib" / "site.ts").read_text(encoding="utf-8")
        for target in ("role/", "company/", "city/", "graph/", "eda/", "about/"):
            with self.subTest(target=target):
                self.assertIn(
                    f'"{target}"', nav_source, f"site.ts: navItems не содержит {target}"
                )


if __name__ == "__main__":
    unittest.main()
