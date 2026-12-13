/**
 * Возраст снимка в подвале меню — по часам браузера, а не сборки.
 *
 * Зачем скрипт, если дата снимка и так напечатана: «Снимок hh.ru, 08.12.2026»
 * — это факт, но не ответ на вопрос «насколько он старый». Ночной cron упал
 * 09.12, снимки 10–12.12 не собрались, сайт пять дней показывал 08.12, и
 * заметить это можно было только сравнив дату с сегодняшней. Считать возраст
 * на сборке бесполезно: при пропуске сборки страница не пересобирается, и
 * «снят сегодня» останется в HTML навсегда. Поэтому дата лежит в `data-`,
 * а `hidden` снимает скрипт — без JS строки нет, но и вранья нет.
 *
 * Порог `STALE_AFTER_DAYS = 2`: сборка идёт в 09:40, поэтому утром снимок
 * вчерашний — это норма. Два дня и больше — пропущенный запуск, и подпись
 * красится в `--state-warn`.
 */
import { ageInDays, STALE_AFTER_DAYS } from "../lib/snapshot-age";
import { plural } from "../i18n/t";
import { units } from "../i18n/dict/units";

const node = document.getElementById("snapshot-age");
const days = node ? ageInDays(node.dataset.snapshot || "", new Date()) : null;

if (node && days !== null && days >= 0) {
  const lang = document.documentElement.lang === "en" ? "en" : "ru";
  const stale = days >= STALE_AFTER_DAYS;
  const age =
    days === 0
      ? node.dataset.today || ""
      : `${days} ${plural(lang, days, units, "unit.days")} ${node.dataset.ago || ""}`.trim();
  node.textContent = stale ? `${age} — ${node.dataset.stale || ""}`.trim() : age;
  node.classList.toggle("is-stale", stale);
  node.hidden = false;
}
