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
 *   bun run scripts/vacancy-notes.ts            # сгенерировать/обновить факты
 *   bun run scripts/vacancy-notes.ts --check    # паритет заметок и снимка
 *   bun run scripts/vacancy-notes.ts --prune    # удалить заметки вне снимка
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");
const NOTES = join(ROOT, "src/content/vacancies");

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
const money = (v: number | null) => (v == null ? "—" : `${nf.format(Math.round(v))} ₽`);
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
  return sorted.length % 2 ? sorted[half] : Math.round((sorted[half - 1] + sorted[half]) / 2);
}

/** `currency`/`gross` — то, чего нет в веб-каталоге; остальное приходит кортежем. */
function extras(snapshot: string): Map<number, { currency: string | null; gross: boolean | null }> {
  const found = new Map<number, { currency: string | null; gross: boolean | null }>();
  const raw = join(ROOT, "data/snapshots", snapshot, "raw");
  if (!existsSync(raw)) return found;
  for (const name of readdirSync(raw).filter((n) => n.endsWith(".json"))) {
    for (const item of JSON.parse(readFileSync(join(raw, name), "utf8"))) {
      found.set(item.id, {
        currency: item.currency ?? null,
        gross: typeof item.gross === "boolean" ? item.gross : null,
      });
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
  const extra = extras(snapshot);

  const rows = (web.vacancies as (number | string | null)[][]).map((v) => {
    const id = v[T.id] as number;
    const cur = extra.get(id);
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
      currency: cur?.currency ?? null,
      gross: cur?.gross ?? null,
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

function body(row: Row, rows: Row[]): string {
  const rub = rows.filter((r) => r.mid && r.currency === "RUR").map((r) => r.mid as number);
  const marketMedian = median(rub);
  const city = rows.filter((r) => r.city === row.city);
  const cityRub = city.filter((r) => r.mid && r.currency === "RUR").map((r) => r.mid as number);
  const cityMedian = cityRub.length >= 3 ? median(cityRub) : null;
  const roleRows = rows.filter((r) => r.role === row.role);
  const roleMedian = median(roleRows.filter((r) => r.mid && r.currency === "RUR").map((r) => r.mid as number));
  const expRows = rows.filter((r) => r.experience === row.experience);
  const expMedian = median(expRows.filter((r) => r.mid && r.currency === "RUR").map((r) => r.mid as number));

  const lines: string[] = [""];
  lines.push("## Контекст снимка", "");
  lines.push(
    `Снимок ${ruDate(row.snapshot)}: ${nf.format(rows.length)} вакансий рынка, вилку указывают ` +
      `${nf.format(rub.length)} (${pct(rub.length, rows.length)}%), медиана по ним ${money(marketMedian)}.`,
    "",
  );

  lines.push("### Город", "");
  lines.push(
    `${row.city} — ${nf.format(city.length)} ${vacancies(city.length)} ` +
      `(${pct(city.length, rows.length)}% снимка), из них с рублёвой вилкой ${nf.format(cityRub.length)}` +
      (cityMedian ? `, медиана ${money(cityMedian)}.` : `. Медиана не считается: вилок меньше трёх — это шум.`),
    "",
  );

  lines.push("### Роль и опыт", "");
  lines.push(
    `Роль «${row.role}»: ${nf.format(roleRows.length)} ${vacancies(roleRows.length)}, медиана ${money(roleMedian)}. ` +
      `Опыт «${row.experience}»: ${nf.format(expRows.length)} ${vacancies(expRows.length)}, медиана ${money(expMedian)}.`,
    "",
  );

  lines.push("### Вилка", "");
  if (!row.mid) {
    lines.push(
      `Вилку не указали. Так у ${nf.format(rows.length - rub.length)} из ${nf.format(rows.length)} вакансий ` +
        `снимка — медианы считаются по остатку, и этот остаток смещён: компании, которые вилку открывают, ` +
        `обычно называют нижнюю границу осторожно.`,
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
  const { rows } = loadRows();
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
    }
    for (const id of existing) {
      if (!expected.has(id)) problems.push(`заметка вне снимка: ${id}.md`);
    }
    if (problems.length) {
      console.error(problems.slice(0, 20).join("\n"));
      if (problems.length > 20) console.error(`…и ещё ${problems.length - 20}`);
      console.error(`\n${problems.length} проблем(ы) — запусти bun run notes:generate`);
      process.exit(1);
    }
    console.log(`ok: ${rows.length} заметок, frontmatter сходится со снимком`);
    return;
  }

  let created = 0;
  let updated = 0;
  for (const row of rows) {
    const file = join(NOTES, `${row.id}.md`);
    const fm = expected.get(row.id) as string;
    const had = existsSync(file);
    if (!had || rebuild) {
      writeFileSync(file, fm + body(row, rows));
      if (had) updated += 1;
      else created += 1;
      continue;
    }
    const text = readFileSync(file, "utf8");
    const rest = text.slice(readFrontmatter(text));
    // Тело — авторское: скрипт переписывает только факты над ним.
    if (text !== fm + rest) {
      writeFileSync(file, fm + rest);
      updated += 1;
    }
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

  console.log(
    `заметок: ${rows.length} | новых: ${created} | факты обновлены: ${updated}` +
      (pruned ? ` | удалено: ${pruned}` : ""),
  );
}

main();
