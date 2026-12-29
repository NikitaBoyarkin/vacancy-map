/**
 * Список id вакансий текущего снимка → `public/assets/vacancy-ids.json`.
 *
 * Зачем отдельный крошечный файл: счётчик «Сравнить отложенные» в шапке и
 * кнопка «Отложить» читают localStorage на любой странице, а отложенные из
 * прошлого снимка могут исчезнуть из выдачи. Сверять id с полным
 * `vacancies.json` (128 КБ) на каждой странице дорого; этот файл — только id
 * текущего снимка (~5 КБ) и грузится лишь когда в localStorage что-то лежит.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url);
const source = JSON.parse(readFileSync(new URL("public/assets/vacancies.json", ROOT), "utf8"));
const externalPath = new URL("public/assets/map-external.json", ROOT);
const external = existsSync(externalPath)
  ? JSON.parse(readFileSync(externalPath, "utf8"))
  : { items: [] };
const ids = [
  ...new Set([
    ...(source.vacancies ?? []).map((row: unknown[]) => row[0]),
    ...(external.items ?? []).map((row: unknown[]) => row[0]),
  ]),
]
  .filter((id): id is number => typeof id === "number" && Number.isFinite(id))
  .sort((a, b) => a - b);
writeFileSync(
  new URL("public/assets/vacancy-ids.json", ROOT),
  `${JSON.stringify({ snapshot: source.generated ?? "", ids })}\n`,
  "utf8",
);
console.log(`vacancy-ids: ${ids.length} id (${source.generated ?? "—"})`);
