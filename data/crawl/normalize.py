"""Карточка hh → ограниченный Markdown → `data/descriptions/<снимок>.json`.

Зачем отдельный шаг, а не парсинг в спайдере: спайдер обязан отдавать то, что
реально пришло (сырой HTML), иначе ошибку селектора не отличить от ошибки
конвертации. Здесь HTML превращается в Markdown без внешних зависимостей —
`html.parser` из stdlib, потому что санитизация чужой разметки на рантайме и
чужая библиотека в проекте без зависимостей — оба лишние.

Что сохраняется: абзацы, списки (вложенные тоже), жирный, курсив, ссылки,
заголовки, таблицы, `code`. Что выбрасывается: `<script>`, `<style>`, `<img>`,
`<svg>`, `<iframe>`, `<form>`, `<button>`, `<noscript>` — картинки брендинга
живут на CDN hh, хотлинкать их не надо, а исполняемая разметка на нашей
странице не нужна вовсе.

Запуск:
    python3 data/crawl/normalize.py data/raw/descriptions_preview.jsonl
    python3 data/crawl/normalize.py data/raw/descriptions_*.jsonl --prune
    python3 data/crawl/normalize.py data/raw/descriptions_all.jsonl --snapshot 2026-12-07
"""

import argparse
import json
import re
from datetime import date
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MARKET = ROOT / "public" / "assets" / "vacancies.json"
CACHE = ROOT / "data" / "descriptions"
BASE_URL = "https://hh.ru"

VOID = {"br", "hr", "img", "meta", "link", "input", "source", "col", "wbr"}
DROP = {
    "script",
    "style",
    "img",
    "svg",
    "iframe",
    "form",
    "button",
    "noscript",
    "input",
    "select",
    "textarea",
    "video",
    "audio",
    "source",
    "picture",
    "canvas",
}
BLOCK = {
    "p",
    "div",
    "section",
    "article",
    "header",
    "footer",
    "main",
    "aside",
    "blockquote",
    "figure",
    "figcaption",
    "dl",
    "dt",
    "dd",
    "center",
}


class Node:
    __slots__ = ("tag", "attrs", "children")

    def __init__(self, tag, attrs):
        self.tag = tag
        self.attrs = dict(attrs)
        self.children = []


class Tree(HTMLParser):
    """HTML → дерево. Терпит незакрытые теги: `html.parser` сам закрывает их
    при появлении родителя, а `.append` в стеке не падает."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.root = Node("#root", [])
        self.stack = [self.root]

    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)

    def handle_startendtag(self, tag, attrs):
        self.stack[-1].children.append(Node(tag, attrs))

    def handle_endtag(self, tag):
        for depth in range(len(self.stack) - 1, 0, -1):
            if self.stack[depth].tag == tag:
                del self.stack[depth:]
                return

    def handle_data(self, data):
        self.stack[-1].children.append(data)


def text_of(node):
    """Текст поддерева без разметки — для alt-текстов и проверки «пустой абзац»."""
    if isinstance(node, str):
        return node
    if node.tag in DROP:
        return ""
    return "".join(text_of(child) for child in node.children)


def only_space(node):
    return not text_of(node).replace("\u00a0", " ").strip()


def clean(text):
    return re.sub(r"\s+", " ", text.replace("\u00a0", " ")).strip()


def plain(text):
    """Текст работодателя → Markdown-текст, который не может стать разметкой.

    `HTMLParser(convert_charrefs=True)` разворачивает `&lt;img src=x onerror=…&gt;`
    обратно в `<img …>`, а Markdown (satteri в Astro) отдаёт inline-HTML дословно.
    Поэтому на листе экранируется `<`, а вместе с ним `[`/`]`: иначе обычный текст
    `[клик](javascript:alert(1))` превращается в ссылку. В отрисованном тексте
    экранирование не видно, а тегом оно уже не станет.
    """
    text = re.sub(r"\s+", " ", text.replace("\u00a0", " "))
    return re.sub(r"([<\[\]])", r"\\\1", text)


def inline(node):
    """Строчная разметка: текст одного абзаца."""
    if isinstance(node, str):
        return plain(node)

    tag = node.tag
    if tag in DROP:
        return ""
    if tag == "br":
        return "\n"
    if tag in ("strong", "b"):
        inner = inline_children(node).strip()
        return f"**{inner}**" if inner else ""
    if tag in ("em", "i"):
        inner = inline_children(node).strip()
        return f"*{inner}*" if inner else ""
    if tag == "code":
        inner = text_of(node).strip()
        return f"`{inner}`" if inner else ""
    if tag == "a":
        href = (node.attrs.get("href") or "").strip()
        label = clean(inline_children(node))
        if not label:
            return ""
        if href.startswith("/"):
            href = BASE_URL + href
        # Только те схемы, которые открывают страницу: `data:` и `javascript:`
        # кликабельны ровно так же, как `https:`, и отличаются лишь схемой.
        if not href.lower().startswith(("http://", "https://", "mailto:")):
            return label
        return f"[{label}]({href})"
    return inline_children(node)


def inline_children(node):
    return "".join(inline(child) for child in node.children)


def inline_children_without_lists(node):
    """Текст пункта без вложенных списков: иначе «Верх» и «Вложенный» склеиваются
    в одну строку, и вложенный список повторяет свой же текст."""
    return "".join(
        inline(child)
        for child in node.children
        if not (isinstance(child, Node) and child.tag in ("ul", "ol"))
    )


def render(node, depth=0):
    """Блочная разметка: список кусков, потом склеиваем и жмём пустые строки."""
    if isinstance(node, str):
        return []

    tag = node.tag
    if tag in DROP:
        return []

    if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
        inner = clean(inline_children(node))
        # Сдвиг на два уровня: секция на странице — `##`, и заголовок объявления
        # не должен с ней спорить. Иначе работодательский `##` рвёт оглавление
        # страницы и читается как наш собственный раздел.
        level = min(6, int(tag[1]) + 2)
        return [f"{'#' * level} {inner}"] if inner else []

    if tag in BLOCK:
        inner = clean_blocks(node, depth)
        return [inner] if inner else []

    if tag in ("ul", "ol"):
        return render_list(node, depth)

    if tag == "li":
        inner = clean(inline_children_without_lists(node))
        return [f"- {inner}"] if inner else []

    if tag == "table":
        return render_table(node)

    if tag == "tr":
        cells = [
            clean(inline_children(cell))
            for cell in node.children
            if not isinstance(cell, str) and cell.tag in ("td", "th")
        ]
        return ["| " + " | ".join(cells) + " |"] if cells else []

    if tag == "hr":
        return ["---"]

    if tag == "pre":
        body = text_of(node).strip("\n")
        return [f"```\n{body}\n```"] if body.strip() else []

    # Всё остальное — строчное: `<a>`, `<strong>`, `<span>`, абзац без тега
    # (hh иногда так отдаёт). Здесь именно `inline(node)`, а не дети: иначе
    # ссылка теряла бы href и превращалась в голый текст.
    inner = clean(inline(node))
    return [inner] if inner else []


def clean_blocks(node, depth=0):
    parts = []
    for child in node.children:
        if isinstance(child, str):
            piece = clean(plain(child))
            if piece:
                parts.append(piece)
            continue
        parts.extend(render(child, depth))
    return "\n\n".join(part for part in parts if part.strip())


def render_list(node, depth):
    ordered = node.tag == "ol"
    lines = []
    index = 0
    for child in node.children:
        if isinstance(child, str) or child.tag != "li":
            continue
        index += 1
        marker = f"{index}." if ordered else "-"
        head = clean(inline_children_without_lists(child))
        lines.append(f"{'  ' * depth}{marker} {head}" if head else "")
        for grand in child.children:
            if not isinstance(grand, str) and grand.tag in ("ul", "ol"):
                lines.extend(render_list(grand, depth + 1))
    return ["\n".join(line for line in lines if line.strip() != "- *")] if lines else []


def render_table(node):
    rows = []

    def walk(item):
        for child in item.children:
            if isinstance(child, str):
                continue
            if child.tag == "tr":
                rows.append(child)
            elif child.tag in ("thead", "tbody", "tfoot"):
                walk(child)

    walk(node)
    lines = []
    for position, row in enumerate(rows):
        cells = [
            clean(inline_children(cell))
            for cell in row.children
            if not isinstance(cell, str) and cell.tag in ("td", "th")
        ]
        if not cells:
            continue
        lines.append("| " + " | ".join(cells) + " |")
        if position == 0:
            lines.append("| " + " | ".join("---" for _ in cells) + " |")
    return lines or []


def html_to_markdown(raw):
    if not raw or not raw.strip():
        return ""
    tree = Tree()
    tree.feed(raw)
    chunks = []
    for child in tree.root.children:
        if isinstance(child, str):
            piece = clean(plain(child))
            if piece:
                chunks.append(piece)
        else:
            chunks.extend(render(child))
    text = "\n\n".join(chunk.strip("\n") for chunk in chunks if chunk.strip())
    text = re.sub(r"\n{3,}", "\n\n", text)
    # Строки таблицы — соседние, а не абзацы: пустая строка между ними ломает
    # Markdown-таблицу на три независимых строки.
    text = re.sub(r"\|[ \t]*\n{2,}\|", "|\n|", text)
    text = "\n".join(line.rstrip() for line in text.split("\n"))
    return text.strip()


def market_ids():
    if not MARKET.exists():
        return None
    web = json.loads(MARKET.read_text(encoding="utf-8"))
    return web["generated"], {row[0] for row in web["vacancies"]}


def main():
    parser = argparse.ArgumentParser(
        description="JSONL карточек → data/descriptions/<снимок>.json"
    )
    parser.add_argument("sources", nargs="+", type=Path, help="JSONL-выгрузки спайдера")
    parser.add_argument(
        "--snapshot", help="дата снимка; по умолчанию — из первой строки"
    )
    parser.add_argument(
        "--out",
        type=Path,
        help="файл кэша; по умолчанию data/descriptions/<снимок>.json",
    )
    parser.add_argument(
        "--prune",
        action="store_true",
        help="убрать из кэша вакансии, которых больше нет в снимке",
    )
    parser.add_argument(
        "--replace",
        action="store_true",
        help="перезаписать кэш целиком, а не обновить записи (по умолчанию старые id остаются)",
    )
    args = parser.parse_args()

    rows = []
    for source in args.sources:
        if not source.exists():
            raise SystemExit(f"нет файла: {source}")
        # `split("\n")`, а не `splitlines()`: в описаниях hh встречается U+2028,
        # и `splitlines()` режет по нему строку JSONL пополам — `json.loads`
        # падает «Unterminated string» на данных, которые целы.
        for line in source.read_text(encoding="utf-8").split("\n"):
            if line.strip():
                rows.append(json.loads(line))
    if not rows:
        raise SystemExit("в выгрузках нет ни одной строки")

    snapshot = args.snapshot or rows[0].get("snapshot")
    if not snapshot:
        raise SystemExit("не нашёл дату снимка: передай --snapshot")
    out = args.out or CACHE / f"{snapshot}.json"

    existing = {}
    if out.exists() and not args.replace:
        existing = json.loads(out.read_text(encoding="utf-8")).get("items", {})

    merged = dict(existing)
    stats = {
        "ok": 0,
        "unavailable": 0,
        "error": 0,
        "blocked": 0,
        "reused": 0,
        "skipped": 0,
    }
    for row in rows:
        vid = str(row["id"])
        state = row.get("state") or (
            "ok" if row.get("description_html") else "unavailable"
        )
        # `blocked` и `error` — факт о нашей сети, а не о вакансии. В кэш они не
        # попадают: иначе капча hh превращается в «описание недоступно» на сотнях
        # страниц, и снятую вакансию уже не отличить от заблокированной.
        if state not in ("ok", "unavailable"):
            stats[state] = stats.get(state, 0) + 1
            stats["skipped"] += 1
            continue
        if state == "ok":
            markdown = html_to_markdown(row.get("description_html"))
            if not markdown:
                state = "unavailable"
        else:
            markdown = ""
        # Кэш помнит удачную съёмку: карточку могли снять после неё, и текст
        # с датой честнее пустого места (см. «Описание недоступно» в CONTEXT.md).
        if state != "ok" and merged.get(vid, {}).get("markdown"):
            stats["reused"] += 1
            continue
        merged[vid] = {
            "state": state,
            "fetched": row.get("fetched") or date.today().isoformat(),
            "url": row.get("url") or f"{BASE_URL}/vacancy/{vid}",
            "markdown": markdown,
        }
        stats[state] = stats.get(state, 0) + 1

    if args.prune:
        found = market_ids()
        if found:
            _, allowed = found
            dropped = [vid for vid in merged if int(vid) not in allowed]
            for vid in dropped:
                del merged[vid]
            if dropped:
                print(f"prune: убрано {len(dropped)} описаний вне снимка {snapshot}")

    payload = {
        "snapshot": snapshot,
        "generated": date.today().isoformat(),
        "source": "hh.ru, карточка вакансии",
        "items": dict(sorted(merged.items(), key=lambda kv: int(kv[0]))),
    }
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(
        json.dumps(payload, ensure_ascii=False, indent=1) + "\n", encoding="utf-8"
    )

    filled = sum(1 for item in merged.values() if item["markdown"])
    # `--out` может указывать за пределы репозитория (тесты, ручные прогоны):
    # `relative_to` на таком пути падает, а печать — не то место, где это ловить.
    try:
        label = out.relative_to(ROOT)
    except ValueError:
        label = out
    print(
        f"{label}: вакансий {len(merged)}, с текстом {filled} "
        f"| в этот прогон ok {stats.get('ok', 0)}, недоступно {stats.get('unavailable', 0)}, "
        f"капча/ошибки {stats.get('blocked', 0) + stats.get('error', 0)}, "
        f"сохранён прежний {stats.get('reused', 0)}"
    )


if __name__ == "__main__":
    main()
