"""Контраст приглушённых подписей на каждой поверхности каждой темы.

`--text-muted` — самый слабый текст интерфейса: подписи групп фильтров,
заметки, счётчики и чипы на главной. В тёмной теме он поднят до 4.62:1 на
колодце; в cyberpunk исходный токен давал 4.61:1 на странице, но 3.72:1
 на `--background-tertiary` / `--interactive-normal` — ровно там, где живут
чипы. Бюджет 4.5:1 — тот же, что зафиксирован в `tokens.css` для dark.

Модули:`pytest` не нужен, std unittest.
Запуск: `python3 -m unittest tests.test_token_contrast`.
"""

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TOKENS = ROOT / "src" / "styles" / "tokens.css"
MIN_RATIO = 4.5

SURFACES = (
    "--background-primary",
    "--background-secondary",
    "--card-background",
    "--background-tertiary",
    "--interactive-normal",
    "--surface-secondary",
)


def luminance(hex_color: str) -> float:
    value = hex_color.lstrip("#")
    channels = [int(value[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels
    ]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(fg: str, bg: str) -> float:
    a, b = luminance(fg), luminance(bg)
    return (max(a, b) + 0.05) / (min(a, b) + 0.05)


def theme_tokens(body: str) -> dict[str, str]:
    return dict(re.findall(r"(--[\w-]+):\s*(#[0-9a-fA-F]{6})", body))


def load_themes() -> dict[str, dict[str, str]]:
    css = TOKENS.read_text(encoding="utf-8")
    themes = {"dark": theme_tokens(css.split(":root {", 1)[1].split("}", 1)[0])}
    for name in ("light", "cyberpunk"):
        block = css.split(f'[data-theme="{name}"] {{', 1)[1].split("}", 1)[0]
        themes[name] = themes["dark"] | theme_tokens(block)
    return themes


class MutedContrast(unittest.TestCase):
    def test_muted_text_passes_aa_on_every_surface(self):
        for name, tokens in load_themes().items():
            muted = tokens["--text-muted"]
            for surface in SURFACES:
                with self.subTest(theme=name, surface=surface):
                    ratio = contrast(muted, tokens[surface])
                    self.assertGreaterEqual(
                        ratio,
                        MIN_RATIO,
                        f"{name}: --text-muted {muted} на {surface} "
                        f"({tokens[surface]}) даёт {ratio:.2f}:1 < {MIN_RATIO}",
                    )


if __name__ == "__main__":
    unittest.main()
