/**
 * Описание вакансии — из кэша `data/descriptions/<снимок>.json` (`data/crawl/normalize.py`)
 * в то, что нужно странице.
 *
 * Markdown здесь свой, ограниченный: абзацы, `- ` списки, `#` заголовки, `**жирный**`,
 * `[текст](ссылка)`, `|таблицы|`. Полноценный парсер не нужен и вреден — он притащил бы
 * в клиентский бандл разметку, которой в описании не бывает.
 */

export type VacancyDescription = {
  state: "ok" | "unavailable" | string;
  fetched: string;
  url: string;
  markdown: string;
};

/** Текст без разметки — для `jobPosting.description` (schema.org ждёт текст, а не
 *  Markdown: поисковик покажет его как есть, со звёздочками). */
export function markdownToText(markdown: string): string {
  return markdown
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/```[a-z]*/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|\s)\*([^*]+)\*/g, "$1$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    // `\<`, `\[`, `\]` — экранирование из `data/crawl/normalize.py`: в тексте
    // для schema.org обратный слэш не нужен, а `<` и `[` нужны как есть.
    .replace(/\\([<\[\]])/g, "$1")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
