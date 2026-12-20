"""Три раздела в шапке: те же, что в меню, и подсвечен ровно один.

Шапка держит быстрые ссылки «Вакансии», «Аналитика», «Компании» рядом со
знаком (`SiteNav.astro`). Обещаний три, и каждое проверяется на собранном
`docs/`, а не на исходнике: разметка в `.astro` ничего не доказывает, если
сборка не вывела её в HTML.

1. Полоса есть на каждой странице ровно одна, и в ней ровно три ссылки.
2. Ссылки ведут на настоящие разделы языка страницы: русская шапка — на
   русские адреса, английская — на `/en/`, иначе перевод уводил бы читателя
   в чужой раздел.
3. `aria-current="page"` стоит не больше чем на одной ссылке и именно на той,
   чей раздел открыт: подсветка — единственное, что отличает текущий раздел от
   соседних, и «две активных» читались бы как сломанное меню.

Четвёртая часть — поведение на узком экране: пилюли прячутся медиазапросом
(иначе шапка переносится и поиск уезжает). Отсутствие правила проверяется по
собранному CSS, потому что `display: none` в исходнике и в минифицированной
сборке выглядят по-разному.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"

SECTION_NAV = re.compile(r'<nav class="site-sections"[^>]*>(.*?)</nav>', re.DOTALL)
LINKS = re.compile(r'<a href="([^"]+)"([^>]*)>')

SECTIONS = {
    "ru": ["/vacancy-map/vacancy/", "/vacancy-map/eda/", "/vacancy-map/company/"],
    "en": [
        "/vacancy-map/en/vacancy/",
        "/vacancy-map/en/eda/",
        "/vacancy-map/en/company/",
    ],
}

# Страница → адрес раздела, который на ней подсвечен. `None` — страница вне
# трёх быстрых разделов: шапка там не называет ни один из них текущим.
ACTIVE = {
    "index.html": None,
    "vacancy/index.html": "/vacancy-map/vacancy/",
    "vacancy/140618954/index.html": "/vacancy-map/vacancy/",
    "eda/index.html": "/vacancy-map/eda/",
    "company/index.html": "/vacancy-map/company/",
    "en/index.html": None,
    "en/vacancy/index.html": "/vacancy-map/en/vacancy/",
    "en/eda/index.html": "/vacancy-map/en/eda/",
    "en/company/index.html": "/vacancy-map/en/company/",
}


def _sections(html: str) -> str | None:
    match = SECTION_NAV.search(html)
    return match.group(1) if match else None


class HeaderSections(unittest.TestCase):
    maxDiff = None

    @classmethod
    def setUpClass(cls) -> None:
        if not DOCS.exists():
            raise unittest.SkipTest("нет собранного docs/ — сначала bun run build")

    def read(self, relative: str) -> str:
        return (DOCS / relative).read_text(encoding="utf-8")

    def test_every_page_carries_three_section_links(self) -> None:
        pages = sorted(DOCS.rglob("*.html"))
        self.assertTrue(pages, "в docs/ нет ни одной страницы")
        for path in pages:
            relative = path.relative_to(DOCS).as_posix()
            # `404.html` собирается из того же `Base`, но лежит вне дерева
            # языков: язык на ней — русский по умолчанию.
            lang = "en" if relative.startswith("en/") else "ru"
            with self.subTest(page=relative):
                body = _sections(path.read_text(encoding="utf-8"))
                self.assertIsNotNone(body, "в шапке нет полосы `.site-sections`")
                hrefs = [href for href, _ in LINKS.findall(body)]
                self.assertEqual(
                    hrefs,
                    SECTIONS[lang],
                    "шапка ведёт не на те разделы (или порядок разъехался с меню)",
                )

    def test_active_section_matches_the_page(self) -> None:
        for relative, expected in ACTIVE.items():
            with self.subTest(page=relative):
                body = _sections(self.read(relative))
                self.assertIsNotNone(body, f"{relative}: полосы нет")
                current = [
                    href
                    for href, rest in LINKS.findall(body)
                    if 'aria-current="page"' in rest
                ]
                self.assertLessEqual(
                    len(current), 1, "подсвечено больше одного раздела"
                )
                self.assertEqual(current, [expected] if expected else [])

    def test_section_links_are_unique_and_named(self) -> None:
        for relative in ("index.html", "en/company/index.html"):
            with self.subTest(page=relative):
                body = _sections(self.read(relative))
                self.assertIsNotNone(body)
                self.assertEqual(body.count("<a "), 3, "в полосе не три ссылки")
                labels = re.findall(r"<span>([^<>]+)</span>", body)
                self.assertEqual(len(labels), 3, "у ссылки нет подписи")
                for label in labels:
                    self.assertTrue(label.strip(), "пустая подпись ссылки")

    def test_each_section_link_carries_the_menu_icon(self) -> None:
        """Иконка в пилюле — та же, что у пункта меню.

        Сравнивается собранная разметка, а не исходник: если иконку в шапке
        однажды скопируют текстом, а не возьмут из `NAV_ICONS`, `company/` в
        шапке и в панели разъедутся — и тест это поймает. Пустой `<svg>` тоже
        красный: раздел без иконки рисовал бы пустой квадрат.
        """
        icon = re.compile(r'<svg class="icon"[^>]*>(.*?)</svg>', re.DOTALL)
        for relative in ("index.html", "company/index.html", "en/eda/index.html"):
            with self.subTest(page=relative):
                header = _sections(self.read(relative))
                sidebar = self.read(relative)
                menu_start = sidebar.find('<nav class="side-nav">')
                self.assertNotEqual(menu_start, -1, "в разметке нет меню разделов")
                panel = sidebar[menu_start:]

                pairs = re.findall(
                    r'<a href="([^"]+)"[^>]*>(.*?)</a>', header or "", re.DOTALL
                )
                self.assertEqual(len(pairs), 3, "в шапке не три ссылки")

                for href, inner in pairs:
                    with self.subTest(page=relative, href=href):
                        self.assertIn('class="icon"', inner, "у пилюли нет иконки")
                        paths = icon.findall(inner)
                        self.assertEqual(len(paths), 1, "иконка не одна")
                        self.assertTrue(paths[0].strip(), "иконка пилюли пустая")
                        menu_href = f'href="{href}"'
                        menu = re.search(
                            rf"<a {menu_href}[^>]*>(.*?)</a>", panel, re.DOTALL
                        )
                        self.assertIsNotNone(
                            menu, f"в меню нет пункта {href}: шапка ведёт не туда"
                        )
                        menu_icon = icon.findall(menu.group(1))
                        self.assertEqual(
                            paths,
                            menu_icon,
                            "иконка в шапке не совпадает с иконкой меню",
                        )

    def test_pills_hide_before_the_header_wraps(self) -> None:
        css = "\n".join(
            path.read_text(encoding="utf-8") for path in (DOCS / "_astro").glob("*.css")
        )
        self.assertIn(".site-sections", css, "в сборке нет стилей полосы")

        # Минификатор переписывает `max-width: 900px` в диапазонный синтаксис
        # `width<=900px`, поэтому условие не сравнивается строкой: ищем блок
        # `@media`, внутри которого полоса скрыта, и требуем в условии `900px`.
        blockers = []
        for match in re.finditer(r"@media([^{]*)\{", css):
            depth, index = 1, match.end()
            while index < len(css) and depth:
                depth += {"{": 1, "}": -1}.get(css[index], 0)
                index += 1
            block = css[match.end() : index]
            if re.search(r"\.site-sections\s*\{\s*display:\s*none", block):
                blockers.append(match.group(1))

        self.assertTrue(blockers, "полоса разделов не прячется ни одним медиазапросом")
        self.assertTrue(
            any("900px" in condition for condition in blockers),
            f"полоса прячется не на 900px: {blockers}",
        )


if __name__ == "__main__":
    unittest.main()
