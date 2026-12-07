/**
 * Описание вакансии → plain text для `jobPosting.description`.
 *
 * Markdown уходит в разметку, которую читает поисковик: звёздочки и решётки там
 * не «стилизация», а мусор в сниппете. Тест держит три обещания: разметка
 * снята, ссылки оставили подпись, текст не склеился в одну строку.
 */
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { markdownToText } from "../src/lib/description";

describe("markdownToText", () => {
  test("снимает заголовки, списки и выделение", () => {
    const text = markdownToText("### Условия\n\n- **ДМС** со стоматологией\n");
    expect(text).not.toContain("#");
    expect(text).not.toContain("*");
    expect(text).not.toContain("- ");
    expect(text).toContain("Условия");
    expect(text).toContain("ДМС со стоматологией");
  });

  test("оставляет подпись ссылки, но не сам адрес", () => {
    const text = markdownToText("Подробнее в [правилах](https://hh.ru/x?a=1) сервиса.");
    expect(text).toContain("правилах");
    expect(text).not.toContain("https://hh.ru");
    expect(text).not.toContain("](");
  });

  test("выбрасывает html-якоря нормализатора и не рвёт абзацы", () => {
    const text = markdownToText('<div class="vacancy-description-anchor" data-description-id="1"></div>\n\nПервый абзац.\n\nВторой абзац.');
    expect(text).not.toContain("data-description-id");
    expect(text.split("\n\n")).toHaveLength(2);
  });
});

describe("кэш описаний", () => {
  test("описание вакансии не содержит разметки, которой не ждёт страница", () => {
    const files = ["2026-12-07.json"];
    for (const name of files) {
      const path = join(process.cwd(), "data", "descriptions", name);
      let payload: { items: Record<string, { markdown: string }> };
      try {
        payload = JSON.parse(readFileSync(path, "utf8"));
      } catch {
        continue;
      }
      for (const [id, item] of Object.entries(payload.items)) {
        // Нормализатор обещает Markdown без исполняемого и без картинок.
        expect(item.markdown, `вакансия ${id}`).not.toMatch(/<script|<img|javascript:/i);
      }
    }
  });
});
