"""Нормализатор описаний: разметка объявления → ограниченный Markdown.

Тест держит два разных обещания: структура (списки, жирный, ссылки, таблицы)
сохраняется, а исполняемое и чужое (script, img, iframe, javascript:) — нет.
Оба легко потерять, меняя конвертер, и оба не видны глазами в кэше.

Запуск: python3 -m unittest discover tests
"""

import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "data" / "crawl" / "normalize.py"

spec = importlib.util.spec_from_file_location("normalize", SOURCE)
normalize = importlib.util.module_from_spec(spec)
spec.loader.exec_module(normalize)


class NormalizeTest(unittest.TestCase):
    def test_blocks_lists_and_bold(self):
        raw = (
            "<p>Вам предстоит:</p><ul><li>Считать <strong>метрики</strong></li>"
            "<li>Писать SQL</li></ul><p> </p>"
        )
        text = normalize.html_to_markdown(raw)
        self.assertEqual("Вам предстоит:\n\n- Считать **метрики**\n- Писать SQL", text)

    def test_nested_list_keeps_indent(self):
        raw = "<ul><li>Верх<ul><li>Вложенный</li></ul></li></ul>"
        self.assertEqual("- Верх\n  - Вложенный", normalize.html_to_markdown(raw))

    def test_links_become_markdown_and_relative_resolve(self):
        raw = '<p><a href="/vacancy/1">вакансия</a> и <a href="https://x.dev">сайт</a></p>'
        text = normalize.html_to_markdown(raw)
        self.assertIn("[вакансия](https://hh.ru/vacancy/1)", text)
        self.assertIn("[сайт](https://x.dev)", text)

    def test_javascript_link_keeps_label_without_href(self):
        raw = '<p><a href="javascript:alert(1)">клик</a></p>'
        self.assertEqual("клик", normalize.html_to_markdown(raw))

    def test_data_and_mixed_case_schemes_are_dropped(self):
        """`JavaScript:` отличается от `javascript:` только регистром, а `data:`
        открывает документ так же, как `https:`."""
        raw = (
            '<p><a href="JavaScript:alert(1)">раз</a> '
            '<a href="data:text/html,alert(1)">два</a></p>'
        )
        text = normalize.html_to_markdown(raw)
        self.assertIn("раз", text)
        self.assertIn("два", text)
        self.assertNotRegex(text, r"(?<!\\)\]\(")

    def test_html_in_text_is_escaped_not_rendered(self):
        """hh отдаёт `<img …>` как `&lt;img …&gt;`; парсер с `convert_charrefs`
        разворачивает это обратно в тег, а Markdown отдаёт inline-HTML дословно.
        Поэтому `<` экранируется на листе — иначе любой работодатель получает
        исполняемый тег на нашей странице."""
        raw = "<p>5 &lt;img src=x onerror=alert(1)&gt; и всё</p>"
        text = normalize.html_to_markdown(raw)
        self.assertNotRegex(text, r"(?<!\\)<img")
        self.assertIn(r"\<img", text)
        self.assertIn("onerror=alert(1)", text)  # текст, а не атрибут

    def test_markdown_link_in_plain_text_is_neutralised(self):
        """Ссылка, набранная работодателем как текст, — это текст, а не ссылка."""
        raw = "<p>пишите [сюда](javascript:alert(1)) или [туда](https://x.dev)</p>"
        text = normalize.html_to_markdown(raw)
        self.assertNotRegex(text, r"(?<!\\)\]\(")
        self.assertIn(r"\[сюда\]", text)
        self.assertIn(r"\[туда\]", text)

    def test_script_style_image_and_iframe_are_dropped(self):
        raw = (
            "<p>Текст</p><script>alert(1)</script><style>.a{}</style>"
            '<img src="https://cdn/x.png" alt="лого"><iframe src="//x"></iframe>'
        )
        text = normalize.html_to_markdown(raw)
        self.assertEqual("Текст", text)
        for marker in ("alert", "cdn/x", "<", "iframe"):
            self.assertNotIn(marker, text)

    def test_headings_are_demoted_below_page_section(self):
        """Секция страницы — `##`: заголовок объявления обязан быть глубже,
        иначе он читается как наш собственный раздел."""
        self.assertEqual("### Условия", normalize.html_to_markdown("<h1>Условия</h1>"))
        self.assertEqual(
            "###### Условия", normalize.html_to_markdown("<h6>Условия</h6>")
        )

    def test_table_becomes_markdown_table(self):
        raw = "<table><tr><th>Город</th><th>n</th></tr><tr><td>Москва</td><td>3</td></tr></table>"
        self.assertEqual(
            "| Город | n |\n| --- | --- |\n| Москва | 3 |",
            normalize.html_to_markdown(raw),
        )

    def test_empty_input_is_empty(self):
        self.assertEqual("", normalize.html_to_markdown(""))
        self.assertEqual("", normalize.html_to_markdown("<p> </p><div></div>"))


class JsonlReaderTest(unittest.TestCase):
    """Регрессия на реальный сбой: в описании встретился U+2028 (LINE SEPARATOR),
    `str.splitlines()` порезал строку JSONL пополам, и докачка упала
    `Unterminated string` на данных, которые целы."""

    def test_line_separator_inside_description_does_not_split_record(self):
        payload = {
            "id": 1,
            "state": "ok",
            "fetched": "2026-12-07",
            "url": "https://hh.ru/vacancy/1",
            "snapshot": "2026-12-07",
            "description_html": "<p>социально\u2028значимыми проектами</p>",
        }
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "chunk.jsonl"
            out = Path(tmp) / "cache.json"
            source.write_text(
                json.dumps(payload, ensure_ascii=False) + "\n", encoding="utf-8"
            )
            result = subprocess.run(
                [sys.executable, str(SOURCE), str(source), "--out", str(out)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(0, result.returncode, result.stderr)
            items = json.loads(out.read_text(encoding="utf-8"))["items"]
        self.assertEqual(["1"], list(items), "строка JSONL развалилась на две")
        self.assertIn("социально значимыми", items["1"]["markdown"])


if __name__ == "__main__":
    unittest.main()
