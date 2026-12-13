"""Дыры словаря (`z…`) — аддитивная группа, а не добавка к каноническому запросу.

Гейт держит четыре обещания, которые иначе ломаются молча:

  - формулировки шестого прохода не вклеены в канонический `OR`: у hh обрезка
    ~730 строк на сложный запрос, и вклейка выдвинула бы из выборки столько же
    случайных строк (замер — в комментарии к `GAP_TERMS` в `data/collect.py`);
  - файл `z…` читается по каноническому гейту, `x…` — по строгому лид-гейту, а
    неизвестный префикс не становится строгим по ошибке: таблица `PREFIX_GATE`
    одна на оба загрузчика (`load_snapshot` и `build_history`);
  - лид-заголовок, приехавший в группе `z…`, в рынок не входит: дедуп идёт
    ДО гейта, и буква префикса решает, чей гейт достанется строке;
  - дубль по id между группами не удваивает рынок.

std, не pytest: у проекта нет зависимостей. Запуск: python3 -m unittest discover tests
"""

import importlib.util
import json
import tempfile
import unittest
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


collect = load("collect", ROOT / "data" / "collect.py")
build_web = load("build_web", ROOT / "data" / "build_web.py")


def row(vid, name, **extra):
    return {"id": vid, "name": name, **extra}


class GapQueryIsAdditiveTest(unittest.TestCase):
    def test_gap_terms_are_not_spliced_into_canonical_query(self):
        self.assertTrue(collect.GAP_TERMS, "группа дыр словаря пуста")
        for term in collect.GAP_TERMS:
            self.assertNotIn(
                f'"{term}"',
                collect.QUERY,
                "формулировка дыр словаря попала в канонический OR — это сдвинет выборку hh",
            )
            self.assertIn(f'"{term}"', collect.GAP_QUERY)

    def test_prefixes_do_not_collide(self):
        # Порядок sorted(): p… (канон) → x… (лид) → z… (дыры). Строгий гейт
        # лида обязан читаться раньше мягкого, иначе лид-строка проскочит.
        self.assertLess("p00.json", "x00.json")
        self.assertLess("x00.json", "z00.json")


class PrefixGateTest(unittest.TestCase):
    def test_gate_table(self):
        self.assertEqual(build_web.gate_for("p00.json"), build_web.GATE_CANONICAL)
        self.assertEqual(build_web.gate_for("x00.json"), build_web.GATE_LEAD)
        self.assertEqual(build_web.gate_for("z00.json"), build_web.GATE_GAP)

    def test_unknown_prefix_fails_loudly(self):
        # Новая группа без строки в PREFIX_GATE не должна читаться «по канону»:
        # иначе она забрала бы дедуп у лид-группы и пустила в рынок её отказы.
        with self.assertRaises(ValueError):
            build_web.gate_for("q00.json")

    def test_market_title_gates(self):
        self.assertTrue(build_web.market_title("Аналитик данных"))
        # Расширенный список смежных названий: запрос ловил их лемматизацией,
        # а подстрочный гейт выбрасывал.
        self.assertTrue(build_web.market_title("Analytics engineer"))
        self.assertTrue(build_web.market_title("Data / BI Engineer"))
        self.assertTrue(build_web.market_title("Разработчик BI (Qlik Sense)"))
        self.assertTrue(
            build_web.market_title(
                "Руководитель группы аналитиков данных", build_web.GATE_LEAD
            )
        )
        self.assertFalse(
            build_web.market_title(
                "Руководитель отдела аналитиков 1С", build_web.GATE_LEAD
            )
        )
        # Управленческая форма без продуктовой оси не проходит и гейт дыр словаря.
        self.assertFalse(
            build_web.market_title(
                "Руководитель аналитики лояльности", build_web.GATE_GAP
            )
        )
        self.assertTrue(
            build_web.market_title("Аналитик программ лояльности", build_web.GATE_GAP)
        )
        self.assertFalse(
            build_web.market_title("Помощник аналитика данных", build_web.GATE_GAP),
            "ассистентская строка не должна проходить через гейт дыр словаря",
        )


class GapSnapshotTest(unittest.TestCase):
    """Синтетический снимок: три группы в одном `raw/`."""

    def build_snapshot(self, files):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        target = Path(tmp.name)
        raw = target / "raw"
        raw.mkdir()
        for name, items in files.items():
            (raw / name).write_text(
                json.dumps(items, ensure_ascii=False), encoding="utf-8"
            )
        (target / "meta.json").write_text(
            json.dumps({"date": "2026-12-13"}), encoding="utf-8"
        )
        return target

    def test_gap_row_enters_market_lead_row_does_not_leak_through_gap(self):
        target = self.build_snapshot(
            {
                "p00.json": [row(1, "Аналитик данных")],
                "x00.json": [row(2, "Руководитель отдела аналитиков 1С")],
                "z00.json": [
                    row(3, "Главный CX аналитик"),
                    row(4, "Руководитель отдела аналитиков 1С"),
                ],
            }
        )
        rows, _ = build_web.load_snapshot(target)
        names = {r["name"] for r in rows}
        self.assertIn("Главный CX аналитик", names)
        self.assertNotIn(
            "Руководитель отдела аналитиков 1С",
            names,
            "лид-заголовок без продуктовой оси вошёл в рынок через группу дыр словаря",
        )

    def test_same_id_in_two_groups_counts_once(self):
        target = self.build_snapshot(
            {
                "p00.json": [row(7, "Продуктовый аналитик")],
                "z00.json": [row(7, "Продуктовый аналитик")],
            }
        )
        rows, _ = build_web.load_snapshot(target)
        self.assertEqual([r["id"] for r in rows], [7])

    def test_history_reads_gap_group_by_canonical_gate(self):
        target = self.build_snapshot(
            {
                "p00.json": [row(1, "Аналитик данных")],
                "z00.json": [
                    row(5, "Аналитик программ лояльности"),
                    row(6, "Руководитель отдела аналитиков 1С"),
                ],
            }
        )
        history = build_web.build_history(
            [target], current_ids={"1"}, generated="2026-12-13"
        )
        ids = {item["id"] for item in history["items"]}
        self.assertIn(5, ids)
        self.assertNotIn(6, ids)

    def test_both_loaders_accept_the_same_rows(self):
        """Обе копии гейта (`load_snapshot` и `build_history`) — одна таблица.

        Иначе страница вакансии и вкладка «Закрытые» считали бы разные рынки на
        одном снимке, и разошлись бы молча.
        """
        target = self.build_snapshot(
            {
                "p00.json": [row(1, "Аналитик данных"), row(2, "Data Scientist (ML)")],
                "x00.json": [
                    row(3, "Руководитель отдела аналитиков 1С"),
                    row(4, "Руководитель группы аналитиков данных"),
                ],
                "z00.json": [
                    row(5, "Analytics engineer"),
                    row(6, "Системный аналитик (программа лояльности банка)"),
                ],
            }
        )
        market = {r["id"] for r in build_web.load_snapshot(target)[0]}
        history = {
            item["id"]
            for item in build_web.build_history(
                [target], current_ids=set(), generated="2026-12-13"
            )["items"]
        }
        self.assertEqual(market, history)
        self.assertEqual(market, {1, 4, 5})


class CollectGroupTest(unittest.TestCase):
    """Цикл аддитивной группы — на подменённом ответе hh, без сети."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.target = Path(tmp.name)
        self.calls = []
        self.original = (collect.fetch_with_retry, collect.pause)
        self.addCleanup(self._restore)

    def _restore(self):
        collect.fetch_with_retry, collect.pause = self.original

    def stub(self, pages, total=10):
        def fake(url, attempts=4):
            query = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
            page = int(query.get("page", ["0"])[0])
            self.calls.append(page)
            return {"totalResults": total, "vacancies": pages.get(page, [])}

        collect.fetch_with_retry = fake
        collect.pause = lambda: None

    def test_stops_when_total_reached(self):
        self.stub({0: [{"vacancyId": 1}], 1: [{"vacancyId": 2}]}, total=50)
        result = collect.collect_group(
            self.target, 5, False, '"cx аналитик"', "z", "тест"
        )
        self.assertEqual(result, {"total": 50, "pages": 1, "rows": 1})
        self.assertEqual(self.calls, [0])

    def test_rerun_does_not_refetch_existing_pages(self):
        self.stub({0: [{"vacancyId": 1}]}, total=10)
        collect.collect_group(self.target, 5, False, '"cx аналитик"', "z", "тест")
        self.calls.clear()
        again = collect.collect_group(
            self.target, 5, False, '"cx аналитик"', "z", "тест"
        )
        # Сохранённую нулевую страницу не перекачиваем; хвост проверяется, но он
        # пуст, поэтому прогон возвращает нули — их не пишут в мету.
        self.assertNotIn(0, self.calls)
        self.assertEqual(again["pages"], 0)
        self.assertEqual(again["rows"], 0)

    def test_missing_total_does_not_stop_after_first_page(self):
        self.stub({0: [{"vacancyId": 1}], 1: [{"vacancyId": 2}], 2: []}, total=None)
        result = collect.collect_group(
            self.target, 5, False, '"bi engineer"', "z", "тест"
        )
        self.assertEqual(result["pages"], 2)
        self.assertEqual(result["rows"], 2)


if __name__ == "__main__":
    unittest.main()
