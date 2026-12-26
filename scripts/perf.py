#!/usr/bin/env python3
"""Замер старта карты на главной: сколько идёт до первого кадра.

Не тест, а измерительный прибор. Тест по байтам (`tests/test_page_weight.py`)
держит бюджет детерминированно; этот скрипт отвечает на вопрос «а сколько это
в секундах на телефоне».

    python3 scripts/perf.py                     # текущая сборка, 3 прогона
    python3 scripts/perf.py --runs 5 --profile 4g
    python3 scripts/perf.py --docs ../other/docs --json

Готовность карты — тот же контракт, что у внешнего гейта рендера:
`document.documentElement.dataset.rendered = "1"`, его ставит `draw()` в
`src/scripts/map.ts` на первом кадре.

Сервер отдаёт gzip, как GitHub Pages: без этого замер мерил бы несжатые байты
и завышал время в разы. Профили — значения Lighthouse в единицах CDP (байт/с),
CPU замедляется множителем, как в Lighthouse mobile.
"""

from __future__ import annotations

import argparse
import gzip
import json
import os
import statistics
import sys
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

PROFILES = {
    # Lighthouse: mobile Slow 4G / Fast 3G, и провод — чтобы видеть, что дело не в сети.
    "fast3g": dict(
        download=1.6 * 1024 * 1024 / 8, upload=750 * 1024 / 8, latency=562.5, cpu=4
    ),
    "4g": dict(
        download=9 * 1024 * 1024 / 8, upload=9 * 1024 * 1024 / 8, latency=170, cpu=4
    ),
    "cable": dict(download=-1, upload=-1, latency=0, cpu=1),
}

# Pages отдаёт gzip и `max-age=600`; то же и здесь, иначе замер не про прод.
COMPRESSIBLE = (".html", ".js", ".css", ".json", ".svg", ".txt", ".xml", ".map")


class Handler(SimpleHTTPRequestHandler):
    # Своя таблица, а не `extensions_map` родителя: у `SimpleHTTPRequestHandler`
    # она инициализируется на инстансе, и класс-атрибут здесь оказался пустым —
    # `index.html` уезжал как `application/octet-stream`, и браузер начинал
    # скачивание вместо перехода.
    extensions_map = {
        ".html": "text/html; charset=utf-8",
        ".js": "text/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".json": "application/json",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
        ".woff2": "font/woff2",
        ".txt": "text/plain; charset=utf-8",
        ".xml": "application/xml",
    }

    def end_headers(self):
        self.send_header("Cache-Control", "max-age=600")
        super().end_headers()

    def do_GET(self):
        path = self.translate_path(self.path)
        if os.path.isdir(path):
            path = os.path.join(path, "index.html")
        if not os.path.isfile(path):
            self.send_error(404)
            return
        body = Path(path).read_bytes()
        accept = self.headers.get("Accept-Encoding", "")
        compress = path.endswith(COMPRESSIBLE) and "gzip" in accept and len(body) > 512
        if compress:
            body = gzip.compress(body, 6)
        self.send_response(200)
        self.send_header(
            "Content-Type",
            self.extensions_map.get(Path(path).suffix, "application/octet-stream"),
        )
        if compress:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):  # тишина в выводе: таблица важнее лога
        pass


def serve(root: Path):
    handler = lambda *a, **kw: Handler(*a, directory=str(root), **kw)  # noqa: E731
    httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://127.0.0.1:{httpd.server_address[1]}"


def run_once(pw, url: str, profile: dict) -> dict:
    browser = pw.chromium.launch()
    context = browser.new_context(
        viewport={"width": 390, "height": 844},
        device_scale_factor=3,
        is_mobile=True,
        has_touch=True,
        user_agent=(
            "Mozilla/5.0 (Linux; Android 12; Pixel 5) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36"
        ),
    )
    page = context.new_page()
    blocked = set()

    def route(request):
        host = request.request.url.split("/")[2]
        if host.startswith("127.0.0.1"):
            request.continue_()
        else:
            blocked.add(host)
            request.abort()

    page.route("**/*", route)
    cdp = context.new_cdp_session(page)
    cdp.send("Network.enable")
    cdp.send(
        "Network.emulateNetworkConditions",
        {
            "offline": False,
            "latency": profile["latency"],
            "downloadThroughput": profile["download"],
            "uploadThroughput": profile["upload"],
        },
    )
    cdp.send("Emulation.setCPUThrottlingRate", {"rate": profile["cpu"]})

    errors: list[str] = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))

    started = time.perf_counter()
    page.goto(url, wait_until="commit")
    ready = None
    try:
        page.wait_for_selector("html[data-rendered]", timeout=60000)
        ready = time.perf_counter() - started
    except Exception:  # noqa: BLE001 — таймаут не должен гасить весь прогон
        errors.append("карта не объявила data-rendered")

    marks = page.evaluate(
        """() => {
            const nav = performance.getEntriesByType('navigation')[0] || {};
            const res = performance.getEntriesByType('resource')
                .filter(r => r.name.startsWith(location.origin))
                .map(r => ({ name: r.name.replace(location.origin, ''),
                             start: Math.round(r.startTime),
                             dur: Math.round(r.duration),
                             transfer: r.transferSize }));
            return {
                dcl: Math.round(nav.domContentLoadedEventEnd || 0),
                fcp: Math.round((performance.getEntriesByName('first-contentful-paint')[0] || {}).startTime || 0),
                error: document.documentElement.dataset.error || null,
                cities: document.querySelectorAll('#cities [data-city]').length,
                globe: document.querySelector('#globe') ? 1 : 0,
                land: document.querySelector('#basemap')?.dataset.painted === '1' ? 1 : 0,
                res,
            };
        }"""
    )
    context.close()
    browser.close()
    marks["ready"] = round(ready, 3) if ready else None
    marks["errors"] = errors[:5]
    marks["blocked"] = sorted(blocked)
    return marks


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--docs", default=str(ROOT / "docs"), help="каталог собранного сайта"
    )
    parser.add_argument("--runs", type=int, default=3)
    parser.add_argument("--profile", default="fast3g", choices=sorted(PROFILES))
    parser.add_argument(
        "--json", action="store_true", help="напечатать прогоны как JSON"
    )
    parser.add_argument("--verbose", action="store_true", help="показать все запросы")
    args = parser.parse_args()

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print(
            "нужен playwright: python3 -m pip install playwright && "
            "python3 -m playwright install chromium",
            file=sys.stderr,
        )
        return 2

    docs = Path(args.docs).resolve()
    if not (docs / "index.html").exists():
        print(f"нет {docs / 'index.html'} — сначала `bun run build`", file=sys.stderr)
        return 2

    # Сайт живёт под base `/vacancy-map`, поэтому каталог сборки должен лежать
    # в каталоге с этим именем — иначе все абсолютные пути уедут на 404.
    link_root = Path(tempfile.mkdtemp())
    os.symlink(docs, link_root / "vacancy-map")
    httpd, base = serve(link_root)
    url = f"{base}/vacancy-map/"
    profile = PROFILES[args.profile]
    results = []
    try:
        with sync_playwright() as pw:
            for index in range(args.runs):
                result = run_once(pw, url, profile)
                result["run"] = index + 1
                results.append(result)
                print(
                    f"прогон {index + 1}: кадр={result['ready']} с  FCP={result['fcp']} мс "
                    f"городов={result['cities']} подложка={'да' if result['basemap'] else 'нет'} "
                    f"ошибок={len(result['errors'])}",
                    flush=True,
                )
    finally:
        httpd.shutdown()

    ready = [r["ready"] for r in results if r["ready"]]
    print(f"\n--- {args.profile}, {args.runs} прогона(ов) ---")
    if ready:
        print(
            f"до первого кадра: медиана {statistics.median(ready):.2f} с, "
            f"мин {min(ready):.2f}, макс {max(ready):.2f}"
        )
    else:
        print("до первого кадра: не дождались")
    print(f"FCP: медиана {statistics.median([r['fcp'] for r in results])} мс")

    last = results[-1]
    print("\n--- запросы последнего прогона ---")
    total = 0
    for row in sorted(last["res"], key=lambda item: -item["transfer"]):
        total += row["transfer"]
        if args.verbose or row["transfer"] > 1024:
            print(
                f"{row['transfer']:>8} Б  старт {row['start']:>5} мс  {row['dur']:>5} мс  {row['name']}"
            )
    print(f"передано: {total / 1024:.0f} КБ (сжато, как на Pages)")
    if last["error"]:
        print("data-error:", last["error"])
    for host in last["blocked"]:
        print("заблокирован внешний хост:", host)

    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
    return 0 if ready else 1


if __name__ == "__main__":
    raise SystemExit(main())
