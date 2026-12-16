"""Бюджет первого кадра карты: сколько байт тянется до «карта готова».

Тест держит решение из `design-plans/2026-12-11-map-fast-start.md`: первый
кадр — марки городов, а не подложка, поиск и контакты. Ни один из этих трёх
файлов не должен вернуться на критический путь незаметно, и сумма того, что
реально тянется до `html[data-rendered]`, не должна вырасти.

Считается не «вес страницы», а **вес критического пути**: preload, стили,
скрипты входа и все их статические импорты (их браузер тоже обязан скачать
до исполнения). Динамические `import()` не считаются — они и есть то, что
сняли с пути.

Время в секундах этим тестом не проверяется: оно плавает от машины к машине.
Для времени есть `scripts/perf.py`.

std, не pytest: у проекта нет зависимостей.
Запуск: `bun run build` затем `python3 -m unittest tests.test_page_weight`.
"""

import gzip
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"

# Порог — по факту замера 2026-12-11 после правок: 150 КБ. Сравнивать с тем,
# что было, «в лоб» нельзя: состав пути поменялся (preload данных добавлен,
# `skills`/`contacts` сняты), и вес мерил бы перекладку, а не скорость.
# Сравнение по времени и разбор — в design-plans/2026-12-11-map-fast-start.md.
# 2026-12-11, вечер: d3 убран (камера и join'ы свои), три файла снимка вшиты в
# HTML — путь 148,9 → 132,8 КБ gz. Порог 140 КБ: запас 5 %, шрифт или снимок
# целиком — уже превышение. Разбор — design-plans/2026-12-11-map-without-d3.md.
BUDGET_KB = 140

# Файлы, которые на первом кадре не нужны и перечислены здесь не для красоты:
# если кто-то вернёт им preload, тест покраснеет с объяснением.
DEFERRED = ("skills.json", "contacts.json")


def gz(path: Path) -> int:
    """Вес в том виде, в каком он уедет читателю: Pages отдаёт gzip."""
    raw = path.read_bytes()
    return len(gzip.compress(raw, 6))


class CriticalPath(unittest.TestCase):
    def setUp(self):
        # `docs/` лежит в репозитории: его отсутствие — дефект сборки, а не
        # нормальное состояние, поэтому провал, а не skip. Иначе «сайт не
        # собрался» выглядит как зелёный прогон.
        self.assertTrue(
            (DOCS / "index.html").exists(),
            "нет docs/index.html — соберите: bun run build",
        )
        self.html = (DOCS / "index.html").read_text(encoding="utf-8")
        self.base = re.search(
            r'<link rel="canonical" href="https://[^"]*?(/[\w-]+/)">', self.html
        )
        self.prefix = self.base.group(1) if self.base else "/"
        self.urls = self._critical_urls()

    # ---------- сбор набора ----------

    def _local(self, url: str) -> Path | None:
        if url.startswith("http") or url.startswith("//"):
            return None
        path = (
            DOCS / url[len(self.prefix) :]
            if url.startswith(self.prefix)
            else DOCS / url.lstrip("/")
        )
        return path if path.is_file() else None

    def _critical_urls(self) -> list[str]:
        urls = []

        # 1. Сам HTML — он и есть первый байт.
        urls.append(self.prefix)

        # 2. Всё, что объявлено в <head> как preload, и стили. `fetchpriority="low"`
        #    — это объявленное «уступи первому кадру» (подложка), а не блокирующий
        #    ресурс: считать её в бюджете значит давать реальному регрессу ~21 %
        #    форы (81 КБ raw / 28 КБ gz).
        for match in re.finditer(
            r'<link rel="(preload|modulepreload|stylesheet)"[^>]*>', self.html
        ):
            tag = match.group(0)
            if 'fetchpriority="low"' in tag:
                continue
            href = re.search(r'href="([^"]+)"', tag)
            if href:
                urls.append(href.group(1))

        # 3. Входные скрипты страницы в порядке появления в HTML.
        entries = re.findall(r'<script type="module" src="([^"]+)"', self.html)
        urls.extend(entries)

        # 4. Их статические импорты — по графу, а не по догадке.
        seen = {url.split("_astro/")[-1] for url in entries if "_astro/" in url}
        queue = list(seen)
        while queue:
            name = queue.pop()
            chunk = DOCS / "_astro" / name
            if not chunk.is_file():
                continue
            for dep in re.findall(
                r'from\s*"(\./[^"]+\.js)"', chunk.read_text(encoding="utf-8")
            ):
                dep_name = dep[2:]
                if dep_name in seen:
                    continue
                seen.add(dep_name)
                queue.append(dep_name)
                urls.append(f"{self.prefix}_astro/{dep_name}")
        return urls

    # ---------- проверки ----------

    def test_deferred_files_stay_off_the_critical_path(self):
        head = self.html.split("</head>")[0]
        for name in DEFERRED:
            with self.subTest(file=name):
                self.assertNotIn(
                    name,
                    head,
                    f"{name} снова в <head>: он не нужен на первом кадре "
                    "(см. design-plans/2026-12-11-map-fast-start.md)",
                )

    def test_font_preloads_match_font_face_src(self):
        """Preload шрифта обязан совпадать с `src` в `@font-face` дословно.

        даже query-строкой. `rubik-latin…woff2?v=2` и `rubik-latin…woff2`
         — разные ключи кэша: браузер качает 25 КБ дважды, а preload не даёт
        приоритета запросу, который реально рисует цифры и `₽`. Байтовый
        бюджет это не ловит — считается один из двух запросов.
        """
        css = (ROOT / "public" / "fonts" / "fonts.css").read_text(encoding="utf-8")
        sources = set(re.findall(r'src:\s*url\("([^"]+)"\)', css))
        preloaded = set()
        for match in re.finditer(
            r'<link\s+rel="preload"[^>]*as="font"[^>]*>', self.html
        ):
            href = re.search(r'href="([^"]+)"', match.group(0))
            if href:
                # `/vacancy-map/fonts/x.woff2?v=2` → `x.woff2?v=2`.
                preloaded.add(href.group(1).rsplit("/", 1)[-1])
        self.assertTrue(preloaded, "в <head> нет preload шрифтов")
        for url in sorted(preloaded):
            with self.subTest(font=url):
                self.assertIn(
                    url,
                    sources,
                    "preload не совпадает с @font-face src: шрифт скачается дважды",
                )

    def test_basemap_preload_yields_to_the_frame(self):
        """Подложка грузится параллельно, но уступает полосу первому кадру.

        Без `fetchpriority="low"` браузер тянет её наравне с данными — а это
        28 КБ gz, которые нужны на 800 мс позже, чем снимок. Без preload
        вовсе на Fast 3G после кадра проходило 1,8 с, пока контур страны не
        начинал качаться. Замеры — в design-plans/2026-12-11-map-fast-start.md.
        """
        tag = re.search(r'<link rel="preload"[^>]*basemap\.svg[^>]*>', self.html)
        self.assertIsNotNone(
            tag, "нет preload подложки: разрыв между марками и контуром вернётся"
        )
        self.assertIn(
            'fetchpriority="low"',
            tag.group(0),
            "preload подложки перестал уступать первому кадру",
        )

    def test_subchunks_are_preloaded(self):
        """Статические импорты входа объявлены `modulepreload`.

        Без них браузер узнаёт про подчанки только после того, как скачает и
        разберёт сам чанк карты, — на медленной сети это вторая очередь
        запросов вместо одной (замер: 0,7 с). Ссылки ставит интеграция
        `mapModulePreload` из `astro.config.mjs`; если она перестанет срабатывать,
        вес не вырастет, а время — да. Поэтому проверка отдельная.
        """
        entries = re.findall(r'<script type="module" src="([^"]+)"', self.html)
        deps = set()
        for url in entries:
            if "_astro/" not in url:
                continue
            name = url.split("_astro/")[-1]
            chunk = DOCS / "_astro" / name
            if not chunk.is_file():
                continue
            for dep in re.findall(
                r'from\s*"(\./[^"]+\.js)"', chunk.read_text(encoding="utf-8")
            ):
                deps.add(dep[2:])
        self.assertGreater(
            len(deps),
            0,
            "у входного скрипта нет статических импортов — проверять нечего",
        )
        missing = sorted(
            name
            for name in deps
            if f'rel="modulepreload" href="{self.prefix}_astro/{name}"' not in self.html
        )
        self.assertEqual(missing, [], f"нет modulepreload для подчанков: {missing}")

    def test_budget(self):
        total = 0
        rows = []
        for url in dict.fromkeys(self.urls):
            path = DOCS / "index.html" if url == self.prefix else self._local(url)
            if path is None:
                continue
            weight = gz(path)
            total += weight
            rows.append((weight, url))
        rows.sort(reverse=True)
        report = "\n".join(f"{kb / 1024:7.1f} КБ  {url}" for kb, url in rows)
        self.assertLessEqual(
            total,
            BUDGET_KB * 1024,
            f"критический путь {total / 1024:.1f} КБ gz > {BUDGET_KB} КБ:\n{report}",
        )
        self.assertGreater(
            len(rows),
            4,
            "похоже, граф импортов не собрался: критический путь из "
            f"{len(rows)} файлов — это не карта",
        )


if __name__ == "__main__":
    unittest.main()
