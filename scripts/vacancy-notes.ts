#!/usr/bin/env bun
/**
 * Заметки вакансий: одна `.md` на вакансию снимка, `src/content/vacancies/<id>.md`.
 *
 * Источник фактов — `public/assets/vacancies.json` (собран `data/build_web.py`).
 * `currency` и `gross` в компактном веб-каталоге не лежат, поэтому берутся из
 * `data/snapshots/<дата>/raw/*.json` по id: без них 3 валютные вилки уехали бы
 * в рублёвые медианы.
 *
 * Frontmatter — зеркало данных, перегенерируется всегда. Тело пишется один раз
 * и дальше правится руками; скрипт его не перезаписывает.
 *
 * Исключение — блок описания вакансии между `<!-- description:start -->` и
 * `<!-- description:end -->`: он машинный. Источник — `data/descriptions/<снимок>.json`
 * (`data/crawl/normalize.py`), блок перегенерируется при каждом запуске и
 * проверяется в `--check`. Текст работодателя дословный: правки руками здесь
 * означают, что мы переписали объявление, — так делать нельзя.
 *
 *   bun run scripts/vacancy-notes.ts            # сгенерировать/обновить факты
 *   bun run scripts/vacancy-notes.ts --check    # паритет заметок, снимка и описаний
 *   bun run scripts/vacancy-notes.ts --prune    # удалить заметки вне снимка
 *   bun run scripts/vacancy-notes.ts --rebuild  # перезаписать тело заметки заново
 *   bun run scripts/vacancy-notes.ts --force    # писать, даже если текст не изменился
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT =
  process.env.VACANCY_NOTES_ROOT || join(fileURLToPath(new URL(".", import.meta.url)), "..");
const NOTES = join(ROOT, "src/content/vacancies");
const DESCRIPTIONS = join(ROOT, "data/descriptions");

const DESCRIPTION_START = "<!-- description:start -->";
const DESCRIPTION_END = "<!-- description:end -->";

/** Запись кэша описаний (`data/crawl/normalize.py`). `state` — `ok` или `unavailable`;
 *  `markdown` пустой только у недоступной карточки без прошлой удачной съёмки. */
type Description = {
  state: "ok" | "unavailable" | string;
  fetched: string;
  url: string;
  markdown: string;
};

// Индексы компактного кортежа — см. `data/build_web.py`, блок `vacancies = [...]`.
// Объектом, а не константами: `URL` в области видимости перекрыл бы глобальный.
const T = {
  id: 0,
  name: 1,
  city: 2,
  lat: 3,
  lng: 4,
  company: 5,
  from: 6,
  to: 7,
  mid: 8,
  grade: 9,
  workplace: 10,
  url: 11,
  published: 12,
  role: 13,
  exp: 14,
  // Валюта есть в самом каталоге; `data/snapshots/*/raw` в .gitignore, и читать
  // её оттуда значило получать `null` на любой машине без сырья — а вместе с
  // `null` исчезают все медианы сайта.
  currency: 15,
} as const;

type Row = {
  id: number;
  title: string;
  company: string;
  city: string;
  role: string;
  grade: string | null;
  experience: string;
  workplace: string;
  salaryFrom: number | null;
  salaryTo: number | null;
  mid: number | null;
  currency: string | null;
  gross: boolean | null;
  published: string;
  snapshot: string;
  url: string;
  lat: number;
  lng: number;
};

const MONTHS = [
  "января", "февраля", "марта", "апреля", "мая", "июня",
  "июля", "августа", "сентября", "октября", "ноября", "декабря",
];
const nf = new Intl.NumberFormat("ru-RU");

/** Half-even, как Python `round()` в `data/eda.py`: иначе `Math.round(148312.5)`
 *  даёт 148 313 ₽ на страницах вакансий против 148 312 ₽ везде остальном. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const diff = value - floor;
  if (diff > 0.5) return floor + 1;
  if (diff < 0.5) return floor;
  return floor % 2 === 0 ? floor : floor + 1;
}

const money = (v: number | null) => (v == null ? "—" : `${nf.format(roundHalfEven(v))}\u00a0₽`);
const pct = (part: number, whole: number) => Math.round((100 * part) / whole);

/** Русская форма при слове «вакансия»: 402 вакансии, 48 вакансий, 579 вакансий. */
function vacancies(n: number): string {
  const tail = n % 100;
  if (tail >= 11 && tail <= 14) return "вакансий";
  const last = n % 10;
  if (last === 1) return "вакансия";
  return last >= 2 && last <= 4 ? "вакансии" : "вакансий";
}

function ruDate(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : roundHalfEven((sorted[half - 1] + sorted[half]) / 2);
}

/**
 * `gross` — единственное поле, которого нет в веб-каталоге. Валюта берётся из
 * кортежа: она там есть, а `raw/` в `.gitignore`, и зависимость от него молча
 * обнуляла все медианы на чистом клоне.
 */
function grossFlags(snapshot: string): Map<number, boolean | null> {
  const found = new Map<number, boolean | null>();
  const raw = join(ROOT, "data/snapshots", snapshot, "raw");
  if (!existsSync(raw)) return found;
  for (const name of readdirSync(raw).filter((n) => n.endsWith(".json"))) {
    for (const item of JSON.parse(readFileSync(join(raw, name), "utf8"))) {
      found.set(item.id, typeof item.gross === "boolean" ? item.gross : null);
    }
  }
  return found;
}

function loadRows(): { rows: Row[]; snapshot: string } {
  const web = JSON.parse(readFileSync(join(ROOT, "public/assets/vacancies.json"), "utf8"));
  const snapshot: string = web.generated;
  const grades: string[] = web.grades;
  const roles: string[] = web.roles;
  const experience: string[] = web.experience;
  const cities: [string, number, number, number, number | null, number][] = web.cities;
  const extra = grossFlags(snapshot);

  const rows = (web.vacancies as (number | string | null)[][]).map((v) => {
    const id = v[T.id] as number;
    return {
      id,
      title: ((v[T.name] as string) || "").trim() || `Вакансия ${id}`,
      company: ((v[T.company] as string) || "").trim(),
      city: cities[v[T.city] as number][0],
      role: roles[v[T.role] as number],
      grade: (v[T.grade] as number) >= 0 ? grades[v[T.grade] as number] : null,
      experience: experience[v[T.exp] as number],
      workplace: (v[T.workplace] as string) || "не указан",
      salaryFrom: v[T.from] as number | null,
      salaryTo: v[T.to] as number | null,
      mid: v[T.mid] as number | null,
      currency: ((v[T.currency] as string) || "").trim() || null,
      gross: extra.get(id) ?? null,
      published: v[T.published] as string,
      snapshot,
      url: v[T.url] as string,
      lat: v[T.lat] as number,
      lng: v[T.lng] as number,
    };
  });
  return { rows, snapshot };
}

function frontmatter(row: Row): string {
  const s = (v: string) => JSON.stringify(v);
  const n = (v: number | null) => (v == null ? "null" : String(v));
  return [
    "---",
    `id: ${row.id}`,
    `title: ${s(row.title)}`,
    `company: ${s(row.company)}`,
    `city: ${s(row.city)}`,
    `role: ${s(row.role)}`,
    `grade: ${row.grade ? s(row.grade) : "null"}`,
    `experience: ${s(row.experience)}`,
    `workplace: ${s(row.workplace)}`,
    `salaryFrom: ${n(row.salaryFrom)}`,
    `salaryTo: ${n(row.salaryTo)}`,
    `mid: ${n(row.mid)}`,
    `currency: ${row.currency ? s(row.currency) : "null"}`,
    `gross: ${row.gross == null ? "null" : String(row.gross)}`,
    `published: ${s(row.published)}`,
    `snapshot: ${s(row.snapshot)}`,
    `url: ${s(row.url)}`,
    `lat: ${row.lat}`,
    `lng: ${row.lng}`,
    "---",
    "",
  ].join("\n");
}

/** Кэш описаний снимка: `data/descriptions/<снимок>.json`. Нет файла — нет блока:
 *  «не краулили» и «карточка недоступна» — разные состояния, и второе называется
 *  словами в самом блоке. */
function loadDescriptions(snapshot: string): Map<number, Description> {
  const file = join(DESCRIPTIONS, `${snapshot}.json`);
  if (!existsSync(file)) return new Map();
  const payload = JSON.parse(readFileSync(file, "utf8")) as {
    items?: Record<string, Description>;
  };
  return new Map(Object.entries(payload.items ?? {}).map(([id, item]) => [Number(id), item] as const));
}

/** Блок описания: машинный, поэтому живёт между маркерами и перегенерируется.
 *  `data-description-id` на пустом `div` — якорь для гейта собранной страницы:
 *  тест проверяет рендер, а не шаблон. */
function descriptionBlock(row: Row, item: Description | undefined): string | null {
  if (!item) return null;
  const text = (item.markdown || "").trim();
  return [
    DESCRIPTION_START,
    `<div class="vacancy-description-anchor" data-description-id="${row.id}"></div>`,
    "",
    "## Описание вакансии",
    "",
    text ||
      "Описание недоступно: карточку этой вакансии hh.ru больше не отдаёт — объявление " +
        "сняли или перенесли. Отклик через hh остаётся рабочим, если вакансия ещё открыта.",
    "",
    `Текст вакансии — работодатель, получен с hh.ru ${ruDate(item.fetched)}. ` +
      `Оригинал: <${item.url}>.`,
    "",
    DESCRIPTION_END,
    "",
  ].join("\n");
}

/** Ставит блок первым в теле и заменяет прежний, если он там уже был. Тело
 *  вокруг блока — авторское: его эта функция не трогает. `undefined` — «кэша
 *  описаний нет, руками ничего не меняем», `null` — «вакансии в кэше нет,
 *  прежний блок убрать». */
function withDescription(body: string, block: string | null | undefined): string {
  if (block === undefined) return body;
  const start = body.indexOf(DESCRIPTION_START);
  const end = body.indexOf(DESCRIPTION_END);
  const stripped =
    start !== -1 && end > start
      ? body.slice(0, start) + body.slice(end + DESCRIPTION_END.length)
      : body;
  if (!block) return stripped;
  return `${block}\n${stripped.replace(/^\n+/, "")}`;
}

/** Блок как он лежит в файле — включительно по маркер конца, без хвостового \n:
 *  сравнение в `--check` идёт с `block.trimEnd()`. */
function extractDescriptionBlock(text: string): string | null {
  const start = text.indexOf(DESCRIPTION_START);
  const end = text.indexOf(DESCRIPTION_END);
  if (start === -1 || end === -1 || end < start) return null;
  return text.slice(start, end + DESCRIPTION_END.length);
}

/** Один проход по снимку вместо четырёх `filter` на каждую вакансию:
 *  тело каждой заметки спрашивает медианы своего города, роли и опыта, и раньше
 *  каждый такой вопрос перебирал весь массив — квадратичное число сравнений на сборку. */
function snapshotIndex(rows: Row[]) {
  const rub = rows.filter((r) => r.mid && r.currency === "RUR").map((r) => r.mid as number);
  const group = (key: (r: Row) => string) => {
    const counts = new Map<string, number>();
    const rubCounts = new Map<string, number>();
    const values = new Map<string, number[]>();
    for (const r of rows) {
      const k = key(r);
      counts.set(k, (counts.get(k) ?? 0) + 1);
      if (r.mid && r.currency === "RUR") {
        rubCounts.set(k, (rubCounts.get(k) ?? 0) + 1);
        const list = values.get(k);
        if (list) list.push(r.mid);
        else values.set(k, [r.mid]);
      }
    }
    const medians = new Map<string, number | null>();
    for (const [k, list] of values) medians.set(k, list.length >= 3 ? median(list) : null);
    return { counts, rubCounts, medians };
  };
  return {
    total: rows.length,
    rub,
    market: median(rub),
    city: group((r) => r.city),
    role: group((r) => r.role),
    exp: group((r) => r.experience),
  };
}

type Snapshot = ReturnType<typeof snapshotIndex>;

function body(row: Row, snap: Snapshot): string {
  const rows = { length: snap.total };
  const rub = snap.rub;
  const marketMedian = snap.market;
  const city = { length: snap.city.counts.get(row.city) ?? 0 };
  const cityMedian = snap.city.medians.get(row.city) ?? null;
  const roleRows = { length: snap.role.counts.get(row.role) ?? 0 };
  const roleMedian = snap.role.medians.get(row.role) ?? null;
  const expRows = { length: snap.exp.counts.get(row.experience) ?? 0 };
  const expMedian = snap.exp.medians.get(row.experience) ?? null;

  const lines: string[] = [""];
  lines.push("## Контекст снимка", "");
  lines.push(
    `Снимок ${ruDate(row.snapshot)}: ${nf.format(rows.length)} ${vacancies(rows.length)} рынка, вилку указывают ` +
      `${nf.format(rub.length)} (${pct(rub.length, rows.length)}%), медиана по ним ${money(marketMedian)}.`,
    "",
  );

  const cityRubCount = snap.city.rubCounts.get(row.city) ?? 0;
  lines.push("### Город", "");
  lines.push(
    `${row.city} — ${nf.format(city.length)} ${vacancies(city.length)} ` +
      `(${pct(city.length, rows.length)}% снимка), из них с рублёвой вилкой ${nf.format(cityRubCount)}` +
      (cityMedian ? `, медиана ${money(cityMedian)}.` : `. Медиана не считается: вилок меньше трёх — это шум.`),
    "",
  );

  lines.push("### Роль и опыт", "");
  lines.push(
    `Роль «${row.role}»: ${nf.format(roleRows.length)} ${vacancies(roleRows.length)}, ` +
      (roleMedian ? `медиана ${money(roleMedian)}. ` : `медиана не считается: вилок меньше трёх. `) +
      `Опыт «${row.experience}»: ${nf.format(expRows.length)} ${vacancies(expRows.length)}, ` +
      (expMedian ? `медиана ${money(expMedian)}.` : `медиана не считается: вилок меньше трёх.`),
    "",
  );

  lines.push("### Вилка", "");
  if (!row.mid) {
    lines.push(
      `Вилку не указали. Вилки нет у ${nf.format(rows.length - rub.length)} из ${nf.format(rows.length)} — ` +
        `медианы считаются по остатку, и этот остаток смещён: ` +
        `компании, которые вилку открывают, обычно называют нижнюю границу осторожно.`,
    );
  } else if (row.currency !== "RUR") {
    lines.push(
      `Вилка в ${row.currency}, ${nf.format(Math.round(row.mid))} ${row.currency} — в медианы снимка ` +
        `не входит, они считаются по рублёвым.`,
    );
  } else {
    const parts: string[] = [];
    if (row.salaryFrom && row.salaryTo) parts.push(`от ${money(row.salaryFrom)} до ${money(row.salaryTo)}`);
    else if (row.salaryFrom) parts.push(`от ${money(row.salaryFrom)}`);
    else if (row.salaryTo) parts.push(`до ${money(row.salaryTo)}`);
    const tax = row.gross === true ? ", до вычета налогов" : row.gross === false ? ", на руки" : "";
    const mid = row.mid;
    const rank = Math.round((100 * rub.filter((v) => v <= mid).length) / rub.length);
    lines.push(
      `Вилка ${parts.join(" ")}${tax}. Середина ${money(mid)} — ${rank}-й процентиль по ` +
        `${nf.format(rub.length)} рублёвым вилкам снимка` +
        (cityMedian ? `, медиана города ${money(cityMedian)}` : "") +
        (marketMedian ? `, медиана рынка ${money(marketMedian)}.` : "."),
    );
  }
  lines.push("", "## Провенанс", "");
  lines.push(
    `Название, компания, город, формат работы, вилка и дата публикации — hh.ru, ` +
      `страница поиска, снимок ${ruDate(row.snapshot)}. Оригинал: <${row.url}>.`,
    "",
  );
  return lines.join("\n");
}

function readFrontmatter(text: string): number {
  const end = text.indexOf("\n---", 4);
  return end === -1 ? 0 : end + "\n---\n".length;
}

function main(): void {
  const mode = process.argv.includes("--check")
    ? "check"
    : process.argv.includes("--prune")
      ? "prune"
      : "write";
  // Тело правится руками, поэтому стирается только по явному запросу: правка
  // шаблона контекста не иначе как через --rebuild.
  const rebuild = process.argv.includes("--rebuild");
  const { rows, snapshot } = loadRows();
  // Один индекс на сборку: тела всех заметок читают его, а не пересчитывают.
  const index = snapshotIndex(rows);
  // Описания — тоже один раз на сборку: 723 записи в одном JSON.
  const descriptions = loadDescriptions(snapshot);
  mkdirSync(NOTES, { recursive: true });

  const expected = new Map<number, string>();
  for (const row of rows) expected.set(row.id, frontmatter(row));

  const existing = new Set(
    readdirSync(NOTES)
      .filter((name) => /^\d+\.md$/.test(name))
      .map((name) => Number(name.replace(".md", ""))),
  );

  if (mode === "check") {
    const problems: string[] = [];
    for (const row of rows) {
      const file = join(NOTES, `${row.id}.md`);
      if (!existsSync(file)) {
        problems.push(`нет заметки: ${row.id}.md`);
        continue;
      }
      const text = readFileSync(file, "utf8");
      const have = text.slice(0, readFrontmatter(text));
      if (have !== expected.get(row.id)) problems.push(`frontmatter разошёлся с данными: ${row.id}.md`);
      const block = descriptions.size ? descriptionBlock(row, descriptions.get(row.id)) : undefined;
      if (block && extractDescriptionBlock(text) !== block.trimEnd()) {
        problems.push(`описание разошлось с кэшем: ${row.id}.md`);
      }
    }
    for (const id of existing) {
      if (!expected.has(id)) problems.push(`заметка вне снимка: ${id}.md`);
    }
    for (const id of descriptions.keys()) {
      if (!expected.has(id)) problems.push(`описание вне снимка: ${id}`);
    }
    if (problems.length) {
      console.error(problems.slice(0, 20).join("\n"));
      if (problems.length > 20) console.error(`…и ещё ${problems.length - 20}`);
      console.error(`\n${problems.length} проблем(ы) — запусти bun run notes:generate`);
      process.exit(1);
    }
    console.log(
      `ok: ${rows.length} заметок, frontmatter сходится со снимком, описаний ${descriptions.size}`,
    );
    return;
  }

  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const file = join(NOTES, `${row.id}.md`);
    const fm = expected.get(row.id) as string;
    const had = existsSync(file);
    const block = descriptions.size ? descriptionBlock(row, descriptions.get(row.id)) : undefined;
    if (!had || rebuild) {
      writeFileSync(file, fm + withDescription(body(row, index), block));
      if (had) updated += 1;
      else created += 1;
      continue;
    }
    const text = readFileSync(file, "utf8");
    const rest = text.slice(readFrontmatter(text));
    // Тело — авторское: скрипт переписывает только факты над ним и блок описания.
    const next = withDescription(rest, block);
    if (text !== fm + next) {
      writeFileSync(file, fm + next);
      updated += 1;
    }
  }

  // Удаление — единственная необратимая операция в этом скрипте, и она
  // коммитится автоматически (`scripts/daily.py`). Снимок, где распарсилось
  // мало вакансий, не должен вычищать коллекцию: порог 70% — это «данных стало
  // заметно меньше», а не «рынок сжался вдвое за день».
  const orphans = [...existing].filter((id) => !expected.has(id));
  const forced = process.argv.includes("--force");
  if (mode === "prune" && orphans.length && !forced && rows.length < existing.size * 0.7) {
    console.error(
      `отказ: в снимке ${rows.length} вакансий, заметок ${existing.size} — это меньше 70%. ` +
        `Удаление ${orphans.length} заметок без проверки запрещено; повтори с --force, если так и надо.`,
    );
    process.exit(1);
  }

  let pruned = 0;
  for (const id of existing) {
    if (expected.has(id)) continue;
    if (mode === "prune") {
      rmSync(join(NOTES, `${id}.md`));
      pruned += 1;
    } else {
      console.warn(`заметка вне снимка: ${id}.md (удалить: --prune)`);
    }
  }
  if (pruned) console.log(`удалены: ${orphans.slice(0, 10).join(", ")}${pruned > 10 ? ` …и ещё ${pruned - 10}` : ""}`);

  console.log(
    `заметок: ${rows.length} | новых: ${created} | факты обновлены: ${updated}` +
      (pruned ? ` | удалено: ${pruned}` : ""),
  );
}

if (import.meta.main) main();
