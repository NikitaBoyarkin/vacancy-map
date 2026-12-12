/**
 * `/og/vacancy/<id>.png` — карточка для соцсетей, своя у каждой вакансии.
 *
 * До этого все 640+ страниц отдавали один `public/og/cover.png`: пересланная
 * вакансия в Telegram или LinkedIn выглядела как пересланная главная. Заголовок
 * и вилка берутся из той же коллекции `vacancies`, что рисует страницу, поэтому
 * карточка не может разойтись со страницей — расхождение поймал бы `notes:check`.
 *
 * Шрифт — `src/og/fonts/Rubik-wght.ttf`, подрезанный pyftsubset до латиницы,
 * кириллицы, пунктуации и `₽`. Почему не готовые файлы:
 *   - дефолт пакета — Noto Sans *latin* из fontsource: кириллица в нём квадратами;
 *   - подмножества Rubik из fontsource по отдельности дают квадраты на цифрах —
 *     `cyrillic-*.ttf` без латиницы, и CanvasKit не склеивает два файла с одним
 *     именем семейства в fallback-стек.
 * Один файл с полным набором глифов снимает оба случая. Файл живёт в `src/`,
 * а не в `public/`: он нужен только сборке и в `docs/` не копируется.
 *
 * Пересобрать подмножество (шрифт обновится — обнови и файл):
 *   curl -L -o Rubik.ttf 'https://raw.githubusercontent.com/google/fonts/main/ofl/rubik/Rubik%5Bwght%5D.ttf'
 *   uvx --from fonttools pyftsubset Rubik.ttf --layout-features='*' --name-IDs='*' \
 *     --unicodes='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0301,U+0304,U+0308,U+0329,U+0400-045F,U+0490-0491,U+04B0-04B1,U+2000-206F,U+20AC,U+20BD,U+2116,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' \
 *     --output-file=src/og/fonts/Rubik-wght.ttf
 */
import { getCollection } from "astro:content";
import { OGImageRoute } from "astro-og-canvas";
import { externalVacancies, money } from "../../lib/site";

const entries = await getCollection("vacancies");

const vacancyPages = Object.fromEntries(
  entries.map(({ data }) => {
    // Карточка одна на оба языка: заголовок вакансии и название компании —
    // текст работодателя, он не переводится, значит и подпись вилки остаётся
    // русской. Английская страница делит ту же картинку.
    const salary =
      data.salaryFrom || data.salaryTo
        ? `${data.salaryFrom ? `от ${money("ru", data.salaryFrom)}` : ""} ${
            data.salaryTo ? `до ${money("ru", data.salaryTo)}` : ""
          }`.trim()
        : "вилка не указана";
    return [
      `vacancy/${data.id}`,
      {
        title: data.title,
        description: `${data.company || "компания не указана"} · ${data.city} · ${salary}`,
      },
    ] as const;
  }),
);

/**
 * Второй источник (`/vacancy/source/<id>/`) — те же карточки, что у вакансий hh.
 * Без них 17 страниц отдавали общий баннер сайта: пересланная карточка Авито
 * выглядела как пересланная главная. Вилки у источника нет — и в карточке её нет.
 */
const source = externalVacancies();
const sourcePages = Object.fromEntries(
  (source?.items ?? []).map((item) => [
    `source/${item.id}`,
    {
      title: item.title,
      description: `${item.company} · ${item.city}`,
    },
  ]),
);

const pages = { ...vacancyPages, ...sourcePages };

// Палитра — из `public/og/cover.svg`: фон #1400c3, заголовок #f8f2da, акцент #4ecdc4.
export const { getStaticPaths, GET } = await OGImageRoute({
  pages,
  getImageOptions: (_path, page) => ({
    title: page.title,
    description: page.description,
    fonts: ["./src/og/fonts/Rubik-wght.ttf"],
    bgGradient: [[20, 0, 195]],
    padding: 72,
    font: {
      title: { families: ["Rubik"], size: 58, weight: "SemiBold", color: [248, 242, 218] },
      description: { families: ["Rubik"], size: 30, weight: "Normal", color: [78, 205, 196] },
    },
  }),
});
