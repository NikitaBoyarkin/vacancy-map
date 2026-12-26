#!/usr/bin/env python3
"""Поведение карты после правки: то, что не видно в тестах и в байтах.

Проверяет жесты (колесо, драг, пинч, двойной клик), перелёт, клик по городу,
поиск, карточку вакансии и марки в городском зуме. Гоняется до и после
изменения камеры/отрисовки, чтобы «быстрее» не значило «сломано».

    python3 scripts/check_map.py            # сборка docs/ уже должна быть
    python3 scripts/check_map.py --keep     # оставить скриншот
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import sys
import tempfile
import threading
import time
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"

sys.path.insert(0, str(ROOT / "scripts"))
import perf as P  # noqa: E402  — тот же сервер и gzip, что на Pages


def globe_state(page):
    """Состояние вида глобуса: `#globe` пишет lon/lat/zoom в data-атрибуты."""
    return page.evaluate(
        """() => {
            const node = document.getElementById('globe');
            if (!node) return null;
            return {
                lon: Number(node.dataset.lon),
                lat: Number(node.dataset.lat),
                zoom: Number(node.dataset.zoom),
            };
        }"""
    )


def scale_of(page):
    state = globe_state(page)
    return state["zoom"] if state else None


def translate_of(page):
    state = globe_state(page)
    return [state["lon"], state["lat"]] if state else None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--shot", default="")
    parser.add_argument("--url-suffix", default="")
    args = parser.parse_args()

    from playwright.sync_api import sync_playwright

    link_root = Path(tempfile.mkdtemp())
    os.symlink(DOCS, link_root / "vacancy-map")
    httpd, base = P.serve(link_root)
    url = f"{base}/vacancy-map/{args.url_suffix}"

    results = []

    def check(name, ok, detail=""):
        results.append((name, bool(ok), detail))
        print(
            f"{'ok  ' if ok else 'FAIL'}  {name}{(' — ' + str(detail)) if detail else ''}",
            flush=True,
        )

    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            context = browser.new_context(
                viewport={"width": 1280, "height": 800}, has_touch=True
            )
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            console_errors = []
            page.on(
                "console",
                lambda msg: (
                    console_errors.append(msg.text) if msg.type == "error" else None
                ),
            )

            page.goto(url, wait_until="load")
            page.wait_for_selector("html[data-rendered]", timeout=30000)
            page.wait_for_timeout(400)
            check(
                "data-rendered без data-error",
                page.evaluate("!document.documentElement.dataset.error"),
                page.evaluate("document.documentElement.dataset.error"),
            )
            check("нет ошибок в консоли", not errors, errors[:2])

            check(
                "3D-глобус нарисован",
                page.evaluate(
                    "Boolean(document.getElementById('globe')) && document.getElementById('globe').width > 0"
                ),
                page.evaluate(
                    "(() => { const c = document.getElementById('globe'); return c ? [c.width, c.height] : null; })()"
                ),
            )
            base_state = globe_state(page)
            check(
                "вид центрирован на России",
                base_state
                and 80 < base_state["lon"] < 120
                and 45 < base_state["lat"] < 75
                and base_state["zoom"] > 0.5,
                base_state,
            )

            named = page.locator("#cities g.city").count()
            quiet = page.locator("#cities circle.quiet-dot").count()
            check(
                "города нарисованы",
                named >= 5 and named + quiet >= 60,
                f"named={named} quiet={quiet}",
            )
            labels = page.locator("#labels text.city-label").count()
            check("подписи городов", labels >= 3, labels)
            check(
                "гексагоны плотности",
                page.locator("#hex path.hex").count() > 0,
                page.locator("#hex path.hex").count(),
            )

            base_scale = scale_of(page)
            check(
                "камера в стартовом кадре", base_scale and base_scale > 0.1, base_scale
            )

            # колесо: зум к курсору
            page.mouse.move(640, 400)
            page.mouse.wheel(0, -400)
            page.wait_for_timeout(250)
            wheel_scale = scale_of(page)
            check(
                "колесо приближает",
                wheel_scale and base_scale and wheel_scale > base_scale * 1.05,
                f"{base_scale} → {wheel_scale}",
            )
            page.mouse.wheel(0, 400)
            page.wait_for_timeout(250)
            check(
                "колесо обратно отдаляет",
                scale_of(page) < (wheel_scale or 0) * 0.99,
                f"{wheel_scale} → {scale_of(page)}",
            )

            # двойной клик
            before = scale_of(page)
            page.mouse.dblclick(700, 420)
            page.wait_for_timeout(700)
            after = scale_of(page)
            check(
                "двойной клик приближает ×2.2",
                after and before and after > before * 1.8,
                f"{before} → {after}",
            )

            # кнопка «Вся Россия» — перелёт домой
            page.click("#fit")
            page.wait_for_timeout(900)
            home = scale_of(page)
            check(
                "«Вся Россия» возвращает кадр",
                home and abs(home - base_scale) < 0.02 * base_scale,
                f"{home} vs {base_scale}",
            )

            # драг панорамы
            t0 = translate_of(page)
            page.mouse.move(600, 400)
            page.mouse.down()
            for i in range(6):
                page.mouse.move(600 + (i + 1) * 12, 400 + (i + 1) * 8)
                page.wait_for_timeout(16)
            page.mouse.up()
            page.wait_for_timeout(250)
            t1 = translate_of(page)
            moved = t0 and t1 and (abs(t1[0] - t0[0]) > 2 or abs(t1[1] - t0[1]) > 2)
            check("драг вращает глобус", moved, f"{t0} → {t1}")
            page.click("#fit")
            page.wait_for_timeout(800)

            # клик по городу
            page.locator("#cities g.city").first.dispatch_event("click")
            page.wait_for_timeout(900)
            check(
                "клик по городу ставит фильтр",
                page.evaluate("location.search.includes('city=')"),
                page.evaluate("location.search"),
            )
            check(
                "клик по городу приближает",
                (scale_of(page) or 0) > (base_scale or 0) * 1.4,
                scale_of(page),
            )
            city_cards = page.locator("#list .card").count()
            check("список под городом не пуст", city_cards > 0, city_cards)
            markers = page.locator("#points g.vac").count()
            check("марки вакансий на городском зуме", markers > 0, markers)
            check(
                "гекс-сетка суши доехала",
                page.evaluate(
                    "document.querySelector('#basemap').dataset.painted === '1'"
                ),
                None,
            )

            # маркер → карточка, настоящим кликом мыши: подменённый `click`
            # не поймал бы перехват указателя, из-за которого клик уходит
            # на карту, а не на марку.
            box = page.evaluate(
                """() => {
                    const g = [...document.querySelectorAll('#points g.vac')]
                        .find((node) => !node.querySelector('text.vac-count')?.textContent);
                    if (!g) return null;
                    const r = g.getBoundingClientRect();
                    return [r.x + r.width / 2, r.y + r.height / 2];
                }"""
            )
            if box:
                page.mouse.click(box[0], box[1])
            page.wait_for_timeout(400)
            if True:
                check(
                    "клик по марке открывает карточку",
                    page.evaluate(
                        "document.querySelector('#detail').classList.contains('open')"
                    ),
                    None,
                )
                check(
                    "карточка заполнена",
                    page.evaluate(
                        "document.querySelector('#d-name').textContent.length > 0"
                    ),
                    None,
                )
                page.keyboard.press("Escape")
                page.wait_for_timeout(150)

            # поиск по навыку
            page.fill("#search", "airflow")
            page.wait_for_timeout(400)
            check(
                "поиск даёт совпадения",
                page.locator("#list .card").count() > 0,
                page.locator("#list .card").count(),
            )
            page.fill("#search", "")
            page.wait_for_timeout(300)

            # пинч двумя пальцами через CDP
            page.click("#fit")
            page.wait_for_timeout(900)
            cdp = context.new_cdp_session(page)
            start = scale_of(page)
            cdp.send(
                "Input.dispatchTouchEvent",
                {
                    "type": "touchStart",
                    "touchPoints": [{"x": 560, "y": 400}, {"x": 720, "y": 400}],
                },
            )
            for step in range(6):
                gap = 80 + step * 14
                cdp.send(
                    "Input.dispatchTouchEvent",
                    {
                        "type": "touchMove",
                        "touchPoints": [
                            {"x": 640 - gap, "y": 400},
                            {"x": 640 + gap, "y": 400},
                        ],
                    },
                )
                page.wait_for_timeout(20)
            cdp.send(
                "Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}
            )
            page.wait_for_timeout(300)
            pinched = scale_of(page)
            check(
                "пинч приближает",
                pinched and start and pinched > start * 1.3,
                f"{start} → {pinched}",
            )

            check("нет ошибок страницы в конце", not errors, errors[:2])
            if args.shot:
                page.screenshot(path=args.shot, full_page=False)
            context.close()
            browser.close()
    finally:
        httpd.shutdown()

    failed = [r for r in results if not r[1]]
    print(f"\n{len(results) - len(failed)}/{len(results)} проверок прошло")
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())
