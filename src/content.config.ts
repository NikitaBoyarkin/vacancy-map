import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

/**
 * Заметки вакансий: одна `.md` на вакансию снимка, файл `<id>.md`.
 * Файлы производятся `scripts/vacancy-notes.ts` из `public/assets/vacancies.json`
 * (плюс `currency`/`gross` из `data/snapshots/<дата>/raw/`, которых нет в
 * компактном веб-каталоге). Frontmatter — копия фактов снимка: расхождение
 * ловит `bun run notes:check`, а руками факты не правятся — только тело.
 *
 * `.strict()` — чтобы опечатка в ключе падала на `astro sync`, а не терялась.
 */
const vacancySchema = z
  .object({
    id: z.number().int().positive(),
    title: z.string().min(1),
    company: z.string(),
    city: z.string().min(1),
    role: z.enum(["продуктовый", "данные", "BI и веб", "системный", "другое"]),
    grade: z.enum(["стажёр", "junior", "middle", "senior", "lead"]).nullable(),
    experience: z.enum(["без опыта", "1–3 года", "3–6 лет", "6+ лет"]),
    workplace: z.string().min(1),
    salaryFrom: z.number().positive().nullable(),
    salaryTo: z.number().positive().nullable(),
    mid: z.number().positive().nullable(),
    currency: z
      .enum(["RUR", "EUR", "USD", "KZT", "BYR", "UAH", "GEL", "UZS", "AZN", "KGS"])
      .nullable(),
    gross: z.boolean().nullable(),
    published: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    snapshot: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    url: z.url(),
    lat: z.number(),
    lng: z.number(),
  })
  .strict();

export const collections = {
  vacancies: defineCollection({
    loader: glob({ base: "./src/content/vacancies", pattern: "[0-9]*.md" }),
    schema: vacancySchema,
  }),
};
