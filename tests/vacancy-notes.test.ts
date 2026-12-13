/**
 * Два P0, которые держались на честном слове.
 *
 * 1. Валюта читалась из `data/snapshots/<дата>/raw`, а этот каталог в `.gitignore`.
 *    На чистом клоне все 704 заметки получали `currency: null`, `rubMids`
 *    возвращал пустой список, и все медианы сайта исчезали — молча, потому что
 *    prebuild записывал это в закоммиченную коллекцию.
 * 2. `--prune` удалял заметки, которых нет в снимке, не сверяя размер: снимок,
 *    где распарсилось мало вакансий, вычищал коллекцию, и `daily.py` это
 *    коммитил. Удаление — единственная необратимая операция в пайплайне.
 *
 * Оба теста гоняют настоящий скрипт во временном корне без `raw` — то есть
 * ровно в том состоянии, в котором его увидит свежий клон.
 */
import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "..");
const SCRIPT = join(ROOT, "scripts", "vacancy-notes.ts");

function fixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "vacancy-notes-"));
  mkdirSync(join(dir, "public", "assets"), { recursive: true });
  cpSync(join(ROOT, "public", "assets", "vacancies.json"), join(dir, "public", "assets", "vacancies.json"));
  return dir;
}

function generate(dir: string, ...flags: string[]) {
  return spawnSync("bun", ["run", SCRIPT, ...flags], {
    env: { ...process.env, VACANCY_NOTES_ROOT: dir },
    encoding: "utf8",
  });
}

const notesDir = (dir: string) => join(dir, "src", "content", "vacancies");

function catalog(dir: string) {
  return JSON.parse(readFileSync(join(dir, "public", "assets", "vacancies.json"), "utf8"));
}

describe("генератор заметок", () => {
  test("валюта берётся из каталога, а не из gitignored raw", () => {
    const dir = fixture();
    const run = generate(dir, "--prune");
    expect(run.status).toBe(0);

    const web = catalog(dir);
    const files = readdirSync(notesDir(dir));
    expect(files.length).toBe(web.vacancies.length);

    // Эталон — сам каталог: валюта лежит в кортеже индексом 15 и не должна
    // зависеть от того, есть ли на машине gitignored сырьё.
    const expectedRur = web.vacancies.filter((row: unknown[]) => row[15] === "RUR").length;
    expect(expectedRur).toBeGreaterThan(0);
    const read = (name: string) => readFileSync(join(notesDir(dir), name), "utf8");
    expect(files.filter((name) => /^currency: "RUR"$/m.test(read(name))).length).toBe(expectedRur);

    // Симптом сломанной валюты раньше был пустой медианой в теле. Медиан в
    // теле больше нет — они устаревали на следующий снимок, — поэтому валюта
    // проверяется там, где она осталась: в собственной вилке вакансии.
    const withRur = files.find((name) => /^currency: "RUR"$/m.test(read(name))) as string;
    expect(read(withRur)).toMatch(/Вилка [^\n]*₽/);

    const withEur = files.find((name) => /^currency: "EUR"$/m.test(read(name)));
    expect(withEur).toBeString();
    expect(read(withEur as string)).toMatch(/Вилка [^\n]*EUR/);
    expect(read(withEur as string)).toMatch(/не входит/);
  }, 120_000);

  test("снимок меньше прежнего не удаляет коллекцию без --force", () => {
    const dir = fixture();
    expect(generate(dir, "--prune").status).toBe(0);
    const before = readdirSync(notesDir(dir)).length;

    const web = catalog(dir);
    const shrunken = { ...web, vacancies: web.vacancies.slice(0, 3) };
    writeFileSync(join(dir, "public", "assets", "vacancies.json"), JSON.stringify(shrunken));

    const refused = generate(dir, "--prune");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("меньше 70%");
    expect(readdirSync(notesDir(dir)).length).toBe(before);
  }, 120_000);
});
