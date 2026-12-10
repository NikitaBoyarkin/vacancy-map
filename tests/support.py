"""Общий разбор структуры страниц для тестов, читающих исходники.

Страница теперь может быть тонким маршрутом: сам файл в `src/pages/` держит
только `getStaticPaths` и вызов компонента, а `<Base>`, числа и разметка лежат
в `src/components/pages/`. Это одна реализация на два языка (русский в корне,
английский под `/en/`), и тест, который читает только `src/pages/**`, молча
перестал бы видеть содержимое — то есть стал бы зелёным на сломанной странице.

`resolve_source()` отвечает на вопрос «где на самом деле лежит тело страницы»:
сам файл, если в нём есть `<Base>`, иначе — компонент, на который он ссылается.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PAGES = ROOT / "src" / "pages"
COMPONENT_PAGES = ROOT / "src" / "components" / "pages"

# `import AboutPage from "../components/pages/AboutPage.astro";`
_COMPONENT_IMPORT = re.compile(
    r'import\s+\w+\s+from\s+"([^"]*components/pages/[^"]+\.astro)"'
)


def page_files() -> list[Path]:
    """Все маршруты сборки, включая английские (`src/pages/en/**`)."""
    return sorted(PAGES.rglob("*.astro"))


def resolve_source(page: Path) -> Path | None:
    """Файл, который действительно рендерит страницу, или `None`.

    `None` — страница, которая не рисует `<Base>` и не делегирует компоненту:
    такая страница унаследует дефолтный `Dataset` из `Base` и соврёт в
    разметке. Проверяющий тест обязан упасть, а не пропустить её.
    """
    text = page.read_text(encoding="utf-8")
    if "<Base" in text:
        return page
    match = _COMPONENT_IMPORT.search(text)
    if not match:
        return None
    target = (page.parent / match.group(1)).resolve()
    return target if target.exists() else None
